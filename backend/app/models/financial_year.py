import enum
from datetime import datetime, date
from sqlalchemy import Column, Integer, String, Float, Boolean, Date, DateTime, Text, JSON, ForeignKey
from sqlalchemy.orm import relationship
from app.core.database import Base

class FinancialYear(Base):
    __tablename__ = "financial_years"

    id = Column(Integer, primary_key=True, index=True)
    fy_code = Column(String(50), unique=True, index=True, nullable=False) # e.g. "FY 2025-26", "FY 2026-27"
    start_date = Column(Date, nullable=False)                            # e.g. 2025-04-01
    end_date = Column(Date, nullable=False)                              # e.g. 2026-03-31
    is_closed = Column(Boolean, default=False, nullable=False)
    closed_at = Column(DateTime, nullable=True)
    
    # Opening Balances snapshot (Prepared from previous year's closing or initial store setup)
    opening_cash = Column(Float, default=0.0, nullable=False)
    opening_bank = Column(Float, default=0.0, nullable=False)
    opening_inventory_valuation = Column(Float, default=0.0, nullable=False)
    opening_customer_receivables = Column(Float, default=0.0, nullable=False)
    opening_supplier_payables = Column(Float, default=0.0, nullable=False)
    opening_owner_capital = Column(Float, default=0.0, nullable=False)
    opening_fixed_assets_value = Column(Float, default=0.0, nullable=False)
    opening_balances = Column(JSON, default=dict, nullable=False)

    # Closing Balances snapshot (Calculated on 31 March Year-End Closing)
    closing_cash = Column(Float, default=0.0, nullable=False)
    closing_bank = Column(Float, default=0.0, nullable=False)
    closing_inventory_valuation = Column(Float, default=0.0, nullable=False)
    closing_customer_receivables = Column(Float, default=0.0, nullable=False)
    closing_supplier_payables = Column(Float, default=0.0, nullable=False)
    closing_owner_capital = Column(Float, default=0.0, nullable=False)
    closing_fixed_assets_value = Column(Float, default=0.0, nullable=False)
    annual_net_profit = Column(Float, default=0.0, nullable=False)
    closing_balances = Column(JSON, default=dict, nullable=False)

    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class FixedAsset(Base):
    __tablename__ = "fixed_assets"

    id = Column(Integer, primary_key=True, index=True)
    asset_name = Column(String(150), nullable=False)  # e.g. "Shop Display Racks & Furniture", "POS Computer & Scanner", "TVS Thermal Printer"
    asset_category = Column(String(50), default="FURNITURE", nullable=False) # FURNITURE, COMPUTERS, PRINTERS, ELECTRICAL, OTHER
    purchase_date = Column(Date, default=date.today, nullable=False)
    purchase_cost = Column(Float, default=0.0, nullable=False)
    depreciation_rate_pct = Column(Float, default=10.0, nullable=False) # Annual % (e.g. 10.0% for furniture, 20.0% for computers)
    accumulated_depreciation = Column(Float, default=0.0, nullable=False)
    current_book_value = Column(Float, default=0.0, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class CapitalTransactionType(str, enum.Enum):
    CAPITAL_INTRODUCED = "CAPITAL_INTRODUCED"  # Additional personal funds put into business
    OWNER_DRAWING = "OWNER_DRAWING"            # Money withdrawn by owner for personal use
    LOAN_TAKEN = "LOAN_TAKEN"                  # Loan borrowed into business
    LOAN_REPAID = "LOAN_REPAID"                # Loan principal repaid


class CapitalTransaction(Base):
    __tablename__ = "capital_transactions"

    id = Column(Integer, primary_key=True, index=True)
    transaction_type = Column(String(50), nullable=False) # CAPITAL_INTRODUCED, OWNER_DRAWING, LOAN_TAKEN, LOAN_REPAID
    amount = Column(Float, default=0.0, nullable=False)
    transaction_date = Column(Date, default=date.today, nullable=False)
    payment_mode = Column(String(50), default="CASH", nullable=False) # CASH, BANK_UPI
    description = Column(String(255), nullable=True)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
