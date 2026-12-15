from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime
from app.core.database import Base


class MobilePrintQueueItem(Base):
    """Stores barcode sticker jobs queued from Dolly POS Mobile App for Desktop Barcode Studio."""
    __tablename__ = "mobile_print_queue"

    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, nullable=True, index=True)
    product_name = Column(String(200), nullable=False)
    barcode = Column(String(100), nullable=False, index=True)
    size = Column(String(50), nullable=True)
    color = Column(String(50), nullable=True)
    fabric = Column(String(100), nullable=True)
    mrp = Column(Float, default=0.0, nullable=False)
    selling_price = Column(Float, default=0.0, nullable=False)
    copies = Column(Integer, default=1, nullable=False)
    source = Column(String(20), default="MOBILE", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
