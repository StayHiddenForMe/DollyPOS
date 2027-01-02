from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Response
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_, and_, desc, asc, func, case, text
from typing import List, Optional
from datetime import datetime
import io
import math
from difflib import SequenceMatcher
from pydantic import BaseModel

from app.core.database import get_db
from app.api.auth_router import get_current_user, require_owner
from app.models.user import User, UserRole
from app.models.product import Product, ProductBarcode
from app.services.barcode_service import (
    find_product_by_any_barcode,
    find_barcode_owner,
    check_barcodes_batch_conflicts,
    sync_product_extra_barcodes,
)
from app.models.category import Category, Subcategory
from app.models.product_price_history import ProductPriceHistory
from app.schemas.product_schema import (
    ProductCreate, ProductUpdate, ProductRestockUpdate, ProductOut, ProductSearchResult,
    ProductMultiSizeCreate, ProductPriceHistoryOut, MarkDamagedRequest, RestockDamagedRequest, BarcodeBatchCheckRequest
)
from app.core.audit import log_action
from app.services.analytics_service import analytics_service
from app.services.cloud_sync_service import trigger_instant_cloud_sync
from app.services.inventory_ledger_service import inventory_ledger_service
from app.core.timezone import get_ist_today

router = APIRouter(prefix="/inventory", tags=["Inventory Management"])


class SpeedDialToggleRequest(BaseModel):
    is_speed_dial: bool
    speed_dial_code: Optional[str] = None
    speed_dial_color: Optional[str] = "#3B82F6"

@router.get("/check-speed-dial/{code}")
def check_speed_dial_unique(
    code: str,
    exclude_product_id: Optional[int] = None,
    db: Session = Depends(get_db)
):
    """Checks if a speed dial code is already assigned to avoid cashier conflicts."""
    clean_code = code.strip().upper()
    query = db.query(Product).filter(
        Product.is_speed_dial == True,
        Product.is_active == True,
        Product.speed_dial_code.ilike(clean_code)
    )
    if exclude_product_id:
        query = query.filter(Product.id != exclude_product_id)
        
    existing = query.first()
    if existing:
        return {
            "available": False,
            "message": f"Speed dial '{clean_code}' is already assigned to: {existing.name} (Size: {existing.size or 'N/A'})"
        }
    return {"available": True, "message": f"Speed dial '{clean_code}' is available."}

@router.get("/check-barcode/{code}")
def check_barcode_unique(
    code: str,
    exclude_product_id: Optional[int] = None,
    db: Session = Depends(get_db)
):
    """Fast B-Tree uniqueness check across primary + alias barcodes (<1ms even on 10L+ rows)."""
    clean = (code or "").strip()
    if not clean:
        return {"available": True, "barcode": "", "message": "Empty barcode"}
    owner, match_type = find_barcode_owner(db, clean, exclude_product_id=exclude_product_id)
    if owner:
        return {
            "available": False,
            "barcode": clean,
            "conflict_product_id": owner.id,
            "conflict_name": owner.name,
            "conflict_price": float(owner.selling_price or 0.0),
            "conflict_size": owner.size,
            "match_type": match_type,
            "message": f"Already used by: {owner.name} (Rs.{owner.selling_price:.0f})"
        }
    return {"available": True, "barcode": clean, "message": "Barcode is available."}


@router.post("/check-barcodes-batch")
def check_barcodes_batch(
    req: BarcodeBatchCheckRequest,
    db: Session = Depends(get_db)
):
    """Batch B-Tree uniqueness check for multiple scanned barcodes in 2 indexed IN queries."""
    conflicts = check_barcodes_batch_conflicts(db, req.barcodes, exclude_product_id=req.exclude_product_id)
    return {"conflicts": conflicts}


@router.get("/search", response_model=List[ProductOut])
def fast_search_products(
    q: str = Query("", description="Barcode, SKU, Shortcode, Name, Size, or Color"),
    limit: int = 30,
    prefer_size: Optional[str] = Query(None, description="Prioritize matching size at top before limit"),
    prefer_price: Optional[float] = Query(None, description="Prioritize matching selling price at top before limit"),
    db: Session = Depends(get_db)
):
    clean_q = q.strip()
    p_size = (prefer_size.strip() if (prefer_size and not hasattr(prefer_size, "default")) else "")
    p_price = None if (prefer_price is None or hasattr(prefer_price, "default")) else float(prefer_price)

    order_clauses = []
    if p_size:
        sz_low = p_size.lower()
        size_rank = case(
            (func.lower(func.trim(func.coalesce(Product.size, ""))) == sz_low, 0),
            (func.lower(func.coalesce(Product.size, "")).like(f"{sz_low}%"), 1),
            (func.lower(func.coalesce(Product.size, "")).like(f"%{sz_low}%"), 2),
            else_=3
        )
        order_clauses.append(size_rank.asc())
    if p_price is not None:
        price_rank = case(
            (func.abs(func.coalesce(Product.selling_price, 0.0) - p_price) < 0.01, 0),
            else_=1
        )
        order_clauses.append(price_rank.asc())
    order_clauses.append(Product.id.desc())

    if not clean_q:
        # Return newest products (prioritizing prefer_size / prefer_price if provided)
        latest_products = db.query(Product).options(
            joinedload(Product.category),
            joinedload(Product.subcategory)
        ).filter(
            Product.is_active == True
        ).order_by(*order_clauses).limit(limit).all()

        results = []
        for p in latest_products:
            p_out = ProductOut.model_validate(p)
            p_out.category_name = p.category.name if p.category else None
            p_out.subcategory_name = p.subcategory.name if p.subcategory else None
            results.append(p_out)
        return results

    # Fast-path 1: Exact speed dial match (SD1, 1, etc.) -> <1ms index scan
    exact_matches = []
    exact_sd = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(
        Product.is_active == True,
        func.upper(Product.speed_dial_code) == clean_q.upper()
    ).first()
    if exact_sd:
        exact_matches.append(exact_sd)

    # Fast-path 2: Exact primary or alias barcode match -> <1ms index scan
    exact_bc = find_product_by_any_barcode(
        db, clean_q, active_only=True,
        options=[joinedload(Product.category), joinedload(Product.subcategory)]
    )
    if exact_bc and not any(p.id == exact_bc.id for p in exact_matches):
        exact_matches.append(exact_bc)

    # Fast-path 3: Exact SKU match -> <1ms index scan
    exact_sku = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(
        Product.is_active == True,
        func.upper(Product.sku) == clean_q.upper()
    ).first()
    if exact_sku and not any(p.id == exact_sku.id for p in exact_matches):
        exact_matches.append(exact_sku)

    # If exact matches already fulfill limit, return immediately
    remaining_limit = limit - len(exact_matches)
    if remaining_limit <= 0:
        results = []
        for p in exact_matches:
            p_out = ProductOut.model_validate(p)
            p_out.category_name = p.category.name if p.category else None
            p_out.subcategory_name = p.subcategory.name if p.subcategory else None
            results.append(p_out)
        return results

    # If exact barcode or speed dial matches, return immediately (fast scan path)
    if exact_matches and (exact_sd or exact_bc):
        results = []
        for p in exact_matches:
            p_out = ProductOut.model_validate(p)
            p_out.category_name = p.category.name if p.category else None
            p_out.subcategory_name = p.subcategory.name if p.subcategory else None
            results.append(p_out)
        return results

    # Trigram-backed ultra-fast indexed search query across 100,000+ items
    search_term = f"%{clean_q}%"
    prefix_term = f"{clean_q}%"
    bracket_term = f"%{{{clean_q}}}%"
    exclude_ids = [p.id for p in exact_matches]

    query = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(
        Product.is_active == True,
        or_(
            Product.name.ilike(bracket_term),
            Product.name.ilike(search_term),
            Product.barcode.ilike(prefix_term),
            Product.sku.ilike(prefix_term),
            Product.brand.ilike(search_term),
            Product.speed_dial_code.ilike(prefix_term)
        )
    )
    if exclude_ids:
        query = query.filter(Product.id.notin_(exclude_ids))

    # Prioritize exact size / price hints before limit so matching variants are never missed
    more_products = query.order_by(*order_clauses).limit(remaining_limit).all()

    all_found = exact_matches + more_products
    results = []
    for p in all_found:
        p_out = ProductOut.model_validate(p)
        p_out.category_name = p.category.name if p.category else None
        p_out.subcategory_name = p.subcategory.name if p.subcategory else None
        results.append(p_out)
    return results

def generate_next_daily_barcode(db: Session, reserved_codes: Optional[set] = None, source: str = "desktop") -> str:
    """
    Generates a 100% collision-free 12-digit barcode:
    Format: 890 (3 digits) + YYMMDD (6 digits) + SSS (3 digits serial).
    Serial partition prevents desktop/mobile conflicts:
      - desktop: 001..500 first (overflows to 501+ only if 1..500 are full)
      - mobile:  501..999 first (overflows to 001..500 only if 501..999 are full)
    """
    today = get_ist_today()
    date_prefix = f"890{today.strftime('%y%m%d')}"

    existing_codes = db.query(Product.barcode).filter(
        Product.barcode.like(f"{date_prefix}%")
    ).all() + db.query(ProductBarcode.barcode).filter(
        ProductBarcode.barcode.like(f"{date_prefix}%")
    ).all()

    used_serials = set()
    for (code,) in existing_codes:
        if code and len(code) == 12 and code.startswith(date_prefix):
            suffix = code[9:12]
            if suffix.isdigit():
                used_serials.add(int(suffix))

    if reserved_codes:
        for code in reserved_codes:
            if code and len(code) == 12 and code.startswith(date_prefix):
                suffix = code[9:12]
                if suffix.isdigit():
                    used_serials.add(int(suffix))

    if (source or "desktop").lower() == "mobile":
        preferred_order = list(range(501, 1000)) + list(range(1, 501))
    else:
        preferred_order = list(range(1, 501)) + list(range(501, 1000))

    serial = next((s for s in preferred_order if s not in used_serials), 1000)
    candidate = f"{date_prefix}{serial:03d}"

    # Global collision guard against any edge-case or legacy entry
    while find_barcode_owner(db, candidate)[0] is not None or (reserved_codes and candidate in reserved_codes):
        used_serials.add(serial)
        serial = next((s for s in preferred_order if s not in used_serials), serial + 1)
        candidate = f"{date_prefix}{serial:03d}"

    if reserved_codes is not None:
        reserved_codes.add(candidate)

    return candidate


@router.get("/item/{product_id}", response_model=ProductOut)
def get_product_by_id(product_id: int, db: Session = Depends(get_db)):
    """Fetches a single product ID Card payload (works for historical bill lookups even if later deactivated)."""
    p = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(Product.id == product_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    p_out = ProductOut.model_validate(p)
    p_out.category_name = p.category.name if p.category else None
    p_out.subcategory_name = p.subcategory.name if p.subcategory else None
    return p_out


@router.get("/next-barcode")
def get_next_barcode_endpoint(source: str = Query("desktop"), db: Session = Depends(get_db)):
    """Returns the next available 12-digit barcode for today (001-500 desktop, 501-999 mobile)."""
    return {"barcode": generate_next_daily_barcode(db, source=source)}


@router.get("/barcode/{barcode_val}", response_model=ProductOut)
def get_product_by_barcode_or_code(barcode_val: str, db: Session = Depends(get_db)):
    clean_val = barcode_val.strip()

    # 1. Fast Path: Exact Primary or Alias Barcode match (B-Tree unique index -> <1ms)
    p = find_product_by_any_barcode(
        db, clean_val, active_only=True,
        options=[joinedload(Product.category), joinedload(Product.subcategory)]
    )

    # 2. Fast Path: Exact Speed Dial code (B-Tree unique index -> <1ms)
    if not p:
        p = db.query(Product).options(
            joinedload(Product.category),
            joinedload(Product.subcategory)
        ).filter(
            func.upper(Product.speed_dial_code) == clean_val.upper(),
            Product.is_active == True
        ).first()

    # 3. Fast Path: Exact SKU match (B-Tree unique index -> <1ms)
    if not p:
        p = db.query(Product).options(
            joinedload(Product.category),
            joinedload(Product.subcategory)
        ).filter(
            func.upper(Product.sku) == clean_val.upper(),
            Product.is_active == True
        ).first()

    # 4. Fallback: Legacy bracketed shortcode in product name (e.g. "T-Shirt {SD1}")
    if not p:
        bracket_val = f"%{{{clean_val}}}%"
        p = db.query(Product).options(
            joinedload(Product.category),
            joinedload(Product.subcategory)
        ).filter(
            Product.name.ilike(bracket_val),
            Product.is_active == True
        ).first()

    if not p:
        raise HTTPException(status_code=404, detail=f"Product with barcode / code '{barcode_val}' not found")

    p_out = ProductOut.model_validate(p)
    p_out.category_name = p.category.name if p.category else None
    p_out.subcategory_name = p.subcategory.name if p.subcategory else None
    return p_out

@router.get("/speed-dials", response_model=List[ProductOut])
def get_speed_dial_products(db: Session = Depends(get_db)):
    products = db.query(Product).filter(
        Product.is_speed_dial == True,
        Product.is_active == True
    ).order_by(Product.name).all()

    return [ProductOut.model_validate(p) for p in products]

@router.get("/colors", response_model=List[str])
def get_inventory_colors(db: Session = Depends(get_db)):
    """Returns a deduplicated, alphabetical list of all active product colors in inventory."""
    raw_colors = db.query(Product.color).filter(
        Product.is_active == True,
        Product.color != None,
        Product.color != ""
    ).distinct().all()
    cleaned = sorted(list(set(c[0].strip() for c in raw_colors if c[0] and c[0].strip())))
    return cleaned

def _adjacent_swap_variants(query_str: str, limit: int = 6) -> List[str]:
    """Generates single adjacent-letter transposition variants (e.g. 'Tse' -> ['Ste', 'Tes'])."""
    q = query_str.strip()
    if len(q) < 3 or len(q) > 16 or not any(ch.isalpha() for ch in q):
        return []
    variants = []
    seen = {q.lower()}
    for i in range(len(q) - 1):
        if q[i].lower() == q[i + 1].lower():
            continue
        swapped = q[:i] + q[i + 1] + q[i] + q[i + 2:]
        low = swapped.lower()
        if low not in seen:
            seen.add(low)
            variants.append(swapped)
            if len(variants) >= limit:
                break
    return variants


@router.get("/similar", response_model=List[ProductOut])
def search_similar_products(
    q: str = Query("", description="Optional product name query"),
    purchase_price: Optional[float] = Query(None, ge=0),
    selling_price: Optional[float] = Query(None, ge=0),
    category_id: Optional[int] = Query(None),
    limit: int = Query(8, ge=1, le=20),
    db: Session = Depends(get_db)
):
    """
    Finds similar active products matching Name (including typo tolerance) and/or Price closeness.
    Ranks exact & closest price matches first when Purchase/Selling Price is provided.
    """
    clean_q = (q or "").strip()
    has_name = len(clean_q) >= 2
    has_sell = selling_price is not None and selling_price > 0
    has_buy = purchase_price is not None and purchase_price > 0

    if not has_name and not has_sell and not has_buy:
        return []

    is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
    if is_pg and has_name and len(clean_q) >= 3:
        try:
            db.execute(text("SET LOCAL pg_trgm.word_similarity_threshold = 0.35"))
        except Exception:
            pass

    filters = [Product.is_active == True]

    if has_name:
        s = f"%{clean_q}%"
        or_clauses = [
            Product.name.ilike(s),
            Product.barcode.ilike(f"{clean_q}%"),
            Product.speed_dial_code.ilike(clean_q),
            Product.vendor_code.ilike(s),
            Product.brand.ilike(s),
            Product.color.ilike(s)
        ]
        # Token AND/OR flexibility for multi-word names like "Cotton Frock" matching "Cotton Kids Frock"
        tokens = [t.strip() for t in clean_q.split() if len(t.strip()) >= 2]
        if len(tokens) > 1:
            or_clauses.append(and_(*[Product.name.ilike(f"%{tok}%") for tok in tokens[:4]]))

        if len(clean_q) >= 3 and any(c.isalpha() for c in clean_q):
            for sw in _adjacent_swap_variants(clean_q):
                or_clauses.append(Product.name.ilike(f"%{sw}%"))
            if is_pg:
                or_clauses.append(Product.name.op("%>")(clean_q))

        filters.append(or_(*or_clauses))
    else:
        # Pure price-based similarity when name isn't typed yet
        price_clauses = []
        if has_sell:
            tol_s = max(30.0, selling_price * 0.20)
            price_clauses.append(and_(Product.selling_price >= max(0.0, selling_price - tol_s), Product.selling_price <= selling_price + tol_s))
        if has_buy:
            tol_b = max(25.0, purchase_price * 0.20)
            price_clauses.append(and_(Product.purchase_price >= max(0.0, purchase_price - tol_b), Product.purchase_price <= purchase_price + tol_b))
        if price_clauses:
            filters.append(or_(*price_clauses))
        if category_id:
            filters.append(Product.category_id == category_id)

    query = (
        db.query(Product)
        .options(joinedload(Product.category), joinedload(Product.subcategory))
        .filter(*filters)
    )

    q_lower = clean_q.lower()
    tokens_lower = [t.lower() for t in clean_q.split() if len(t) >= 2]

    if has_name:
        sql_rank_whens = [
            (
                or_(
                    func.lower(Product.name) == q_lower,
                    Product.barcode == clean_q,
                    func.upper(Product.speed_dial_code) == clean_q.upper(),
                ),
                0,
            ),
            (Product.name.ilike(f"{clean_q}%"), 1),
            (Product.name.ilike(f"%{clean_q}%"), 2),
        ]
        sql_tokens = [t.strip() for t in clean_q.split() if len(t.strip()) >= 2]
        if len(sql_tokens) > 1:
            sql_rank_whens.append(
                (and_(*[Product.name.ilike(f"%{tok}%") for tok in sql_tokens[:4]]), 3)
            )
        sql_rank = case(*sql_rank_whens, else_=4)
        if is_pg and len(clean_q) >= 3:
            query = query.order_by(
                sql_rank.asc(),
                desc(func.word_similarity(clean_q, Product.name)),
                desc(Product.id),
            )
        else:
            query = query.order_by(sql_rank.asc(), desc(Product.id))
        candidates = query.limit(150).all()
    else:
        candidates = query.order_by(desc(Product.id)).limit(100).all()

    def score_candidate(p: Product):
        p_name = (p.name or "").strip().lower()
        # Price closeness distance (smaller = closer)
        price_dist = 0.0
        if has_sell:
            price_dist += abs((p.selling_price or 0.0) - selling_price) * 1.2
        if has_buy:
            price_dist += abs((p.purchase_price or 0.0) - purchase_price)
        cat_penalty = 0 if (not category_id or p.category_id == category_id) else 1

        if has_name:
            # Name closeness tier: 0 exact, 1 prefix, 2 substring, 3 all words, 4 fuzzy/attribute
            if p_name == q_lower:
                name_tier = 0
            elif p_name.startswith(q_lower):
                name_tier = 1
            elif q_lower in p_name:
                name_tier = 2
            elif tokens_lower and all(tok in p_name for tok in tokens_lower):
                name_tier = 3
            else:
                name_tier = 4

            word_hits = sum(1 for tok in tokens_lower if tok in p_name) if tokens_lower else 0
            str_ratio = SequenceMatcher(None, q_lower, p_name).ratio() if p_name else 0.0
            # Name relevance ALWAYS ranks above price; price breaks ties within the same match tier
            return (name_tier, -word_hits, -round(str_ratio, 3), cat_penalty, round(price_dist, 2), -p.id)

        # Pure price-based similarity when name isn't typed yet
        exact_price_bucket = 0 if price_dist < 1.0 else (1 if price_dist <= 25.0 else 2)
        return (exact_price_bucket, round(price_dist, 2), cat_penalty, -p.id)

    candidates.sort(key=score_candidate)

    # Cap repetitive multi-size rows so 1 product with 12 sizes cannot crowd out other matches
    top_items: List[Product] = []
    skipped_variants: List[Product] = []
    per_name_count: dict[str, int] = {}
    seen_name_price: set[tuple] = set()

    for p in candidates:
        name_key = (p.name or "").strip().lower()
        batch_key = (name_key, round(float(p.purchase_price or 0.0), 2), round(float(p.selling_price or 0.0), 2))
        count_for_name = per_name_count.get(name_key, 0)
        if batch_key not in seen_name_price and count_for_name < 2:
            top_items.append(p)
            seen_name_price.add(batch_key)
            per_name_count[name_key] = count_for_name + 1
            if len(top_items) >= limit:
                break
        else:
            skipped_variants.append(p)

    # Pass 2: if fewer than `limit` distinct items exist, fill remaining slots with size variants
    if len(top_items) < limit:
        for p in skipped_variants:
            name_key = (p.name or "").strip().lower()
            count_for_name = per_name_count.get(name_key, 0)
            if count_for_name < 2 or not has_name:
                top_items.append(p)
                per_name_count[name_key] = count_for_name + 1
                if len(top_items) >= limit:
                    break
        if len(top_items) < limit:
            used_ids = {p.id for p in top_items}
            for p in skipped_variants:
                if p.id not in used_ids:
                    top_items.append(p)
                    if len(top_items) >= limit:
                        break

    results = []
    for p in top_items:
        p_out = ProductOut.model_validate(p)
        p_out.category_name = p.category.name if p.category else None
        p_out.subcategory_name = p.subcategory.name if p.subcategory else None
        results.append(p_out)
    return results


@router.get("", response_model=ProductSearchResult)
def list_products(
    page: int = 1,
    page_size: int = 50,
    search: Optional[str] = None,
    category_id: Optional[int] = None,
    subcategory_id: Optional[int] = None,
    size: Optional[str] = None,
    color: Optional[str] = None,
    low_stock_only: bool = False,
    sort_by: Optional[str] = "id",
    sort_order: Optional[str] = "desc",
    db: Session = Depends(get_db)
):
    filters = [Product.is_active == True]
    clean_q = (search or "").strip()
    is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
    has_alpha = any(ch.isalpha() for ch in clean_q)
    use_fuzzy = len(clean_q) >= 3 and has_alpha
    swap_variants = _adjacent_swap_variants(clean_q) if use_fuzzy else []

    if clean_q:
        if is_pg and use_fuzzy:
            try:
                db.execute(text("SET LOCAL pg_trgm.word_similarity_threshold = 0.35"))
            except Exception:
                pass

        s = f"%{clean_q}%"
        alias_subq = db.query(ProductBarcode.product_id).filter(ProductBarcode.barcode.ilike(s))
        search_clauses = [
            Product.barcode.ilike(s),
            Product.id.in_(alias_subq),
            Product.speed_dial_code.ilike(s),
            Product.sku.ilike(s),
            Product.name.ilike(s),
            Product.manufacture_code.ilike(s),
            Product.vendor_code.ilike(s),
            Product.brand.ilike(s),
            Product.color.ilike(s),
            Product.size.ilike(s)
        ]

        if use_fuzzy:
            for sw in swap_variants:
                search_clauses.append(Product.name.ilike(f"%{sw}%"))
            if is_pg:
                search_clauses.append(Product.name.op("%>")(clean_q))

        filters.append(or_(*search_clauses))

    if category_id:
        filters.append(Product.category_id == category_id)
    if subcategory_id:
        filters.append(Product.subcategory_id == subcategory_id)
    if size:
        filters.append(Product.size.ilike(f"%{size}%"))
    if color:
        filters.append(Product.color.ilike(f"%{color}%"))
    if low_stock_only:
        filters.append(Product.min_stock_alert >= 0)
        filters.append(Product.stock_quantity <= Product.min_stock_alert)

    # Ultra-fast indexed count on 100,000+ items without eager joins
    total = db.query(func.count(Product.id)).filter(*filters).scalar() or 0

    query = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(*filters)

    order_func = asc if (sort_order or "").lower() == "asc" else desc
    sort_field = (sort_by or "id").lower()

    if clean_q and sort_field == "id":
        # Accuracy-first ordering: Exact -> Prefix -> Substring -> Typo/Fuzzy similarity
        swap_cond = or_(*[Product.name.ilike(f"%{sw}%") for sw in swap_variants]) if swap_variants else None
        rank_whens = [
            (
                or_(
                    Product.barcode == clean_q,
                    func.upper(Product.speed_dial_code) == clean_q.upper(),
                    func.upper(Product.sku) == clean_q.upper(),
                    func.lower(Product.name) == clean_q.lower()
                ),
                0
            ),
            (
                or_(
                    Product.name.ilike(f"{clean_q}%"),
                    Product.barcode.ilike(f"{clean_q}%"),
                    Product.speed_dial_code.ilike(f"{clean_q}%")
                ),
                1
            ),
            (
                or_(
                    Product.name.ilike(f"%{clean_q}%"),
                    Product.vendor_code.ilike(f"%{clean_q}%"),
                    Product.color.ilike(f"%{clean_q}%"),
                    Product.size.ilike(f"%{clean_q}%")
                ),
                2
            )
        ]
        if swap_cond is not None:
            rank_whens.append((swap_cond, 3))

        accuracy_rank = case(*rank_whens, else_=4)
        if is_pg and use_fuzzy:
            products = query.order_by(
                accuracy_rank.asc(),
                desc(func.word_similarity(clean_q, Product.name)),
                desc(Product.id)
            ).offset((page - 1) * page_size).limit(page_size).all()
        else:
            products = query.order_by(
                accuracy_rank.asc(),
                desc(Product.id)
            ).offset((page - 1) * page_size).limit(page_size).all()
    else:
        if sort_field == "name":
            order_clause = order_func(func.lower(Product.name))
        elif sort_field == "size":
            order_clause = order_func(Product.size)
        elif sort_field in ("cost", "purchase_price"):
            order_clause = order_func(Product.purchase_price)
        elif sort_field in ("price", "sell", "selling_price"):
            order_clause = order_func(Product.selling_price)
        elif sort_field in ("stock", "stock_quantity"):
            order_clause = order_func(Product.stock_quantity)
        elif sort_field == "barcode":
            order_clause = order_func(Product.barcode)
        else:
            order_clause = order_func(Product.id)

        products = query.order_by(order_clause, desc(Product.id)).offset((page - 1) * page_size).limit(page_size).all()

    items = []
    for p in products:
        p_out = ProductOut.model_validate(p)
        p_out.category_name = p.category.name if p.category else None
        p_out.subcategory_name = p.subcategory.name if p.subcategory else None
        items.append(p_out)

    return ProductSearchResult(
        items=items,
        total=total,
        page=page,
        page_size=page_size
    )

@router.post("", response_model=ProductOut)
def create_product(
    product_in: ProductCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    barcode_val = (product_in.barcode or "").strip()
    if not barcode_val:
        barcode_val = generate_next_daily_barcode(db)
        product_in.barcode = barcode_val

    existing, _match_type = find_barcode_owner(db, barcode_val)
    if existing:
        raise HTTPException(status_code=400, detail=f"Barcode '{barcode_val}' already exists on '{existing.name}'. Please use a unique barcode.")

    if product_in.speed_dial_code and product_in.speed_dial_code.strip():
        clean_code = product_in.speed_dial_code.strip().upper()
        dup_code = db.query(Product).filter(Product.is_active == True, func.upper(Product.speed_dial_code) == clean_code).first()
        if dup_code:
            raise HTTPException(status_code=400, detail=f"Speed dial code '{clean_code}' is already assigned to '{dup_code.name}'")

    effective_cost = product_in.purchase_price + (product_in.transportation_cost or 0.0)
    margin_percent = product_in.margin_percent
    if margin_percent == 0 and effective_cost > 0 and product_in.selling_price > 0:
        margin_percent = round(((product_in.selling_price - effective_cost) / effective_cost) * 100, 2)

    extra_barcodes_in = product_in.extra_barcodes
    product_dict = product_in.model_dump(exclude={"category_name", "subcategory_name", "extra_barcodes"})
    product_dict["margin_percent"] = margin_percent

    # Normalize size: Never store 'Standard', normalize 'Free Size' to compact 'F SZ'
    if product_dict.get("size"):
        s_clean = str(product_dict["size"]).strip()
        if s_clean.lower() in ["standard", "none", "nan", "-"]:
            product_dict["size"] = None
        elif s_clean.lower() in ["free size", "freesize", "fs"]:
            product_dict["size"] = "F SZ"
        else:
            product_dict["size"] = s_clean
    else:
        product_dict["size"] = None

    # Ensure GST, CGST, and SGST consistency
    gst_val = product_dict.get("gst_percent", 0.0) or 0.0
    cgst_val = product_dict.get("cgst_percent", 0.0) or 0.0
    sgst_val = product_dict.get("sgst_percent", 0.0) or 0.0

    if gst_val > 0 and cgst_val == 0.0 and sgst_val == 0.0:
        cgst_val = round(gst_val / 2.0, 2)
        sgst_val = round(gst_val / 2.0, 2)
    elif (cgst_val > 0 or sgst_val > 0):
        gst_val = round(cgst_val + sgst_val, 2)

    product_dict["gst_percent"] = gst_val
    product_dict["cgst_percent"] = cgst_val
    product_dict["sgst_percent"] = sgst_val

    product = Product(**product_dict)
    product.average_landed_cost = (product.purchase_price or 0.0) + (product.transportation_cost or 0.0)
    
    db.add(product)
    db.flush()

    if extra_barcodes_in:
        sync_product_extra_barcodes(db, product, extra_barcodes_in, strict=True)

    if (product.stock_quantity or 0) > 0:
        inventory_ledger_service.record_manual_stock_adjustment(
            db=db,
            product=product,
            new_stock_quantity=product.stock_quantity,
            reason="Initial Product Creation Setup",
            user_id=current_user.id
        )

    history = ProductPriceHistory(
        product_id=product.id,
        old_purchase_price=0.0,
        new_purchase_price=product.purchase_price,
        old_selling_price=0.0,
        new_selling_price=product.selling_price,
        old_mrp=0.0,
        new_mrp=product.mrp,
        reason="Initial Product Setup",
        changed_by=current_user.full_name or current_user.username
    )
    db.add(history)

    db.commit()
    db.refresh(product)
    
    log_action(db, user_id=current_user.id, action_type="CREATE_PRODUCT", entity="PRODUCT", entity_id=str(product.id), details={"name": product.name, "barcode": product.barcode})
    trigger_instant_cloud_sync()
    return ProductOut.model_validate(product)

@router.post("/multi-size", response_model=List[ProductOut])
def create_multi_size_products(
    payload: ProductMultiSizeCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Resolve items to create (supporting both new bundle variants and legacy sizes list)
    items_to_create = []
    if payload.variants and len(payload.variants) > 0:
        for v in payload.variants:
            sz = (v.size or "").strip()
            if sz.lower() in ["free size", "freesize", "fs"]:
                sz = "F SZ"
            elif sz.lower() in ["standard", "none", "nan", "-"]:
                sz = None
            sd_raw = (getattr(v, "speed_dial_code", None) or "").strip().upper()
            items_to_create.append({
                "size": sz,
                "color": v.color.strip() if (v.color and v.color.strip()) else (payload.color or None),
                "quantity": v.quantity if (v.quantity and v.quantity > 0) else 1,
                "speed_dial_code": sd_raw or None
            })
    elif payload.sizes and len(payload.sizes) > 0:
        for sz_raw in payload.sizes:
            sz = (sz_raw or "").strip()
            if sz.lower() in ["free size", "freesize", "fs"]:
                sz = "F SZ"
            elif sz.lower() in ["standard", "none", "nan", "-"]:
                sz = None
            items_to_create.append({
                "size": sz,
                "color": payload.color or None,
                "quantity": payload.stock_per_size if (payload.stock_per_size and payload.stock_per_size > 0) else 1
            })
    else:
        raise HTTPException(status_code=400, detail="Please select at least one size or bunch variant")

    created_products = []
    base_timestamp = int(datetime.utcnow().timestamp())

    effective_cost = payload.purchase_price + (payload.transportation_cost or 0.0)
    margin_percent = 0.0
    if effective_cost > 0 and payload.selling_price > 0:
        margin_percent = round(((payload.selling_price - effective_cost) / effective_cost) * 100, 2)

    user_base_barcode = payload.base_barcode.strip() if (payload.base_barcode and payload.base_barcode.strip()) else None
    reserved_batch_barcodes = set()
    # Pre-validate per-row and batch speed dial codes before inserting
    has_row_speed_dials = any(item.get("speed_dial_code") for item in items_to_create)
    reserved_batch_speed_dials = set()
    for idx, item in enumerate(items_to_create):
        seq = idx + 1
        candidate_sd = item.get("speed_dial_code")
        if not candidate_sd and not has_row_speed_dials and payload.speed_dial_code and payload.speed_dial_code.strip():
            candidate_sd = f"{payload.speed_dial_code.strip().upper()}-{seq}"
        if candidate_sd:
            if candidate_sd in reserved_batch_speed_dials:
                raise HTTPException(
                    status_code=400,
                    detail=f"Duplicate Speed Dial '{candidate_sd}' inside variant rows."
                )
            dup_sd = db.query(Product).filter(
                Product.is_active == True,
                func.upper(Product.speed_dial_code) == candidate_sd
            ).first()
            if dup_sd:
                raise HTTPException(
                    status_code=400,
                    detail=f"Speed Dial '{candidate_sd}' is already assigned to '{dup_sd.name}'."
                )
            reserved_batch_speed_dials.add(candidate_sd)
        item["resolved_speed_dial_code"] = candidate_sd

    for idx, item in enumerate(items_to_create):
        seq = idx + 1
        barcode_val = None
        # Variant 1 can adopt user_base_barcode if specified and currently free
        if idx == 0 and user_base_barcode:
            exists, _mt = find_barcode_owner(db, user_base_barcode)
            if not exists and user_base_barcode not in reserved_batch_barcodes:
                barcode_val = user_base_barcode
                reserved_batch_barcodes.add(barcode_val)

        if not barcode_val:
            barcode_val = generate_next_daily_barcode(db, reserved_batch_barcodes)

        sz_label = item["size"] or "VAR"
        sku_val = f"DLY-{sz_label}-{base_timestamp}-{seq}"
        speed_code = item.get("resolved_speed_dial_code")

        prod = Product(
            barcode=barcode_val,
            sku=sku_val,
            name=f"{payload.name}",
            category_id=payload.category_id,
            subcategory_id=payload.subcategory_id,
            vendor_code=payload.vendor_code,
            brand=payload.brand,
            gender=payload.gender,
            age_group=payload.age_group,
            size=item["size"],
            color=item["color"],
            fabric=payload.fabric,
            season=payload.season,
            purchase_price=payload.purchase_price,
            transportation_cost=payload.transportation_cost or 0.0,
            average_landed_cost=effective_cost,
            selling_price=payload.selling_price,
            mrp=payload.mrp or payload.selling_price or 0.0,
            gst_percent=payload.gst_percent,
            cgst_percent=payload.cgst_percent if (payload.cgst_percent or payload.sgst_percent) else round(payload.gst_percent / 2.0, 2),
            sgst_percent=payload.sgst_percent if (payload.cgst_percent or payload.sgst_percent) else round(payload.gst_percent / 2.0, 2),
            margin_percent=margin_percent,
            stock_quantity=item["quantity"],
            min_stock_alert=payload.min_stock_alert,
            is_speed_dial=bool(speed_code),
            speed_dial_code=speed_code,
            speed_dial_color=payload.speed_dial_color,
            is_active=True
        )
        db.add(prod)
        db.flush()

        if (prod.stock_quantity or 0) > 0:
            inventory_ledger_service.record_manual_stock_adjustment(
                db=db,
                product=prod,
                new_stock_quantity=prod.stock_quantity,
                reason="Initial Multi-Size Setup",
                user_id=current_user.id
            )

        history = ProductPriceHistory(
            product_id=prod.id,
            old_purchase_price=0.0,
            new_purchase_price=prod.purchase_price,
            old_selling_price=0.0,
            new_selling_price=prod.selling_price,
            old_mrp=0.0,
            new_mrp=prod.mrp,
            reason="Multi-size setup",
            changed_by=current_user.full_name or current_user.username
        )
        db.add(history)
        created_products.append(prod)

    db.commit()
    for p in created_products:
        db.refresh(p)

    log_action(db, user_id=current_user.id, action_type="CREATE_MULTI_SIZE_PRODUCT", entity="PRODUCT", details={"count": len(created_products), "name": payload.name})
    trigger_instant_cloud_sync()
    return [ProductOut.model_validate(p) for p in created_products]

@router.get("/{product_id}/price-history", response_model=List[ProductPriceHistoryOut])
def get_product_price_history(product_id: int, db: Session = Depends(get_db)):
    return db.query(ProductPriceHistory).filter(ProductPriceHistory.product_id == product_id).order_by(desc(ProductPriceHistory.created_at)).all()

def _apply_product_updates(
    db: Session,
    product: Product,
    update_data: dict,
    current_user: User,
    reason: str = "Price Update",
    use_avco_for_margin: bool = False,
    orig_prices: Optional[tuple] = None,
    action_type: str = "UPDATE_PRODUCT"
) -> ProductOut:
    """Shared helper to validate, normalize, audit, and commit product updates."""
    has_extra_barcodes = "extra_barcodes" in update_data
    extra_barcodes_upd = update_data.pop("extra_barcodes", None)
    if "barcode" in update_data and update_data["barcode"] != product.barcode:
        existing, _mt = find_barcode_owner(db, update_data["barcode"], exclude_product_id=product.id)
        if existing:
            raise HTTPException(status_code=400, detail=f"Barcode already assigned to '{existing.name}'")

    if "speed_dial_code" in update_data:
        new_dial_code = update_data["speed_dial_code"]
        if new_dial_code and str(new_dial_code).strip():
            clean_code = str(new_dial_code).strip().upper()
            if clean_code != (product.speed_dial_code or "").upper():
                dup = db.query(Product).filter(
                    Product.is_active == True,
                    Product.id != product.id,
                    func.upper(Product.speed_dial_code) == clean_code
                ).first()
                if dup:
                    raise HTTPException(status_code=400, detail=f"Speed dial code '{clean_code}' is already assigned to '{dup.name}'")
            update_data["speed_dial_code"] = clean_code
            update_data["is_speed_dial"] = True
        else:
            update_data["speed_dial_code"] = None
            update_data["is_speed_dial"] = False

    # Normalize size on update
    if "size" in update_data:
        sz_raw = update_data["size"]
        if sz_raw:
            s_clean = str(sz_raw).strip()
            if s_clean.lower() in ["standard", "none", "nan", "-"]:
                update_data["size"] = None
            elif s_clean.lower() in ["free size", "freesize", "fs"]:
                update_data["size"] = "F SZ"
            else:
                update_data["size"] = s_clean
        else:
            update_data["size"] = None

    if orig_prices is not None:
        p_price_old, t_cost_old, s_price_old, mrp_old = orig_prices
    else:
        p_price_old = product.purchase_price
        t_cost_old = getattr(product, "transportation_cost", 0.0) or 0.0
        s_price_old = product.selling_price
        mrp_old = product.mrp

    p_price = update_data.get("purchase_price", product.purchase_price)
    t_cost = update_data.get("transportation_cost", getattr(product, "transportation_cost", 0.0) or 0.0)
    s_price = update_data.get("selling_price", product.selling_price)
    mrp_new = update_data.get("mrp", product.mrp)

    if use_avco_for_margin and float(product.average_landed_cost or 0.0) > 0:
        effective_cost = float(product.average_landed_cost)
    else:
        effective_cost = (p_price or 0.0) + (t_cost or 0.0)

    if effective_cost > 0 and s_price > 0:
        update_data["margin_percent"] = round(((s_price - effective_cost) / effective_cost) * 100, 2)

    # Sync GST / CGST / SGST if any is updated
    if "cgst_percent" in update_data or "sgst_percent" in update_data:
        c_val = update_data.get("cgst_percent", product.cgst_percent or 0.0)
        s_val = update_data.get("sgst_percent", product.sgst_percent or 0.0)
        update_data["gst_percent"] = round((c_val or 0.0) + (s_val or 0.0), 2)
    elif "gst_percent" in update_data:
        g_val = update_data["gst_percent"] or 0.0
        update_data["cgst_percent"] = round(g_val / 2.0, 2)
        update_data["sgst_percent"] = round(g_val / 2.0, 2)

    price_changed = (p_price != p_price_old) or (t_cost != t_cost_old) or (s_price != s_price_old) or (mrp_new != mrp_old)

    old_stock = product.stock_quantity
    new_stock = update_data.get("stock_quantity")
    if new_stock is not None and new_stock != old_stock:
        inventory_ledger_service.record_manual_stock_adjustment(
            db=db,
            product=product,
            new_stock_quantity=new_stock,
            reason=reason or "Manual Inventory Adjustment",
            user_id=current_user.id
        )

    for field, value in update_data.items():
        if field != "stock_quantity":
            setattr(product, field, value)

    if price_changed:
        history = ProductPriceHistory(
            product_id=product.id,
            old_purchase_price=p_price_old,
            new_purchase_price=p_price,
            old_selling_price=s_price_old,
            new_selling_price=s_price,
            old_mrp=mrp_old,
            new_mrp=mrp_new,
            reason=reason,
            changed_by=current_user.full_name or current_user.username
        )
        db.add(history)

    if has_extra_barcodes:
        sync_product_extra_barcodes(db, product, extra_barcodes_upd, strict=True)

    product.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(product)

    log_action(db, user_id=current_user.id, action_type=action_type, entity="PRODUCT", entity_id=str(product.id))
    trigger_instant_cloud_sync()
    p_out = ProductOut.model_validate(product)
    p_out.category_name = product.category.name if product.category else None
    p_out.subcategory_name = product.subcategory.name if product.subcategory else None
    return p_out


@router.put("/{product_id}", response_model=ProductOut)
def update_product(
    product_id: int,
    product_in: ProductUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    product = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    update_data = product_in.model_dump(exclude_unset=True)
    reason = update_data.pop("price_change_reason", "Price Update")
    return _apply_product_updates(db, product, update_data, current_user, reason=reason)


@router.post("/{product_id}/restock", response_model=ProductOut)
def restock_and_update_product(
    product_id: int,
    payload: ProductRestockUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Quick Restock + Update Existing Product:
    - If add_stock_qty > 0: records Moving AVCO purchase inward (blending old AVCO with incoming batch cost).
    - Updates any modified product fields, GST, and Price History atomically.
    """
    product = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(Product.id == product_id, Product.is_active == True).first()
    if not product:
        raise HTTPException(status_code=404, detail="Active product not found")

    orig_prices = (
        product.purchase_price,
        getattr(product, "transportation_cost", 0.0) or 0.0,
        product.selling_price,
        product.mrp
    )

    update_data = payload.model_dump(exclude_unset=True)
    add_qty = int(update_data.pop("add_stock_qty", 0) or 0)
    restock_reason = update_data.pop("restock_reason", None) or "Quick Restock"
    reason = update_data.pop("price_change_reason", None) or (f"Quick Restock (+{add_qty} pcs)" if add_qty > 0 else restock_reason)

    if add_qty > 0:
        # Remove manual stock_quantity override so inward math exclusively increments stock cleanly
        update_data.pop("stock_quantity", None)
        inward_cost = update_data.get("purchase_price", product.purchase_price)
        inward_transport = update_data.get("transportation_cost", getattr(product, "transportation_cost", 0.0) or 0.0)
        movement = inventory_ledger_service.record_purchase_inward(
            db=db,
            product=product,
            quantity=add_qty,
            unit_cost_price=inward_cost,
            allocated_freight=inward_transport,
            purchase_number=None,
            user_id=current_user.id
        )
        movement.reason = f"Quick Restock (+{add_qty} pcs)"

    return _apply_product_updates(
        db=db,
        product=product,
        update_data=update_data,
        current_user=current_user,
        reason=reason,
        use_avco_for_margin=(add_qty > 0),
        orig_prices=orig_prices,
        action_type="RESTOCK_PRODUCT" if add_qty > 0 else "UPDATE_PRODUCT"
    )


@router.put("/{product_id}/speed-dial", response_model=ProductOut)
def toggle_product_speed_dial(
    product_id: int,
    req: SpeedDialToggleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    product = db.query(Product).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    if req.speed_dial_code and req.speed_dial_code.strip():
        clean_code = req.speed_dial_code.strip().upper()
        if clean_code != (product.speed_dial_code or "").upper():
            dup = db.query(Product).filter(Product.is_active == True, Product.id != product.id, func.upper(Product.speed_dial_code) == clean_code).first()
            if dup:
                raise HTTPException(status_code=400, detail=f"Speed dial code '{clean_code}' is already assigned to '{dup.name}'")
        product.speed_dial_code = clean_code
        product.is_speed_dial = True
    else:
        product.speed_dial_code = None
        product.is_speed_dial = False

    if req.speed_dial_color:
        product.speed_dial_color = req.speed_dial_color

    db.commit()
    db.refresh(product)
    trigger_instant_cloud_sync()
    return ProductOut.model_validate(product)

@router.delete("/{product_id}")
def delete_product(
    product_id: int,
    current_user: User = Depends(require_owner),
    db: Session = Depends(get_db)
):
    product = db.query(Product).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    from app.models.invoice import InvoiceItem
    from app.models.purchase import PurchaseItem
    from app.models.return_order import ReturnItem

    has_invoices = db.query(InvoiceItem).filter(InvoiceItem.product_id == product_id).first() is not None
    has_purchases = db.query(PurchaseItem).filter(PurchaseItem.product_id == product_id).first() is not None
    has_returns = db.query(ReturnItem).filter(ReturnItem.product_id == product_id).first() is not None

    if not has_invoices and not has_purchases and not has_returns:
        # Zero sales & purchase history: Safe to HARD DELETE completely from database & pgAdmin
        db.query(ProductPriceHistory).filter(ProductPriceHistory.product_id == product_id).delete(synchronize_session=False)
        db.delete(product)
        db.commit()
        log_action(db, user_id=current_user.id, action_type="HARD_DELETE_PRODUCT", entity="PRODUCT", entity_id=str(product_id), details={"name": product.name, "barcode": product.barcode})
        trigger_instant_cloud_sync()
        return {"message": "Product permanently deleted from database", "hard_deleted": True}
    else:
        # Has transaction history: SOFT DELETE to protect past invoices, accounting, and tax audits
        product.is_active = False
        db.commit()
        log_action(db, user_id=current_user.id, action_type="DELETE_PRODUCT", entity="PRODUCT", entity_id=str(product.id), details={"name": product.name, "barcode": product.barcode, "soft_deleted": True})
        trigger_instant_cloud_sync()
        return {"message": "Product archived (deactivated to preserve past sales and accounting records)", "hard_deleted": False}

@router.get("/deleted-products", response_model=List[ProductOut])
def get_deleted_products(db: Session = Depends(get_db)):
    """
    Returns all soft-deleted / inactive products with category names.
    Allows store owners to view and restore archived inventory items.
    """
    deleted_prods = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(
        Product.is_active == False
    ).order_by(Product.id.desc()).all()

    results = []
    for p in deleted_prods:
        p_out = ProductOut.model_validate(p)
        p_out.category_name = p.category.name if p.category else None
        p_out.subcategory_name = p.subcategory.name if p.subcategory else None
        results.append(p_out)
    return results


@router.put("/{product_id}/restore", response_model=ProductOut)
def restore_deleted_product(
    product_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Restores a soft-deleted product back to active inventory (is_active = True).
    """
    product = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(Product.id == product_id).first()

    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    if product.is_active:
        raise HTTPException(status_code=400, detail="Product is already active")

    product.is_active = True
    db.commit()
    db.refresh(product)

    log_action(
        db,
        user_id=current_user.id,
        action_type="RESTORE_PRODUCT",
        entity="PRODUCT",
        entity_id=str(product.id),
        details={"name": product.name, "barcode": product.barcode}
    )
    trigger_instant_cloud_sync()

    p_out = ProductOut.model_validate(product)
    p_out.category_name = product.category.name if product.category else None
    p_out.subcategory_name = product.subcategory.name if product.subcategory else None
    return p_out


# --- Damaged & Defective Products Section ---

@router.get("/damaged-products")
def get_damaged_products(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db)
):
    """
    Returns damaged/defective products with server-side SQL aggregation and pagination.
    Instant response (<15ms) even with 100,000+ items.
    """
    from sqlalchemy import text

    # 1. Total Store-wide Damaged Inventory Loss via high-speed SQL (<5ms)
    sum_row = db.execute(text("""
        SELECT 
            COUNT(*) AS total_items_count,
            COALESCE(SUM(damaged_quantity), 0) AS total_qty,
            COALESCE(SUM(damaged_quantity * COALESCE(average_landed_cost, purchase_price, 0)), 0) AS total_loss
        FROM products
        WHERE is_active = TRUE AND damaged_quantity > 0;
    """)).fetchone()

    total_count = sum_row[0] or 0
    total_qty = sum_row[1] or 0
    total_loss = float(sum_row[2] or 0.0)

    # 2. Paginated items query
    base_filter = [Product.damaged_quantity > 0, Product.is_active == True]
    if search and search.strip():
        s = f"%{search.strip()}%"
        base_filter.append(or_(Product.name.ilike(s), Product.barcode.ilike(s), Product.sku.ilike(s)))
        filtered_count = db.query(func.count(Product.id)).filter(*base_filter).scalar() or 0
    else:
        filtered_count = total_count

    query = db.query(Product).options(joinedload(Product.category)).filter(*base_filter)
    items_p = query.order_by(desc(Product.id)).offset((page - 1) * page_size).limit(page_size).all()

    items = []
    for p in items_p:
        c_price = float(p.average_landed_cost or p.purchase_price)
        items.append({
            "id": p.id,
            "name": p.name,
            "barcode": p.barcode,
            "size": p.size,
            "color": p.color,
            "category_name": p.category.name if p.category else "",
            "damaged_quantity": p.damaged_quantity,
            "cost_price": c_price,
            "selling_price": p.selling_price,
            "loss_value": round(p.damaged_quantity * c_price, 2)
        })

    return {
        "items": items,
        "total_damaged_items_count": total_count,
        "total_filtered_count": filtered_count,
        "total_damaged_quantity": total_qty,
        "total_trapped_loss": round(total_loss, 2),
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, (filtered_count + page_size - 1) // page_size)
    }

@router.post("/mark-damaged")
def mark_product_damaged(
    req: MarkDamagedRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    product = db.query(Product).filter(Product.id == req.product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    if req.quantity <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be greater than 0")

    # Record in-store shelf damage write-off in movement ledger and update stock & damaged quantities
    inventory_ledger_service.record_in_store_damage_writeoff(
        db=db,
        product=product,
        quantity=req.quantity,
        reason=req.reason,
        user_id=current_user.id
    )

    db.commit()
    db.refresh(product)
    log_action(db, user_id=current_user.id, action_type="MARK_DAMAGED", entity="PRODUCT", entity_id=str(product.id), details={"qty": req.quantity, "reason": req.reason})
    trigger_instant_cloud_sync()
    return {"message": f"Marked {req.quantity} pcs of '{product.name}' as damaged/defective.", "damaged_quantity": product.damaged_quantity, "stock_quantity": product.stock_quantity}

@router.post("/restock-damaged")
def restock_damaged_product(
    req: RestockDamagedRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Restores/recovers quantity from damaged pool back into active saleable inventory."""
    product = db.query(Product).filter(Product.id == req.product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    if req.quantity <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be greater than 0")

    if req.quantity > (product.damaged_quantity or 0):
        raise HTTPException(status_code=400, detail=f"Cannot restock {req.quantity} pcs. Only {product.damaged_quantity} pcs are in damaged stock.")

    product.damaged_quantity -= req.quantity
    inventory_ledger_service.record_return_restock(
        db=db,
        product=product,
        quantity=req.quantity,
        invoiced_cost=product.average_landed_cost,
        user_id=current_user.id
    )

    db.commit()
    db.refresh(product)
    log_action(db, user_id=current_user.id, action_type="RESTOCK_DAMAGED", entity="PRODUCT", entity_id=str(product.id), details={"qty": req.quantity, "reason": req.reason})
    trigger_instant_cloud_sync()
    return {"message": f"Successfully recovered and restocked {req.quantity} pcs of '{product.name}' into active inventory!", "damaged_quantity": product.damaged_quantity, "stock_quantity": product.stock_quantity}

@router.get("/dead-stock")
def get_dead_stock(days: int = 60, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return analytics_service.get_dead_stock(db, days=days)

@router.get("/export-excel")
def export_inventory_excel(
    category_id: Optional[int] = None,
    subcategory_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Exports full active stock or filtered category/subcategory stock to Excel (.xlsx)
    with all product attributes for easy bulk edits and re-importing.
    """
    query = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(Product.is_active == True)

    if category_id:
        query = query.filter(Product.category_id == category_id)
    if subcategory_id:
        query = query.filter(Product.subcategory_id == subcategory_id)

    products = query.order_by(Product.name).all()

    data = []
    for p in products:
        data.append({
            "Barcode": p.barcode,
            "Product Name": p.name,
            "Category": p.category.name if p.category else "",
            "Subcategory": p.subcategory.name if p.subcategory else "",
            "Size": p.size or "",
            "Color": p.color or "",
            "Fabric": p.fabric or "",
            "Season / Festival": p.season or "",
            "Vendor Code": p.vendor_code or "",
            "Speed Dial Code": p.speed_dial_code or "",
            "Cost Price (₹)": p.purchase_price,
            "Selling Price (₹)": p.selling_price,
            "MRP (₹)": p.mrp or p.selling_price,
            "Margin (%)": p.margin_percent,
            "Stock Quantity": p.stock_quantity,
            "Min Alert Qty": p.min_stock_alert,
            "GST (%)": p.gst_percent,
            "CGST (%)": getattr(p, 'cgst_percent', 0.0) or (p.gst_percent / 2.0 if p.gst_percent else 0.0),
            "SGST (%)": getattr(p, 'sgst_percent', 0.0) or (p.gst_percent / 2.0 if p.gst_percent else 0.0)
        })

    import pandas as pd
    df = pd.DataFrame(data)
    if "Barcode" in df.columns:
        df["Barcode"] = df["Barcode"].astype(str)

    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Inventory Catalog')
        # Explicitly set text format (@) on Barcode column so Excel never formats as float
        try:
            ws = writer.sheets['Inventory Catalog']
            for cell in ws['A']:
                cell.number_format = '@'
        except Exception:
            pass
    output.seek(0)

    cat_part = f"Category_{category_id}" if category_id else "All_Inventory"
    sub_part = f"_Sub_{subcategory_id}" if subcategory_id else ""
    filename = f"DollyToys_Stock_{cat_part}{sub_part}.xlsx"
    return Response(
        content=output.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.post("/import-excel")
async def import_inventory_excel(
    file: UploadFile = File(...),
    current_user: User = Depends(require_owner),
    db: Session = Depends(get_db)
):
    """Imports products from Excel (.xlsx / .xls) or CSV into active inventory catalog."""
    import pandas as pd
    contents = await file.read()
    try:
        # Load with dtype=str to preserve exact numeric barcodes without .0 float conversion
        if file.filename.endswith('.csv'):
            df = pd.read_csv(io.BytesIO(contents), dtype=str)
        else:
            df = pd.read_excel(io.BytesIO(contents), dtype=str)
    except Exception:
        try:
            if file.filename.endswith('.csv'):
                df = pd.read_csv(io.BytesIO(contents))
            else:
                df = pd.read_excel(io.BytesIO(contents))
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed to parse Excel file: {str(e)}")

    # Normalize column headers
    df.columns = [str(c).strip().lower().replace(" ", "_").replace("_(₹)", "").replace("(%)", "").replace("(rs)", "").replace("(inr)", "").replace("/", "_") for c in df.columns]

    created_count = 0
    updated_count = 0

    # Cache existing categories
    cats = db.query(Category).all()
    cat_map = {c.name.lower().strip(): c.id for c in cats}

    def clean_text_field(v) -> str:
        if v is None or pd.isna(v):
            return ""
        s = str(v).strip()
        if s.lower() == 'nan':
            return ""
        # Strip trailing .0 if Excel converted integer/barcode to float
        if s.endswith('.0'):
            s = s[:-2]
        return s

    reserved_import_barcodes = set()
    for _, row in df.iterrows():
        barcode = clean_text_field(row.get("barcode", ""))
        if not barcode:
            barcode = generate_next_daily_barcode(db, reserved_import_barcodes)

        name = str(row.get("product_name", row.get("name", row.get("item_name", "")))).strip()
        if not name or name.lower() == 'nan':
            continue

        cat_name = str(row.get("category", "")).strip()
        cat_id = None
        if cat_name and cat_name.lower() != 'nan':
            c_key = cat_name.lower().strip()
            if c_key in cat_map:
                cat_id = cat_map[c_key]
            else:
                # Auto-create missing category
                new_cat = Category(name=cat_name.title())
                db.add(new_cat)
                db.flush()
                cat_map[c_key] = new_cat.id
                cat_id = new_cat.id

        size = clean_text_field(row.get("size", "")) or None
        color = clean_text_field(row.get("color", "")) or None
        fabric = clean_text_field(row.get("fabric", "")) or None
        vendor_code = clean_text_field(row.get("vendor_code", row.get("vendor", ""))) or None
        season = clean_text_field(row.get("season___festival", row.get("season", row.get("festival", "")))) or None
        if season and season.lower() == "all-season":
            season = "All Season"
        speed_dial = clean_text_field(row.get("speed_dial_code", row.get("speed_dial", ""))) or None

        def safe_float(v, default=0.0):
            try:
                val = float(v)
                return 0.0 if math.isnan(val) else val
            except (ValueError, TypeError):
                return default

        def safe_int(v, default=0):
            try:
                val = int(float(v))
                return 0 if math.isnan(val) else val
            except (ValueError, TypeError):
                return default

        purchase_price = safe_float(row.get("cost_price", row.get("purchase_price", row.get("cost", 0.0))))
        selling_price = safe_float(row.get("selling_price", row.get("price", 0.0)))
        mrp = safe_float(row.get("mrp", selling_price))
        stock_qty = safe_int(row.get("stock_quantity", row.get("stock", row.get("qty", 0))))
        min_alert = safe_int(row.get("min_alert_qty", row.get("min_stock_alert", 3)), default=3)
        gst = safe_float(row.get("gst", row.get("gst_percent", 0.0)))
        cgst = safe_float(row.get("cgst", row.get("cgst_percent", 0.0)))
        sgst = safe_float(row.get("sgst", row.get("sgst_percent", 0.0)))
        if gst > 0 and cgst == 0 and sgst == 0:
            cgst = round(gst / 2.0, 2)
            sgst = round(gst / 2.0, 2)
        elif (cgst > 0 or sgst > 0) and gst == 0:
            gst = round(cgst + sgst, 2)

        margin_percent = round(((selling_price - purchase_price) / purchase_price * 100), 2) if purchase_price > 0 else 0.0

        existing = db.query(Product).filter(Product.barcode == barcode).first()
        if existing:
            existing.name = name
            if cat_id: existing.category_id = cat_id
            if size: existing.size = size
            if color: existing.color = color
            if fabric: existing.fabric = fabric
            if vendor_code: existing.vendor_code = vendor_code
            if season: existing.season = season
            if speed_dial:
                existing.speed_dial_code = speed_dial
                existing.is_speed_dial = True
            existing.purchase_price = purchase_price
            existing.selling_price = selling_price
            existing.mrp = mrp
            existing.stock_quantity = stock_qty
            existing.min_stock_alert = min_alert
            existing.gst_percent = gst
            existing.cgst_percent = cgst
            existing.sgst_percent = sgst
            existing.margin_percent = margin_percent
            updated_count += 1
        else:
            prod = Product(
                barcode=barcode,
                sku=str(row.get("sku", f"DLY-{barcode[-6:]}")),
                name=name,
                category_id=cat_id,
                size=size,
                color=color,
                fabric=fabric,
                vendor_code=vendor_code,
                season=season,
                speed_dial_code=speed_dial,
                is_speed_dial=bool(speed_dial),
                purchase_price=purchase_price,
                selling_price=selling_price,
                mrp=mrp,
                gst_percent=gst,
                cgst_percent=cgst,
                sgst_percent=sgst,
                margin_percent=margin_percent,
                stock_quantity=stock_qty,
                min_stock_alert=min_alert,
                is_active=True
            )
            db.add(prod)
            created_count += 1

    db.commit()
    log_action(db, user_id=current_user.id, action_type="IMPORT_INVENTORY_EXCEL", entity="PRODUCT", details={"created": created_count, "updated": updated_count})
    return {
        "message": f"Successfully processed Stock Sheet: Added {created_count} new products, updated {updated_count} existing products.",
        "created_count": created_count,
        "updated_count": updated_count
    }

