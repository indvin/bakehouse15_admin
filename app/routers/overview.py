import json
from datetime import timedelta
from pathlib import Path

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Customer, InventoryItem, Order
from ..security import require_admin
from ..services import (
    ALL_STATUSES,
    OPEN_STATUSES,
    ser_item,
    ser_order,
    stock_status,
    today,
    upcoming_special_days,
)

router = APIRouter(prefix="/api", tags=["overview"], dependencies=[Depends(require_admin)])

_MENU = json.loads((Path(__file__).resolve().parent.parent / "data" / "menu.json").read_text("utf-8"))


@router.get("/menu")
def menu():
    return _MENU


@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db)):
    on = today()

    # ---- orders ----
    counts = dict(db.execute(select(Order.status, func.count(Order.id)).group_by(Order.status)).all())
    pipeline = {s: counts.get(s, 0) for s in ALL_STATUSES}
    open_q = Order.status.in_(OPEN_STATUSES)
    due_today = db.scalar(select(func.count(Order.id)).where(open_q, Order.delivery_date == on)) or 0
    overdue = db.scalar(select(func.count(Order.id)).where(open_q, Order.delivery_date < on)) or 0
    unpaid = db.scalar(
        select(func.coalesce(func.sum(Order.total), 0)).where(Order.status != "cancelled", Order.paid.is_(False))
    )

    week_start = on - timedelta(days=6)
    week_total = db.scalar(
        select(func.coalesce(func.sum(Order.total), 0)).where(
            Order.status != "cancelled", Order.delivery_date >= week_start, Order.delivery_date <= on
        )
    )

    upcoming_orders = db.scalars(
        select(Order)
        .where(open_q, Order.delivery_date <= on + timedelta(days=7))
        .order_by(Order.delivery_date, Order.delivery_time, Order.id)
        .limit(40)
    ).all()

    # ---- sales chart: 7 days back, today, 7 days ahead (by delivery date) ----
    start, end = on - timedelta(days=7), on + timedelta(days=7)
    sums = {
        d: (float(t), n)
        for d, t, n in db.execute(
            select(Order.delivery_date, func.sum(Order.total), func.count(Order.id))
            .where(Order.status != "cancelled", Order.delivery_date >= start, Order.delivery_date <= end)
            .group_by(Order.delivery_date)
        )
    }
    sales = []
    for i in range(15):
        d = start + timedelta(days=i)
        t, n = sums.get(d, (0.0, 0))
        sales.append({"date": d.isoformat(), "total": t, "orders": n, "is_today": d == on})

    # ---- stock ----
    items = db.scalars(select(InventoryItem)).all()
    attention = [i for i in items if stock_status(i) != "ok"]
    attention.sort(key=lambda i: (0 if i.quantity <= 0 else 1, i.quantity / i.reorder_level if i.reorder_level else 0, i.name))

    # ---- people ----
    specials = upcoming_special_days(db, 14, on)

    return {
        "today": on.isoformat(),
        "kpis": {
            "open_orders": sum(pipeline[s] for s in OPEN_STATUSES),
            "due_today": due_today,
            "overdue": overdue,
            "unpaid_amount": float(unpaid or 0),
            "week_sales": float(week_total or 0),
            "low_stock": sum(1 for i in attention if stock_status(i) == "low"),
            "out_of_stock": sum(1 for i in attention if stock_status(i) == "out"),
            "stock_value": round(sum(i.quantity * i.cost_per_unit for i in items), 2),
            "customers": db.scalar(select(func.count(Customer.id))) or 0,
            "special_days_soon": sum(1 for s in specials if s["days_until"] <= 7),
        },
        "pipeline": pipeline,
        "deliveries": [ser_order(o, on) for o in upcoming_orders],
        "low_stock": [ser_item(i) for i in attention[:10]],
        "special_days": specials[:12],
        "sales": sales,
    }
