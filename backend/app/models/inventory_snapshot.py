from datetime import datetime
from sqlalchemy import Column, Integer, Date, Numeric, DateTime, ForeignKey, Index, UniqueConstraint
from sqlalchemy.orm import relationship
from app.core.database import Base

class InventorySnapshot(Base):
    __tablename__ = "inventory_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    snapshot_date = Column(Date, nullable=False, index=True)  # YYYY-MM-DD
    
    product_id = Column(Integer, ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    category_id = Column(Integer, ForeignKey("categories.id", ondelete="SET NULL"), nullable=True, index=True)
    subcategory_id = Column(Integer, ForeignKey("subcategories.id", ondelete="SET NULL"), nullable=True, index=True)
    
    # Stock & Cost at close of day
    closing_stock = Column(Integer, default=0, nullable=False)
    landed_cost = Column(Numeric(14, 4), default=0.0000, nullable=False)        # Moving AVCO at day close
    inventory_value = Column(Numeric(12, 2), default=0.00, nullable=False)       # closing_stock * landed_cost
    
    # Retail Value at close of day
    selling_price = Column(Numeric(12, 2), default=0.00, nullable=False)
    potential_value = Column(Numeric(12, 2), default=0.00, nullable=False)       # closing_stock * selling_price
    
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    # Relationships
    product = relationship("Product", back_populates="snapshots")
    category = relationship("Category")
    subcategory = relationship("Subcategory")

    __table_args__ = (
        UniqueConstraint("snapshot_date", "product_id", name="uq_snapshot_date_product"),
        Index("idx_snapshot_date_category", "snapshot_date", "category_id"),
    )
