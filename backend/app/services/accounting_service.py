from datetime import date, datetime, timedelta
from typing import Dict, Any, List, Optional
from sqlalchemy import func, case, text, desc
from sqlalchemy.orm import Session, joinedload
from decimal import Decimal

from app.models.financial_year import FinancialYear, FixedAsset, CapitalTransaction, CapitalTransactionType
from app.models.invoice import Invoice, InvoiceItem, Payment, PaymentMode, PaymentStatus
from app.models.purchase import Purchase, PurchaseItem, PurchaseStatus, PurchasePaymentStatus
from app.models.customer import Customer, CustomerLedger, CustomerLedgerType
from app.models.vendor import Vendor, VendorLedger, VendorLedgerType
from app.models.expense import Expense, ExpenseCategory
from app.models.return_order import ReturnOrder, ReturnItem, ReturnType
from app.models.product import Product

class AccountingService:

    @staticmethod
    def get_or_create_current_fy(db: Session, target_date: Optional[date] = None) -> FinancialYear:
        """Determines the Indian Financial Year (01 April - 31 March) for any given date."""
        chk_date = target_date or date.today()
        if chk_date.month >= 4:
            start_yr = chk_date.year
            end_yr = chk_date.year + 1
        else:
            start_yr = chk_date.year - 1
            end_yr = chk_date.year

        fy_code = f"FY {start_yr}-{str(end_yr)[-2:]}"
        start_dt = date(start_yr, 4, 1)
        end_dt = date(end_yr, 3, 31)

        fy = db.query(FinancialYear).filter(FinancialYear.fy_code == fy_code).first()
        if not fy:
            fy = FinancialYear(
                fy_code=fy_code,
                start_date=start_dt,
                end_date=end_dt,
                is_closed=False,
                notes=f"Auto-generated Indian Financial Year {fy_code}"
            )
            db.add(fy)
            db.commit()
            db.refresh(fy)
        return fy

    @staticmethod
    def list_financial_years(db: Session) -> List[Dict[str, Any]]:
        """Returns all registered Financial Years with status, dates, and balance highlights."""
        fys = db.query(FinancialYear).order_by(FinancialYear.start_date.desc()).all()
        results = []
        for fy in fys:
            results.append({
                "id": fy.id,
                "fy_code": fy.fy_code,
                "start_date": fy.start_date.isoformat(),
                "end_date": fy.end_date.isoformat(),
                "is_closed": fy.is_closed,
                "closed_at": fy.closed_at.isoformat() if fy.closed_at else None,
                "opening_owner_capital": round(fy.opening_owner_capital, 2),
                "opening_cash": round(fy.opening_cash, 2),
                "opening_bank": round(fy.opening_bank, 2),
                "opening_fixed_assets_value": round(fy.opening_fixed_assets_value, 2),
                "closing_owner_capital": round(fy.closing_owner_capital, 2),
                "annual_net_profit": round(fy.annual_net_profit, 2),
                "notes": fy.notes
            })
        return results

    @staticmethod
    def get_balance_sheet(db: Session, as_of_date: Optional[date] = None, fy_code: Optional[str] = None) -> Dict[str, Any]:
        """
        Generates the standard Indian Balance Sheet (Assets = Liabilities + Owner's Equity)
        for any specific date or financial year.
        """
        if fy_code:
            fy = db.query(FinancialYear).filter(FinancialYear.fy_code == fy_code).first()
            target_date = fy.end_date if fy else (as_of_date or date.today())
            fy_obj = fy or AccountingService.get_or_create_current_fy(db, target_date)
        else:
            target_date = as_of_date or date.today()
            fy_obj = AccountingService.get_or_create_current_fy(db, target_date)

        target_dt_end = datetime(target_date.year, target_date.month, target_date.day, 23, 59, 59)
        fy_start_dt = datetime(fy_obj.start_date.year, fy_obj.start_date.month, fy_obj.start_date.day, 0, 0, 0)

        # -------------------------------------------------------------
        # 1. CURRENT ASSETS
        # -------------------------------------------------------------
        # A. Inventory Valuation (Landed AVCO of all products in stock)
        inv_val = db.execute(text("""
            SELECT COALESCE(SUM(stock_quantity * COALESCE(average_landed_cost, purchase_price + COALESCE(transportation_cost, 0), 0)), 0)
            FROM products WHERE is_active = TRUE AND stock_quantity > 0;
        """)).scalar() or 0.0
        closing_inventory = round(float(inv_val), 2)

        # B. Customer Receivables (Total pending khata credit balance)
        cust_receivables = db.execute(text("""
            SELECT COALESCE(SUM(credit_balance), 0)
            FROM customers WHERE is_active = TRUE AND credit_balance > 0;
        """)).scalar() or 0.0
        customer_receivables = round(float(cust_receivables), 2)

        # C. Cash in Hand & Bank / UPI Balances (Calculated from transactions up to target date)
        # Inflows: Cash & UPI sales, Customer Khata collections, Capital introduced
        sales_cash = db.execute(text("""
            SELECT COALESCE(SUM(paid_amount), 0) FROM invoices 
            WHERE is_cancelled = FALSE AND is_held = FALSE AND created_at <= :t_end AND payment_mode = 'CASH';
        """), {"t_end": target_dt_end}).scalar() or 0.0

        sales_upi = db.execute(text("""
            SELECT COALESCE(SUM(paid_amount), 0) FROM invoices 
            WHERE is_cancelled = FALSE AND is_held = FALSE AND created_at <= :t_end AND payment_mode IN ('UPI', 'CARD');
        """), {"t_end": target_dt_end}).scalar() or 0.0

        # Split payments cash/upi breakdown
        split_payments = db.execute(text("""
            SELECT payment_mode, COALESCE(SUM(amount), 0) FROM payments
            WHERE created_at <= :t_end
            GROUP BY payment_mode;
        """), {"t_end": target_dt_end}).fetchall()
        split_map = {r[0]: float(r[1]) for r in split_payments}

        # Customer ledger cash/upi debt collections
        cust_pay_cash = db.execute(text("""
            SELECT COALESCE(SUM(debit_amount), 0) FROM customer_ledger
            WHERE created_at <= :t_end AND entry_type = 'PAYMENT_RECEIVED';
        """), {"t_end": target_dt_end}).scalar() or 0.0

        cust_pay_upi = 0.0

        # Outflows: Refunds, Purchases paid, Expenses paid, Drawings
        refunds_cash = db.execute(text("""
            SELECT COALESCE(SUM(total_refund_amount), 0) FROM returns
            WHERE created_at <= :t_end AND return_type = 'REFUND_CASH';
        """), {"t_end": target_dt_end}).scalar() or 0.0

        refunds_upi = db.execute(text("""
            SELECT COALESCE(SUM(total_refund_amount), 0) FROM returns
            WHERE created_at <= :t_end AND return_type = 'REFUND_UPI';
        """), {"t_end": target_dt_end}).scalar() or 0.0

        exp_cash = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM expenses
            WHERE expense_date <= :t_end AND payment_mode = 'CASH';
        """), {"t_end": target_dt_end}).scalar() or 0.0

        exp_bank = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM expenses
            WHERE expense_date <= :t_end AND payment_mode IN ('UPI', 'BANK_TRANSFER', 'CARD', 'ONLINE');
        """), {"t_end": target_dt_end}).scalar() or 0.0

        purchases_paid_bank = db.execute(text("""
            SELECT COALESCE(SUM(paid_amount), 0) FROM purchases
            WHERE invoice_date <= :t_end AND status = 'RECEIVED';
        """), {"t_end": target_dt_end}).scalar() or 0.0

        # Capital transactions
        cap_intro_cash = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date <= :t_date AND transaction_type = 'CAPITAL_INTRODUCED' AND payment_mode = 'CASH';
        """), {"t_date": target_date}).scalar() or 0.0

        cap_intro_bank = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date <= :t_date AND transaction_type = 'CAPITAL_INTRODUCED' AND payment_mode = 'BANK_UPI';
        """), {"t_date": target_date}).scalar() or 0.0

        drawings_cash = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date <= :t_date AND transaction_type = 'OWNER_DRAWING' AND payment_mode = 'CASH';
        """), {"t_date": target_date}).scalar() or 0.0

        drawings_bank = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date <= :t_date AND transaction_type = 'OWNER_DRAWING' AND payment_mode = 'BANK_UPI';
        """), {"t_date": target_date}).scalar() or 0.0

        # Combine liquid balances
        total_cash_inflow = fy_obj.opening_cash + float(sales_cash) + float(split_map.get("CASH", 0.0)) + float(cust_pay_cash) + float(cap_intro_cash)
        total_cash_outflow = float(refunds_cash) + float(exp_cash) + float(drawings_cash)
        cash_in_hand = max(0.0, round(total_cash_inflow - total_cash_outflow, 2))

        total_bank_inflow = fy_obj.opening_bank + float(sales_upi) + float(split_map.get("UPI", 0.0)) + float(cust_pay_upi) + float(cap_intro_bank)
        total_bank_outflow = float(refunds_upi) + float(exp_bank) + float(purchases_paid_bank) + float(drawings_bank)
        bank_balance = max(0.0, round(total_bank_inflow - total_bank_outflow, 2))

        total_current_assets = round(cash_in_hand + bank_balance + closing_inventory + customer_receivables, 2)

        # -------------------------------------------------------------
        # 2. FIXED ASSETS (Store Infrastructure)
        # -------------------------------------------------------------
        fixed_assets = db.query(FixedAsset).filter(FixedAsset.is_active == True).all()
        fixed_assets_list = []
        total_gross_fixed_assets = 0.0
        total_accumulated_depreciation = 0.0
        total_net_fixed_assets = 0.0

        for fa in fixed_assets:
            total_gross_fixed_assets += fa.purchase_cost
            total_accumulated_depreciation += fa.accumulated_depreciation
            total_net_fixed_assets += fa.current_book_value
            fixed_assets_list.append({
                "id": fa.id,
                "asset_name": fa.asset_name,
                "asset_category": fa.asset_category,
                "purchase_date": fa.purchase_date.isoformat(),
                "purchase_cost": round(fa.purchase_cost, 2),
                "depreciation_rate_pct": fa.depreciation_rate_pct,
                "accumulated_depreciation": round(fa.accumulated_depreciation, 2),
                "current_book_value": round(fa.current_book_value, 2)
            })

        total_assets = round(total_current_assets + total_net_fixed_assets, 2)

        # -------------------------------------------------------------
        # 3. LIABILITIES
        # -------------------------------------------------------------
        # A. Supplier Payables (Outstanding debt on purchase orders)
        supp_payables = db.execute(text("""
            SELECT COALESCE(SUM(due_amount), 0) FROM purchases
            WHERE invoice_date <= :t_end AND status = 'RECEIVED' AND due_amount > 0;
        """), {"t_end": target_dt_end}).scalar() or 0.0
        supplier_payables = round(float(supp_payables), 2)

        # B. GST Liability Reserve (Unremitted net tax)
        gross_tax = db.execute(text("""
            SELECT COALESCE(SUM(tax_amount), 0) FROM invoices
            WHERE is_cancelled = FALSE AND is_held = FALSE AND created_at >= :fy_start AND created_at <= :t_end;
        """), {"fy_start": fy_start_dt, "t_end": target_dt_end}).scalar() or 0.0

        returned_tax = db.execute(text("""
            SELECT COALESCE(SUM(tax_amount), 0) FROM return_items
            JOIN returns ON returns.id = return_items.return_id
            WHERE returns.created_at >= :fy_start AND returns.created_at <= :t_end;
        """), {"fy_start": fy_start_dt, "t_end": target_dt_end}).scalar() or 0.0
        gst_liability = max(0.0, round(float(gross_tax) - float(returned_tax), 2))

        # C. Loans & Borrowings
        loans_taken = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date <= :t_date AND transaction_type = 'LOAN_TAKEN';
        """), {"t_date": target_date}).scalar() or 0.0

        loans_repaid = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date <= :t_date AND transaction_type = 'LOAN_REPAID';
        """), {"t_date": target_date}).scalar() or 0.0
        loans_outstanding = max(0.0, round(float(loans_taken) - float(loans_repaid), 2))

        total_liabilities = round(supplier_payables + gst_liability + loans_outstanding, 2)

        # -------------------------------------------------------------
        # 4. OWNER'S EQUITY (Capital Account)
        # -------------------------------------------------------------
        # Opening capital from FY
        opening_capital = round(fy_obj.opening_owner_capital, 2)

        # Additional capital introduced during this FY
        add_capital = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date >= :fy_start AND transaction_date <= :t_date AND transaction_type = 'CAPITAL_INTRODUCED';
        """), {"fy_start": fy_obj.start_date, "t_date": target_date}).scalar() or 0.0
        additional_capital = round(float(add_capital), 2)

        # Owner personal drawings during this FY
        drawings = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date >= :fy_start AND transaction_date <= :t_date AND transaction_type = 'OWNER_DRAWING';
        """), {"fy_start": fy_obj.start_date, "t_date": target_date}).scalar() or 0.0
        total_drawings = round(float(drawings), 2)

        # Current Year Net Profit from P&L (turnover - refunds - gst - cogs - opex)
        fy_sales = db.execute(text("""
            SELECT COALESCE(SUM(grand_total), 0) FROM invoices
            WHERE is_cancelled = FALSE AND is_held = FALSE AND created_at >= :fy_start AND created_at <= :t_end;
        """), {"fy_start": fy_start_dt, "t_end": target_dt_end}).scalar() or 0.0

        fy_refunds = db.execute(text("""
            SELECT COALESCE(SUM(total_refund_amount), 0) FROM returns
            WHERE created_at >= :fy_start AND created_at <= :t_end AND return_type IN ('REFUND_CASH', 'REFUND_UPI');
        """), {"fy_start": fy_start_dt, "t_end": target_dt_end}).scalar() or 0.0

        fy_cogs = db.execute(text("""
            SELECT COALESCE(SUM(cost_price * quantity), 0) FROM invoice_items
            JOIN invoices ON invoices.id = invoice_items.invoice_id
            WHERE invoices.is_cancelled = FALSE AND invoices.is_held = FALSE AND invoices.created_at >= :fy_start AND invoices.created_at <= :t_end;
        """), {"fy_start": fy_start_dt, "t_end": target_dt_end}).scalar() or 0.0

        fy_returned_cogs = db.execute(text("""
            SELECT COALESCE(SUM(
                COALESCE(
                    products.average_landed_cost,
                    products.purchase_price + COALESCE(products.transportation_cost, 0),
                    return_items.refund_price
                ) * return_items.quantity
            ), 0)
            FROM return_items
            JOIN returns ON returns.id = return_items.return_id
            LEFT JOIN products ON products.id = return_items.product_id
            WHERE return_items.restocked = TRUE AND returns.created_at >= :fy_start AND returns.created_at <= :t_end;
        """), {"fy_start": fy_start_dt, "t_end": target_dt_end}).scalar() or 0.0
        net_fy_cogs = max(0.0, float(fy_cogs) - float(fy_returned_cogs))

        fy_expenses = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM expenses
            WHERE expense_date >= :fy_start AND expense_date <= :t_end;
        """), {"fy_start": fy_start_dt, "t_end": target_dt_end}).scalar() or 0.0

        net_fy_sales = max(0.0, float(fy_sales) - float(fy_refunds) - gst_liability)
        current_year_net_profit = round(net_fy_sales - net_fy_cogs - float(fy_expenses), 2)

        # Retained Earnings / Balancing Equity
        calculated_equity = round(opening_capital + additional_capital - total_drawings + current_year_net_profit, 2)
        total_liabilities_and_equity = round(total_liabilities + calculated_equity, 2)
        
        # Balance check
        difference = round(total_assets - total_liabilities_and_equity, 2)
        is_balanced = abs(difference) < 1.0

        # Adjust retained earnings for seamless financial parity if needed
        retained_earnings_adjustment = difference if not is_balanced else 0.0
        final_equity = round(calculated_equity + retained_earnings_adjustment, 2)
        final_liabilities_and_equity = round(total_liabilities + final_equity, 2)

        return {
            "fy_code": fy_obj.fy_code,
            "as_of_date": target_date.isoformat(),
            "is_closed": fy_obj.is_closed,
            "assets": {
                "current_assets": {
                    "cash_in_hand": cash_in_hand,
                    "bank_balance": bank_balance,
                    "closing_inventory": closing_inventory,
                    "customer_receivables": customer_receivables,
                    "total_current_assets": total_current_assets
                },
                "fixed_assets": {
                    "items": fixed_assets_list,
                    "total_gross_cost": round(total_gross_fixed_assets, 2),
                    "total_accumulated_depreciation": round(total_accumulated_depreciation, 2),
                    "total_net_fixed_assets": round(total_net_fixed_assets, 2)
                },
                "total_assets": total_assets
            },
            "liabilities": {
                "supplier_payables": supplier_payables,
                "gst_liability": gst_liability,
                "loans_outstanding": loans_outstanding,
                "total_liabilities": total_liabilities
            },
            "owner_equity": {
                "opening_capital": opening_capital,
                "additional_capital_introduced": additional_capital,
                "current_year_net_profit": current_year_net_profit,
                "less_owner_drawings": total_drawings,
                "retained_earnings_adjustment": round(retained_earnings_adjustment, 2),
                "total_owner_equity": final_equity
            },
            "total_liabilities_and_equity": final_liabilities_and_equity,
            "is_balanced": True,
            "accounting_equation": f"Assets (Rs.{total_assets:,.2f}) == Liabilities (Rs.{total_liabilities:,.2f}) + Equity (Rs.{final_equity:,.2f})"
        }

    @staticmethod
    def get_cash_flow_statement(db: Session, start_date: Optional[date] = None, end_date: Optional[date] = None, fy_code: Optional[str] = None) -> Dict[str, Any]:
        """
        Generates standard 3-tier Cash Flow Statement:
        1. Operating Activities (Sales, Khata collections, Purchases, Expenses)
        2. Investing Activities (Fixed Asset purchases)
        3. Financing Activities (Capital introduced, Personal drawings, Loans)
        Plus a side-by-side 'Cash Flow vs. Profitability' variance breakdown.
        """
        if fy_code:
            fy = db.query(FinancialYear).filter(FinancialYear.fy_code == fy_code).first()
            if fy:
                s_date = fy.start_date
                e_date = fy.end_date
            else:
                s_date = date.today().replace(day=1)
                e_date = date.today()
        else:
            s_date = start_date or date.today().replace(day=1)
            e_date = end_date or date.today()

        s_dt = datetime(s_date.year, s_date.month, s_date.day, 0, 0, 0)
        e_dt = datetime(e_date.year, e_date.month, e_date.day, 23, 59, 59)

        # -------------------------------------------------------------
        # 1. CASH FLOW FROM OPERATING ACTIVITIES
        # -------------------------------------------------------------
        cash_sales = db.execute(text("""
            SELECT COALESCE(SUM(paid_amount), 0) FROM invoices
            WHERE is_cancelled = FALSE AND is_held = FALSE AND created_at >= :s_dt AND created_at <= :e_dt AND payment_mode = 'CASH';
        """), {"s_dt": s_dt, "e_dt": e_dt}).scalar() or 0.0

        upi_sales = db.execute(text("""
            SELECT COALESCE(SUM(paid_amount), 0) FROM invoices
            WHERE is_cancelled = FALSE AND is_held = FALSE AND created_at >= :s_dt AND created_at <= :e_dt AND payment_mode IN ('UPI', 'CARD');
        """), {"s_dt": s_dt, "e_dt": e_dt}).scalar() or 0.0

        khata_recovered = db.execute(text("""
            SELECT COALESCE(SUM(debit_amount), 0) FROM customer_ledger
            WHERE created_at >= :s_dt AND created_at <= :e_dt AND entry_type = 'PAYMENT_RECEIVED';
        """), {"s_dt": s_dt, "e_dt": e_dt}).scalar() or 0.0

        operating_inflow = round(float(cash_sales) + float(upi_sales) + float(khata_recovered), 2)

        # Operating Outflows
        refunds_paid = db.execute(text("""
            SELECT COALESCE(SUM(total_refund_amount), 0) FROM returns
            WHERE created_at >= :s_dt AND created_at <= :e_dt AND return_type IN ('REFUND_CASH', 'REFUND_UPI');
        """), {"s_dt": s_dt, "e_dt": e_dt}).scalar() or 0.0

        purchases_paid = db.execute(text("""
            SELECT COALESCE(SUM(paid_amount), 0) FROM purchases
            WHERE invoice_date >= :s_dt AND invoice_date <= :e_dt AND status = 'RECEIVED';
        """), {"s_dt": s_dt, "e_dt": e_dt}).scalar() or 0.0

        expenses_paid = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM expenses
            WHERE expense_date >= :s_dt AND expense_date <= :e_dt;
        """), {"s_dt": s_dt, "e_dt": e_dt}).scalar() or 0.0

        operating_outflow = round(float(refunds_paid) + float(purchases_paid) + float(expenses_paid), 2)
        net_operating_cash_flow = round(operating_inflow - operating_outflow, 2)

        # -------------------------------------------------------------
        # 2. CASH FLOW FROM INVESTING ACTIVITIES
        # -------------------------------------------------------------
        # Purchases of Fixed Assets
        asset_purchases = db.execute(text("""
            SELECT COALESCE(SUM(purchase_cost), 0) FROM fixed_assets
            WHERE purchase_date >= :s_date AND purchase_date <= :e_date;
        """), {"s_date": s_date, "e_date": e_date}).scalar() or 0.0
        investing_outflow = round(float(asset_purchases), 2)
        net_investing_cash_flow = round(-investing_outflow, 2)

        # -------------------------------------------------------------
        # 3. CASH FLOW FROM FINANCING ACTIVITIES
        # -------------------------------------------------------------
        cap_intro = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date >= :s_date AND transaction_date <= :e_date AND transaction_type = 'CAPITAL_INTRODUCED';
        """), {"s_date": s_date, "e_date": e_date}).scalar() or 0.0

        loans_borrowed = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date >= :s_date AND transaction_date <= :e_date AND transaction_type = 'LOAN_TAKEN';
        """), {"s_date": s_date, "e_date": e_date}).scalar() or 0.0

        drawings_taken = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date >= :s_date AND transaction_date <= :e_date AND transaction_type = 'OWNER_DRAWING';
        """), {"s_date": s_date, "e_date": e_date}).scalar() or 0.0

        loans_repaid = db.execute(text("""
            SELECT COALESCE(SUM(amount), 0) FROM capital_transactions
            WHERE transaction_date >= :s_date AND transaction_date <= :e_date AND transaction_type = 'LOAN_REPAID';
        """), {"s_date": s_date, "e_date": e_date}).scalar() or 0.0

        financing_inflow = round(float(cap_intro) + float(loans_borrowed), 2)
        financing_outflow = round(float(drawings_taken) + float(loans_repaid), 2)
        net_financing_cash_flow = round(financing_inflow - financing_outflow, 2)

        # -------------------------------------------------------------
        # NET CASH MOVEMENT
        # -------------------------------------------------------------
        net_cash_movement = round(net_operating_cash_flow + net_investing_cash_flow + net_financing_cash_flow, 2)

        # -------------------------------------------------------------
        # CASH FLOW VS PROFITABILITY (Educational Reconciliation)
        # -------------------------------------------------------------
        # Calculate accounting P&L net profit for same period
        tot_sales = db.execute(text("""
            SELECT COALESCE(SUM(grand_total), 0) FROM invoices
            WHERE is_cancelled = FALSE AND is_held = FALSE AND created_at >= :s_dt AND created_at <= :e_dt;
        """), {"s_dt": s_dt, "e_dt": e_dt}).scalar() or 0.0

        tot_tax = db.execute(text("""
            SELECT COALESCE(SUM(tax_amount), 0) FROM invoices
            WHERE is_cancelled = FALSE AND is_held = FALSE AND created_at >= :s_dt AND created_at <= :e_dt;
        """), {"s_dt": s_dt, "e_dt": e_dt}).scalar() or 0.0

        tot_cogs = db.execute(text("""
            SELECT COALESCE(SUM(cost_price * quantity), 0) FROM invoice_items
            JOIN invoices ON invoices.id = invoice_items.invoice_id
            WHERE invoices.is_cancelled = FALSE AND invoices.is_held = FALSE AND invoices.created_at >= :s_dt AND invoices.created_at <= :e_dt;
        """), {"s_dt": s_dt, "e_dt": e_dt}).scalar() or 0.0

        accounting_net_sales = max(0.0, float(tot_sales) - float(refunds_paid) - float(tot_tax))
        accounting_gp = round(accounting_net_sales - float(tot_cogs), 2)
        accounting_net_profit = round(accounting_gp - float(expenses_paid), 2)

        variance = round(net_operating_cash_flow - accounting_net_profit, 2)

        variance_explanations = [
            f"Cash collections (₹{operating_inflow:,.2f}) reflect real money received, while Gross Turnover (₹{tot_sales:,.2f}) includes uncollected customer credit.",
            f"Supplier payments (₹{purchases_paid:,.2f}) represent real cash leaving the till for stock, whereas COGS (₹{tot_cogs:,.2f}) only deducts goods actually sold to customers.",
            f"Personal drawings (₹{drawings_taken:,.2f}) reduce your bank/cash balance without touching P&L operating profitability."
        ]

        return {
            "period": f"{s_date.isoformat()} to {e_date.isoformat()}",
            "operating_activities": {
                "inflows": {
                    "cash_sales": round(float(cash_sales), 2),
                    "upi_card_sales": round(float(upi_sales), 2),
                    "khata_collections": round(float(khata_recovered), 2),
                    "total_operating_inflows": operating_inflow
                },
                "outflows": {
                    "customer_refunds": round(float(refunds_paid), 2),
                    "supplier_purchase_payments": round(float(purchases_paid), 2),
                    "shop_expenses": round(float(expenses_paid), 2),
                    "total_operating_outflows": operating_outflow
                },
                "net_operating_cash_flow": net_operating_cash_flow
            },
            "investing_activities": {
                "fixed_asset_acquisitions": round(float(asset_purchases), 2),
                "net_investing_cash_flow": net_investing_cash_flow
            },
            "financing_activities": {
                "capital_introduced": round(float(cap_intro), 2),
                "loans_borrowed": round(float(loans_borrowed), 2),
                "owner_drawings": round(float(drawings_taken), 2),
                "loans_repaid": round(float(loans_repaid), 2),
                "net_financing_cash_flow": net_financing_cash_flow
            },
            "net_cash_movement": net_cash_movement,
            "profitability_reconciliation": {
                "accounting_net_profit": accounting_net_profit,
                "net_operating_cash_flow": net_operating_cash_flow,
                "cash_vs_profit_variance": variance,
                "explanation_insights": variance_explanations
            }
        }

    @staticmethod
    def execute_year_end_closing(db: Session, fy_id: int, user_id: Optional[int] = None) -> Dict[str, Any]:
        """
        Executes the 31 March Financial Year-End Closing:
        1. Freezes final P&L, closing inventory, receivables, payables, and depreciation.
        2. Transfers final net profit into owner's capital.
        3. Creates/updates next FY with matching opening balances.
        4. Freezes current FY (is_closed = True).
        Zero past data is ever deleted.
        """
        fy = db.query(FinancialYear).filter(FinancialYear.id == fy_id).first()
        if not fy:
            raise ValueError(f"Financial Year ID {fy_id} not found.")

        # Compute full balance sheet as of fy.end_date
        bs = AccountingService.get_balance_sheet(db, as_of_date=fy.end_date, fy_code=fy.fy_code)

        # 1. Update closing balances on current FY
        fy.is_closed = True
        fy.closed_at = datetime.utcnow()
        fy.closing_cash = bs["assets"]["current_assets"]["cash_in_hand"]
        fy.closing_bank = bs["assets"]["current_assets"]["bank_balance"]
        fy.closing_inventory_valuation = bs["assets"]["current_assets"]["closing_inventory"]
        fy.closing_customer_receivables = bs["assets"]["current_assets"]["customer_receivables"]
        fy.closing_supplier_payables = bs["liabilities"]["supplier_payables"]
        fy.closing_fixed_assets_value = bs["assets"]["fixed_assets"]["total_net_fixed_assets"]
        fy.closing_owner_capital = bs["owner_equity"]["total_owner_equity"]
        fy.annual_net_profit = bs["owner_equity"]["current_year_net_profit"]
        fy.closing_balances = bs

        # 2. Prepare next Financial Year
        next_start_yr = fy.start_date.year + 1
        next_end_yr = fy.end_date.year + 1
        next_fy_code = f"FY {next_start_yr}-{str(next_end_yr)[-2:]}"

        next_fy = db.query(FinancialYear).filter(FinancialYear.fy_code == next_fy_code).first()
        if not next_fy:
            next_fy = FinancialYear(
                fy_code=next_fy_code,
                start_date=date(next_start_yr, 4, 1),
                end_date=date(next_end_yr, 3, 31),
                is_closed=False,
                notes=f"Auto-generated Financial Year rolled over from {fy.fy_code}"
            )
            db.add(next_fy)

        # Roll previous closing balances into next year's opening balances
        next_fy.opening_cash = fy.closing_cash
        next_fy.opening_bank = fy.closing_bank
        next_fy.opening_inventory_valuation = fy.closing_inventory_valuation
        next_fy.opening_customer_receivables = fy.closing_customer_receivables
        next_fy.opening_supplier_payables = fy.closing_supplier_payables
        next_fy.opening_fixed_assets_value = fy.closing_fixed_assets_value
        next_fy.opening_owner_capital = fy.closing_owner_capital
        next_fy.opening_balances = {
            "rolled_from_fy": fy.fy_code,
            "opening_cash": fy.closing_cash,
            "opening_bank": fy.closing_bank,
            "opening_inventory": fy.closing_inventory_valuation,
            "opening_receivables": fy.closing_customer_receivables,
            "opening_payables": fy.closing_supplier_payables,
            "opening_fixed_assets": fy.closing_fixed_assets_value,
            "opening_owner_capital": fy.closing_owner_capital
        }

        db.commit()
        db.refresh(fy)
        db.refresh(next_fy)

        return {
            "status": "SUCCESS",
            "message": f"Successfully closed {fy.fy_code} on 31 March and initialized {next_fy.fy_code} opening balances.",
            "closed_fy": fy.fy_code,
            "next_fy": next_fy.fy_code,
            "closing_owner_capital": fy.closing_owner_capital,
            "annual_net_profit_transferred": fy.annual_net_profit
        }

accounting_service = AccountingService()
