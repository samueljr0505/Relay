from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Base class for all CRM database models."""


__all__ = ["Base"]
