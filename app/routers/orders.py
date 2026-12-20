from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Customer, Order, OrderItem
from ..schemas import OrderIn, OrderPatch, StatusIn
from ..security import require_admin
from ..services import (
    ALL_STATUSES,
    OPEN_STATUSES,
    compute_total,
    csv_response,
    find_or_create_customer,
    get_or_404,
    normalize_phone,
    ser_order,
    today,
)

router = APIRouter(prefix="/api/orders", tags=["orders"], dependencies=[Depends(require_admin)])


def _filtered(scope: str, status: str, q: str, due: str, customer_id: int | None, unpaid: bool = False):
    on = today()
    stmt = select(Order)
    if customer_id:
        stmt = stmt.where(Order.customer_id == customer_id)
    if unpaid:
        stmt = stmt.where(Order.paid.is_(False), Order.status != "cancelled")
    if status:
        stmt = stmt.where(Order.status == status)
    elif scope == "open":
        stmt = stmt.where(Order.status.in_(OPEN_STATUSES))
    if due == "today":
        stmt = stmt.where(Order.delivery_date == on)
    elif due == "tomorrow":
        stmt = stmt.where(Order.delivery_date == on + timedelta(days=1))
    elif due == "week":
        stmt = stmt.where(Order.delivery_date >= on, Order.delivery_date <= on + timedelta(days=6))
    elif due == "overdue":
        stmt = stmt.where(Order.delivery_date < on, Order.status.in_(OPEN_STATUSES))
    q = q.strip()
    if q:
        digits = "".join(ch for ch in q if ch.isdigit())
        conds = [
            Order.customer_name.ilike(f"%{q}%"),
            Order.id.in_(select(OrderItem.order_id).where(OrderItem.name.ilike(f"%{q}%"))),
        ]
        if digits:
            conds.append(Order.customer_phone.contains(digits))
        stmt = stmt.where(or_(*conds))
    return stmt


@router.get("")
def list_orders(
    scope: str = Query("open", pattern="^(open|all)$"),
    status: str = Query("", pattern="^(|new|confirmed|baking|ready|delivered|cancelled)$"),
    q: str = "",
    due: str = Query("", pattern="^(|today|tomorrow|week|overdue)$"),
    customer_id: int | None = None,
    unpaid: bool = False,
    limit: int = Query(200, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    stmt = _filtered(scope, status, q, due, customer_id, unpaid)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    if scope == "open" and not status:
        stmt = stmt.order_by(Order.delivery_date, Order.delivery_time, Order.id)
    else:
        stmt = stmt.order_by(Order.delivery_date.desc(), Order.id.desc())
    on = today()
    rows = db.scalars(stmt.limit(limit).offset(offset)).all()
    return {"items": [ser_order(o, on) for o in rows], "total": total}


@router.get("/counts")
def counts(db: Session = Depends(get_db)):
    rows = dict(db.execute(select(Order.status, func.count(Order.id)).group_by(Order.status)).all())
    out = {s: rows.get(s, 0) for s in ALL_STATUSES}
    out["open"] = sum(out[s] for s in OPEN_STATUSES)
    return out


@router.get("/export.csv")
def export_orders(db: Session = Depends(get_db)):
    on = today()
    rows = db.scalars(select(Order).order_by(Order.delivery_date.desc(), Order.id.desc())).all()
    return csv_response(
        f"orders-{on.isoformat()}.csv",
        ["Order", "Delivery date", "Time", "Customer", "Phone", "Type", "Status", "Items", "Delivery fee", "Discount", "Total", "Paid", "Address", "Notes"],
        [
            [
                f"BH-{o.id:04d}", o.delivery_date.isoformat(), o.delivery_time, o.customer_name, o.customer_phone,
                o.delivery_type, o.status,
                "; ".join(f"{i.qty} x {i.name}{' (' + i.size + ')' if i.size else ''}" for i in o.items),
                o.delivery_fee, o.discount, o.total, "yes" if o.paid else "no", o.address, o.notes,
            ]
            for o in rows
        ],
    )


def _check_delivery(delivery_type: str, address: str):
    if delivery_type == "delivery" and not address.strip():
        raise HTTPException(422, "Add a delivery address, or switch the order to pickup.")


@router.post("", status_code=201)
def create_order(body: OrderIn, db: Session = Depends(get_db)):
    _check_delivery(body.delivery_type, body.address)
    if body.customer_id:
        cust = get_or_404(db, Customer, body.customer_id, "Customer")
    else:
        cust = find_or_create_customer(db, body.customer_name, body.customer_phone)
    items = [OrderItem(**i.model_dump()) for i in body.items]
    o = Order(
        customer_id=cust.id,
        customer_name=body.customer_name,
        customer_phone=normalize_phone(body.customer_phone),
        status=body.status,
        delivery_type=body.delivery_type,
        delivery_date=body.delivery_date,
        delivery_time=body.delivery_time,
        address=body.address,
        notes=body.notes,
        delivery_fee=body.delivery_fee,
        discount=body.discount,
        paid=body.paid,
        items=items,
        total=compute_total(items, body.delivery_fee, body.discount),
    )
    db.add(o)
    db.commit()
    return ser_order(o)


@router.get("/{order_id}")
def get_order(order_id: int, db: Session = Depends(get_db)):
    return ser_order(get_or_404(db, Order, order_id, "Order"))


@router.patch("/{order_id}")
def update_order(order_id: int, body: OrderPatch, db: Session = Depends(get_db)):
    o = get_or_404(db, Order, order_id, "Order")
    fields = body.model_dump(exclude_unset=True)
    new_items = fields.pop("items", None)

    if "customer_id" in fields:
        cid = fields.pop("customer_id")
        if cid is None:
            o.customer_id = None
        else:
            o.customer_id = get_or_404(db, Customer, cid, "Customer").id
    for k, v in fields.items():
        if v is None:
            continue
        setattr(o, k, normalize_phone(v) if k == "customer_phone" else v)
    if "customer_phone" in fields and "customer_id" not in body.model_fields_set and fields["customer_phone"]:
        o.customer_id = find_or_create_customer(db, o.customer_name, o.customer_phone).id

    if new_items is not None:
        o.items = [OrderItem(**i) for i in new_items]
    _check_delivery(o.delivery_type, o.address)
    o.total = compute_total(o.items, o.delivery_fee, o.discount)
    db.commit()
    return ser_order(o)


@router.patch("/{order_id}/status")
def set_status(order_id: int, body: StatusIn, db: Session = Depends(get_db)):
    o = get_or_404(db, Order, order_id, "Order")
    o.status = body.status
    if body.paid is not None:
        o.paid = body.paid
    db.commit()
    return ser_order(o)


@router.delete("/{order_id}")
def delete_order(order_id: int, db: Session = Depends(get_db)):
    o = get_or_404(db, Order, order_id, "Order")
    db.delete(o)
    db.commit()
    return {"ok": True}
