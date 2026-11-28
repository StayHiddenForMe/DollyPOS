from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
from datetime import date, datetime

class FixedAssetCreateRequest(BaseModel):
    asset_name: str = Field(..., min_length=2, max_length=150)
    asset_category: str = Field(default="FURNITURE")  # FURNITURE, COMPUTERS, PRINTERS, ELECTRICAL, OTHER
    purchase_date: Optional[date] = None
    purchase_cost: float = Field(..., gt=0)
    depreciation_rate_pct: float = Field(default=10.0, ge=0, le=100)
    notes: Optional[str] = None

class CapitalTransactionCreateRequest(BaseModel):
    transaction_type: str = Field(..., description="CAPITAL_INTRODUCED, OWNER_DRAWING, LOAN_TAKEN, LOAN_REPAID")
    amount: float = Field(..., gt=0)
    transaction_date: Optional[date] = None
    payment_mode: str = Field(default="CASH")  # CASH, BANK_UPI
    description: Optional[str] = None

class YearEndClosingRequest(BaseModel):
    fy_id: int
