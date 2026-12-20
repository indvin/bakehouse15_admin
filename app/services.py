"""Shared helpers: phone and date rules, serializers, order totals, CSV."""
import calendar
import csv
import io
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import get_settings
from .models import Customer, InventoryItem, Order, SpecialDay

OPEN_STATUSES = ("new", "confirmed", "baking", "ready")
ALL_STATUSES = OPEN_STATUSES + ("delivered", "cancelled")


# ---------- time ----------
def today() -> date:
    return datetime.now(ZoneInfo(get_settings().timezone)).date()


def iso(dt: datetime | None) -> str | None:
    return dt.isoformat(timespec="seconds") + "Z" if dt else None


# ---------- phone ----------
def normalize_phone(raw: str) -> str:
    """Store Indian numbers as 91XXXXXXXXXX (what wa.me needs); keep other lengths as digits."""
    digits = "".join(ch for ch in raw if ch.isdigit())
    if len(digits) == 10:
        digits = "91" + digits
    elif len(digits) == 11 and digits.startswith("0"):
        digits = "91" + digits[1:]
    if not 10 <= len(digits) <= 15:
        raise HTTPException(422, "Enter a valid phone number (10 digits for India).")
    return digits


# ---------- special days ----------
def valid_month_day(month: int, day: int) -> None:
    try:
        date(2000, month, day)  # 2000 is a leap year, so 29 Feb is allowed
    except ValueError:
        raise HTTPException(422, "That day does not exist in that month.")


def _occurrence(year: int, month: int, day: int) -> date:
    if month == 2 and day == 29 and not calendar.isleap(year):
        day = 28
    return date(year, month, day)


def next_occurrence(month: int, day: int, on: date) -> date:
    this_year = _occurrence(on.year, month, day)
    return this_year if this_year >= on else _occurrence(on.year + 1, month, day)


def ser_special_day(sd: SpecialDay, on: date) -> dict:
    nxt = next_occurrence(sd.month, sd.day, on)
    return {
        "id": sd.id,
        "customer_id": sd.customer_id,
        "kind": sd.kind,
        "label": sd.label,
        "month": sd.month,
        "day": sd.day,
        "year": sd.year,
        "next_date": nxt.isoformat(),
        "days_until": (nxt - on).days,
        "years": (nxt.year - sd.year) if sd.year else None,
    }


def upcoming_special_days(db: Session, within: int, on: date | None = None) -> list[dict]:
    on = on or today()
    rows = db.execute(select(SpecialDay, Customer).join(Customer, SpecialDay.customer_id == Customer.id)).all()
    out = []
    for sd, c in rows:
        d = ser_special_day(sd, on)
        if d["days_until"] <= within:
            d.update(customer_name=c.name, customer_phone=c.phone)
            out.append(d)
    out.sort(key=lambda d: (d["days_until"], d["customer_name"].lower()))
    return out


# ---------- customers ----------
def customer_stats(db: Session, ids: list[int] | None = None) -> dict[int, dict]:
    q = (
        select(Order.customer_id, func.count(Order.id), func.coalesce(func.sum(Order.total), 0), func.max(Order.delivery_date))
        .where(Order.customer_id.is_not(None), Order.status != "cancelled")
        .group_by(Order.customer_id)
    )
    if ids is not None:
        q = q.where(Order.customer_id.in_(ids))
    return {cid: {"orders": n, "spent": float(s), "last_order": last.isoformat() if last else None} for cid, n, s, last in db.execute(q)}


def ser_customer(c: Customer, on: date, stats: dict | None = None) -> dict:
    st = stats or {}
    days = sorted((ser_special_day(sd, on) for sd in c.special_days), key=lambda d: d["days_until"])
    return {
        "id": c.id,
        "name": c.name,
        "phone": c.phone,
        "email": c.email,
        "address": c.address,
        "notes": c.notes,
        "created_at": iso(c.created_at),
        "special_days": days,
        "orders_count": st.get("orders", 0),
        "total_spent": st.get("spent", 0.0),
        "last_order": st.get("last_order"),
    }


def find_or_create_customer(db: Session, name: str, phone_raw: str) -> Customer:
    phone = normalize_phone(phone_raw)
    c = db.scalar(select(Customer).where(Customer.phone == phone))
    if not c:
        c = Customer(name=name, phone=phone)
        db.add(c)
        db.flush()
    return c


# ---------- inventory ----------
def stock_status(item: InventoryItem) -> str:
    if item.quantity <= 0:
        return "out"
    if item.reorder_level > 0 and item.quantity <= item.reorder_level:
        return "low"
    return "ok"


def ser_item(i: InventoryItem) -> dict:
    return {
        "id": i.id,
        "name": i.name,
        "category": i.category,
        "unit": i.unit,
        "quantity": round(i.quantity, 3),
        "reorder_level": i.reorder_level,
        "cost_per_unit": i.cost_per_unit,
        "supplier": i.supplier,
        "notes": i.notes,
        "status": stock_status(i),
        "value": round(i.quantity * i.cost_per_unit, 2),
        "updated_at": iso(i.updated_at),
    }


def ser_movement(m) -> dict:
    return {
        "id": m.id,
        "item_id": m.item_id,
        "change": round(m.change, 3),
        "reason": m.reason,
        "note": m.note,
        "balance_after": round(m.balance_after, 3),
        "created_at": iso(m.created_at),
    }


# ---------- orders ----------
def compute_total(items: list, fee: float, discount: float) -> float:
    subtotal = sum(i.qty * i.unit_price for i in items)
    return round(max(0.0, subtotal + fee - discount), 2)


def ser_order(o: Order, on: date | None = None) -> dict:
    on = on or today()
    subtotal = round(sum(i.qty * i.unit_price for i in o.items), 2)
    is_open = o.status in OPEN_STATUSES
    return {
        "id": o.id,
        "number": f"BH-{o.id:04d}",
        "customer_id": o.customer_id,
        "customer_name": o.customer_name,
        "customer_phone": o.customer_phone,
        "status": o.status,
        "delivery_type": o.delivery_type,
        "delivery_date": o.delivery_date.isoformat(),
        "delivery_time": o.delivery_time,
        "address": o.address,
        "notes": o.notes,
        "delivery_fee": o.delivery_fee,
        "discount": o.discount,
        "subtotal": subtotal,
        "total": o.total,
        "paid": o.paid,
        "overdue": is_open and o.delivery_date < on,
        "days_until": (o.delivery_date - on).days,
        "items": [{"id": i.id, "name": i.name, "size": i.size, "qty": i.qty, "unit_price": i.unit_price} for i in o.items],
        "created_at": iso(o.created_at),
        "updated_at": iso(o.updated_at),
    }


# ---------- misc ----------
def get_or_404(db: Session, model, ident: int, label: str):
    obj = db.get(model, ident)
    if not obj:
        raise HTTPException(404, f"{label} not found.")
    return obj


def _safe_cell(v):
    """Stop spreadsheet formula injection when the CSV is opened in Excel/Sheets."""
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + v
    return v


def csv_response(filename: str, header: list[str], rows) -> Response:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(header)
    for r in rows:
        w.writerow([_safe_cell(v) for v in r])
    return Response(
        content="﻿" + buf.getvalue(),  # BOM so Excel reads UTF-8
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def week_ago(on: date, n: int) -> date:
    return on - timedelta(days=n)
