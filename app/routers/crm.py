from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Customer, Order, SpecialDay
from ..schemas import CustomerIn, CustomerPatch, SpecialDayIn, SpecialDayPatch
from ..security import require_admin
from ..services import (
    csv_response,
    customer_stats,
    get_or_404,
    normalize_phone,
    ser_customer,
    ser_order,
    ser_special_day,
    today,
    upcoming_special_days,
    valid_month_day,
)

router = APIRouter(prefix="/api", tags=["customers"], dependencies=[Depends(require_admin)])

KIND_LABEL = {"birthday": "Birthday", "anniversary": "Anniversary", "other": "Other"}


@router.get("/customers")
def list_customers(q: str = "", limit: int = Query(300, ge=1, le=1000), db: Session = Depends(get_db)):
    stmt = select(Customer).order_by(Customer.name)
    q = q.strip()
    if q:
        digits = "".join(ch for ch in q if ch.isdigit())
        conds = [Customer.name.ilike(f"%{q}%")]
        if digits:
            conds.append(Customer.phone.contains(digits))
        stmt = stmt.where(or_(*conds))
    rows = db.scalars(stmt.limit(limit)).all()
    stats = customer_stats(db, [c.id for c in rows])
    on = today()
    return {"items": [ser_customer(c, on, stats.get(c.id)) for c in rows]}


@router.get("/customers/export.csv")
def export_customers(db: Session = Depends(get_db)):
    on = today()
    rows = db.scalars(select(Customer).order_by(Customer.name)).all()
    stats = customer_stats(db)
    out = []
    for c in rows:
        st = stats.get(c.id, {})
        days = "; ".join(
            f"{KIND_LABEL[d.kind]}{' (' + d.label + ')' if d.label else ''}: {d.day:02d}-{d.month:02d}{'-' + str(d.year) if d.year else ''}"
            for d in c.special_days
        )
        out.append([c.name, c.phone, c.email, c.address, days, st.get("orders", 0), st.get("spent", 0), c.notes])
    return csv_response(
        f"customers-{on.isoformat()}.csv",
        ["Name", "Phone", "Email", "Address", "Special days", "Orders", "Total spent", "Notes"],
        out,
    )


@router.get("/special-days/upcoming")
def upcoming(days: int = Query(30, ge=0, le=366), db: Session = Depends(get_db)):
    return {"items": upcoming_special_days(db, days)}


@router.post("/customers", status_code=201)
def create_customer(body: CustomerIn, db: Session = Depends(get_db)):
    c = Customer(
        name=body.name, phone=normalize_phone(body.phone), email=body.email, address=body.address, notes=body.notes
    )
    db.add(c)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A customer with this phone number already exists.")
    return ser_customer(c, today())


@router.get("/customers/{customer_id}")
def get_customer(customer_id: int, db: Session = Depends(get_db)):
    c = get_or_404(db, Customer, customer_id, "Customer")
    on = today()
    data = ser_customer(c, on, customer_stats(db, [c.id]).get(c.id))
    recent = db.scalars(
        select(Order).where(Order.customer_id == c.id).order_by(Order.delivery_date.desc(), Order.id.desc()).limit(20)
    ).all()
    data["orders"] = [ser_order(o, on) for o in recent]
    return data


@router.patch("/customers/{customer_id}")
def update_customer(customer_id: int, body: CustomerPatch, db: Session = Depends(get_db)):
    c = get_or_404(db, Customer, customer_id, "Customer")
    for k, v in body.model_dump(exclude_unset=True).items():
        if v is None:
            continue
        setattr(c, k, normalize_phone(v) if k == "phone" else v)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A customer with this phone number already exists.")
    return ser_customer(c, today(), customer_stats(db, [c.id]).get(c.id))


@router.delete("/customers/{customer_id}")
def delete_customer(customer_id: int, db: Session = Depends(get_db)):
    c = get_or_404(db, Customer, customer_id, "Customer")
    db.delete(c)  # their orders stay, unlinked (name and phone are kept on each order)
    db.commit()
    return {"ok": True}


@router.post("/customers/{customer_id}/special-days", status_code=201)
def add_special_day(customer_id: int, body: SpecialDayIn, db: Session = Depends(get_db)):
    c = get_or_404(db, Customer, customer_id, "Customer")
    valid_month_day(body.month, body.day)
    sd = SpecialDay(customer_id=c.id, **body.model_dump())
    db.add(sd)
    db.commit()
    return ser_special_day(sd, today())


@router.patch("/special-days/{sd_id}")
def update_special_day(sd_id: int, body: SpecialDayPatch, db: Session = Depends(get_db)):
    sd = get_or_404(db, SpecialDay, sd_id, "Special day")
    fields = body.model_dump(exclude_unset=True)
    for k, v in fields.items():
        if v is None and k != "year":
            continue
        setattr(sd, k, v)
    valid_month_day(sd.month, sd.day)
    db.commit()
    return ser_special_day(sd, today())


@router.delete("/special-days/{sd_id}")
def delete_special_day(sd_id: int, db: Session = Depends(get_db)):
    sd = get_or_404(db, SpecialDay, sd_id, "Special day")
    db.delete(sd)
    db.commit()
    return {"ok": True}
