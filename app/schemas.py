"""Request bodies. Responses are plain dicts built in services.py."""
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator

Str = Annotated[str, StringConstraints(strip_whitespace=True)]

OrderStatus = Literal["new", "confirmed", "baking", "ready", "delivered", "cancelled"]
DeliveryType = Literal["pickup", "delivery"]
SpecialKind = Literal["birthday", "anniversary", "other"]
MoveReason = Literal["purchase", "used", "waste", "adjustment", "count", "opening"]


class LoginIn(BaseModel):
    password: str = Field(min_length=1, max_length=200)


# ---------- customers ----------
class CustomerIn(BaseModel):
    name: Str = Field(min_length=1, max_length=120)
    phone: Str = Field(min_length=1, max_length=30)
    email: Str = Field("", max_length=200)
    address: Str = Field("", max_length=500)
    notes: Str = Field("", max_length=2000)


class CustomerPatch(BaseModel):
    name: Str | None = Field(None, min_length=1, max_length=120)
    phone: Str | None = Field(None, min_length=1, max_length=30)
    email: Str | None = Field(None, max_length=200)
    address: Str | None = Field(None, max_length=500)
    notes: Str | None = Field(None, max_length=2000)


class SpecialDayIn(BaseModel):
    kind: SpecialKind
    label: Str = Field("", max_length=80)
    month: int = Field(ge=1, le=12)
    day: int = Field(ge=1, le=31)
    year: int | None = Field(None, ge=1900, le=2100)


class SpecialDayPatch(BaseModel):
    kind: SpecialKind | None = None
    label: Str | None = Field(None, max_length=80)
    month: int | None = Field(None, ge=1, le=12)
    day: int | None = Field(None, ge=1, le=31)
    year: int | None = Field(None, ge=1900, le=2100)


# ---------- inventory ----------
class InventoryIn(BaseModel):
    name: Str = Field(min_length=1, max_length=120)
    category: Str = Field("Other", min_length=1, max_length=60)
    unit: Str = Field("kg", min_length=1, max_length=20)
    quantity: float = Field(0, ge=0, le=1e7)
    reorder_level: float = Field(0, ge=0, le=1e7)
    cost_per_unit: float = Field(0, ge=0, le=1e7)
    supplier: Str = Field("", max_length=120)
    notes: Str = Field("", max_length=1000)


class InventoryPatch(BaseModel):
    name: Str | None = Field(None, min_length=1, max_length=120)
    category: Str | None = Field(None, min_length=1, max_length=60)
    unit: Str | None = Field(None, min_length=1, max_length=20)
    reorder_level: float | None = Field(None, ge=0, le=1e7)
    cost_per_unit: float | None = Field(None, ge=0, le=1e7)
    supplier: Str | None = Field(None, max_length=120)
    notes: Str | None = Field(None, max_length=1000)


class MovementIn(BaseModel):
    """Either `change` (+ adds, - removes) or `set_to` (a counted total)."""

    change: float | None = Field(None, ge=-1e7, le=1e7)
    set_to: float | None = Field(None, ge=0, le=1e7)
    reason: MoveReason = "adjustment"
    note: Str = Field("", max_length=300)
    cost_per_unit: float | None = Field(None, ge=0, le=1e7)  # optional, updates the item's cost on a purchase

    @model_validator(mode="after")
    def _one_of(self):
        if (self.change is None) == (self.set_to is None):
            raise ValueError("Send either change or set_to")
        if self.change is not None and self.change == 0:
            raise ValueError("change must not be zero")
        return self


# ---------- orders ----------
class OrderItemIn(BaseModel):
    name: Str = Field(min_length=1, max_length=120)
    size: Str = Field("", max_length=20)
    qty: int = Field(1, ge=1, le=500)
    unit_price: float = Field(0, ge=0, le=1e6)


class OrderIn(BaseModel):
    customer_id: int | None = None
    customer_name: Str = Field(min_length=1, max_length=120)
    customer_phone: Str = Field(min_length=1, max_length=30)
    status: OrderStatus = "new"
    delivery_type: DeliveryType = "pickup"
    delivery_date: date
    delivery_time: Str = Field("", max_length=20)
    address: Str = Field("", max_length=500)
    notes: Str = Field("", max_length=2000)
    delivery_fee: float = Field(0, ge=0, le=1e5)
    discount: float = Field(0, ge=0, le=1e6)
    paid: bool = False
    items: list[OrderItemIn] = Field(min_length=1, max_length=100)


class OrderPatch(BaseModel):
    customer_id: int | None = None
    customer_name: Str | None = Field(None, min_length=1, max_length=120)
    customer_phone: Str | None = Field(None, min_length=1, max_length=30)
    status: OrderStatus | None = None
    delivery_type: DeliveryType | None = None
    delivery_date: date | None = None
    delivery_time: Str | None = Field(None, max_length=20)
    address: Str | None = Field(None, max_length=500)
    notes: Str | None = Field(None, max_length=2000)
    delivery_fee: float | None = Field(None, ge=0, le=1e5)
    discount: float | None = Field(None, ge=0, le=1e6)
    paid: bool | None = None
    items: list[OrderItemIn] | None = Field(None, min_length=1, max_length=100)


class StatusIn(BaseModel):
    status: OrderStatus
    paid: bool | None = None
