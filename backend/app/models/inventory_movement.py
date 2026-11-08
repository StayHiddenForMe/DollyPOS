import enum
from datetime import datetime
from sqlalchemy import Column, Integer, String, Numeric, DateTime, ForeignKey, Text, Enum, Index
from sqlalchemy.orm import relationship
from app.core.database import Base

class MovementType(str, enum.Enum):
    PURCHASE_INWARD = "PURCHASE_INWARD"       # Goods received from vendor PO
    SALE_DEDUCTION = "SALE_DEDUCTION"         # Goods sold via customer invoice
    RETURN_RESTOCK = "RETURN_RESTOCK"         # Saleable return placed back in stock
    DAMAGE_WRITEOFF = "DAMAGE_WRITEOFF"       # Damaged / defective item quarantined
    MANUAL_CORRECTION = "MANUAL_CORRECTION"   # Cycle count audit or manual correction
    RETURN_TO_VENDOR = "RETURN_TO_VENDOR"     # Damaged/unsold goods returned to supplier

class InventoryMovement(Base):
    __tablename__ = "inventory_movements"

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    
    movement_type = Column(Enum(MovementType), nullable=False, index=True)
    reference_type = Column(String(30), nullable=True)     # 'INVOICE', 'PURCHASE', 'RETURN', 'MANUAL'
    reference_id = Column(Integer, nullable=True, index=True)
    reference_number = Column(String(100), nullable=True, index=True) # Bill number, PO number, etc.
    
    # Stock delta (+ for addition, - for deduction)
    quantity_change = Column(Integer, nullable=False)
    balance_after = Column(Integer, nullable=False)       # Running stock balance after movement
    
    # Landed Cost at time of movement (4 decimal precision to eliminate penny drift)
    unit_cost = Column(Numeric(14, 4), default=0.0000, nullable=False)
    total_cost = Column(Numeric(12, 2), default=0.00, nullable=False) # abs(quantity_change) * unit_cost
    
    reason = Column(String(255), nullable=True)
    notes = Column(Text, nullable=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)

    # Relationships
    product = relationship("Product", back_populates="inventory_movements")
    user = relationship("User")

    __table_args__ = (
        Index("idx_inv_movements_prod_date", "product_id", "created_at"),
        Index("idx_inv_movements_type_date", "movement_type", "created_at"),
    )
