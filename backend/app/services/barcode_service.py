from typing import Dict, Iterable, List, Optional, Tuple
from fastapi import HTTPException
from sqlalchemy.orm import Session
from app.models.product import Product, ProductBarcode


def _clean_code(code: Optional[str]) -> str:
    return (code or "").strip()


def find_product_by_any_barcode(
    db: Session,
    barcode: Optional[str],
    active_only: bool = True,
    options: Optional[list] = None,
) -> Optional[Product]:
    """Fast B-Tree lookup: checks primary Product.barcode first, then ProductBarcode aliases."""
    clean = _clean_code(barcode)
    if not clean:
        return None

    q_primary = db.query(Product)
    if options:
        q_primary = q_primary.options(*options)
    q_primary = q_primary.filter(Product.barcode == clean)
    if active_only:
        q_primary = q_primary.filter(Product.is_active == True)
    prod = q_primary.first()
    if prod:
        return prod

    alias = db.query(ProductBarcode.product_id).filter(ProductBarcode.barcode == clean).first()
    if not alias:
        return None

    q_alias = db.query(Product)
    if options:
        q_alias = q_alias.options(*options)
    q_alias = q_alias.filter(Product.id == alias[0])
    if active_only:
        q_alias = q_alias.filter(Product.is_active == True)
    return q_alias.first()


def find_barcode_owner(
    db: Session,
    barcode: Optional[str],
    exclude_product_id: Optional[int] = None,
) -> Tuple[Optional[Product], Optional[str]]:
    """Checks both primary and alias barcodes across ALL products (active + deleted)."""
    clean = _clean_code(barcode)
    if not clean:
        return None, None

    q_primary = db.query(Product).filter(Product.barcode == clean)
    if exclude_product_id is not None:
        q_primary = q_primary.filter(Product.id != exclude_product_id)
    prod = q_primary.first()
    if prod:
        return prod, "primary"

    q_alias = db.query(ProductBarcode).filter(ProductBarcode.barcode == clean)
    if exclude_product_id is not None:
        q_alias = q_alias.filter(ProductBarcode.product_id != exclude_product_id)
    alias = q_alias.first()
    if alias:
        owner = db.query(Product).filter(Product.id == alias.product_id).first()
        if owner:
            return owner, "alias"
    return None, None


def check_barcodes_batch_conflicts(
    db: Session,
    barcodes: Iterable[str],
    exclude_product_id: Optional[int] = None,
) -> Dict[str, dict]:
    """Single-roundtrip batch conflict check using indexed IN (...) queries."""
    clean_list = []
    seen = set()
    for b in barcodes or []:
        c = _clean_code(b)
        if c and c not in seen:
            seen.add(c)
            clean_list.append(c)

    if not clean_list:
        return {}

    conflicts: Dict[str, dict] = {}

    q_prim = db.query(
        Product.id, Product.name, Product.barcode, Product.selling_price, Product.size, Product.is_active
    ).filter(Product.barcode.in_(clean_list))
    if exclude_product_id is not None:
        q_prim = q_prim.filter(Product.id != exclude_product_id)
    for pid, pname, bc, sp, sz, is_act in q_prim.all():
        conflicts[bc] = {
            "product_id": pid,
            "name": pname,
            "selling_price": float(sp or 0.0),
            "size": sz,
            "is_active": bool(is_act),
            "match_type": "primary",
        }

    remaining = [c for c in clean_list if c not in conflicts]
    if remaining:
        q_alias = db.query(
            ProductBarcode.barcode,
            Product.id,
            Product.name,
            Product.selling_price,
            Product.size,
            Product.is_active,
        ).join(Product, Product.id == ProductBarcode.product_id).filter(
            ProductBarcode.barcode.in_(remaining)
        )
        if exclude_product_id is not None:
            q_alias = q_alias.filter(Product.id != exclude_product_id)
        for bc, pid, pname, sp, sz, is_act in q_alias.all():
            conflicts[bc] = {
                "product_id": pid,
                "name": pname,
                "selling_price": float(sp or 0.0),
                "size": sz,
                "is_active": bool(is_act),
                "match_type": "alias",
            }

    return conflicts


def get_extra_barcodes_map(db: Session, product_ids: Iterable[int]) -> Dict[int, List[str]]:
    """Batch-loads alias barcodes for column-projected product queries (zero N+1)."""
    ids = list(set(pid for pid in product_ids if pid is not None))
    if not ids:
        return {}
    rows = db.query(ProductBarcode.product_id, ProductBarcode.barcode).filter(
        ProductBarcode.product_id.in_(ids)
    ).order_by(ProductBarcode.id.asc()).all()
    out: Dict[int, List[str]] = {}
    for pid, bc in rows:
        out.setdefault(pid, []).append(bc)
    return out


def sync_product_extra_barcodes(
    db: Session,
    product: Product,
    raw_extra_barcodes: Optional[List[str]],
    strict: bool = True,
    append_only: bool = False,
) -> List[str]:
    """
    Replaces (or appends when append_only=True) a product's alias barcodes safely.
    - Deduplicates and strips whitespace.
    - Skips the product's own primary barcode.
    - Enforces global uniqueness across primary + alias barcodes.
    """
    if raw_extra_barcodes is None:
        return [b.barcode for b in (product.barcode_aliases or [])]

    desired: List[str] = []
    seen = set()
    primary = _clean_code(product.barcode)
    for b in raw_extra_barcodes:
        c = _clean_code(b)
        if not c or c == primary or c in seen:
            continue
        seen.add(c)
        desired.append(c)

    conflicts = check_barcodes_batch_conflicts(db, desired, exclude_product_id=product.id)
    if conflicts:
        if strict:
            first_bc, info = next(iter(conflicts.items()))
            raise HTTPException(
                status_code=400,
                detail=f"Barcode '{first_bc}' is already assigned to '{info['name']}'"
            )
        desired = [c for c in desired if c not in conflicts]

    existing_rows = db.query(ProductBarcode).filter(ProductBarcode.product_id == product.id).all()
    existing_map = {r.barcode: r for r in existing_rows}

    if not append_only:
        desired_set = set(desired)
        for r in existing_rows:
            if r.barcode not in desired_set:
                db.delete(r)

    for c in desired:
        if c not in existing_map:
            db.add(ProductBarcode(product_id=product.id, barcode=c))

    db.flush()
    return desired
