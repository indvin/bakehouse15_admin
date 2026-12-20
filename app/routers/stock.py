from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import InventoryItem, StockMovement
from ..schemas import InventoryIn, InventoryPatch, MovementIn
from ..security import require_admin
from ..services import csv_response, get_or_404, ser_item, ser_movement, stock_status, today

router = APIRouter(prefix="/api/inventory", tags=["inventory"], dependencies=[Depends(require_admin)])

DUPLICATE = "An item with this name already exists."


def _record(db: Session, item: InventoryItem, change: float, reason: str, note: str) -> StockMovement:
    item.quantity = round(item.quantity + change, 6)
    m = StockMovement(item=item, change=change, reason=reason, note=note, balance_after=item.quantity)
    db.add(m)
    return m


@router.get("")
def list_items(
    q: str = "",
    category: str = "",
    status: str = Query("", pattern="^(|ok|low|out|attention)$"),
    db: Session = Depends(get_db),
):
    stmt = select(InventoryItem).order_by(InventoryItem.name)
    if q.strip():
        stmt = stmt.where(InventoryItem.name.ilike(f"%{q.strip()}%"))
    if category:
        stmt = stmt.where(InventoryItem.category == category)
    items = [ser_item(i) for i in db.scalars(stmt).all()]
    if status == "attention":
        items = [i for i in items if i["status"] in ("low", "out")]
    elif status:
        items = [i for i in items if i["status"] == status]
    return {"items": items}


@router.get("/summary")
def summary(db: Session = Depends(get_db)):
    items = db.scalars(select(InventoryItem)).all()
    cats: dict[str, dict] = {}
    for i in items:
        c = cats.setdefault(i.category, {"category": i.category, "items": 0, "value": 0.0})
        c["items"] += 1
        c["value"] = round(c["value"] + i.quantity * i.cost_per_unit, 2)
    statuses = [stock_status(i) for i in items]
    return {
        "total_items": len(items),
        "low": statuses.count("low"),
        "out": statuses.count("out"),
        "stock_value": round(sum(i.quantity * i.cost_per_unit for i in items), 2),
        "categories": sorted(cats.values(), key=lambda c: c["category"]),
    }


@router.get("/export.csv")
def export_items(db: Session = Depends(get_db)):
    rows = db.scalars(select(InventoryItem).order_by(InventoryItem.category, InventoryItem.name)).all()
    return csv_response(
        f"inventory-{today().isoformat()}.csv",
        ["Item", "Category", "Quantity", "Unit", "Reorder level", "Cost per unit", "Stock value", "Status", "Supplier"],
        [
            [i.name, i.category, round(i.quantity, 3), i.unit, i.reorder_level, i.cost_per_unit,
             round(i.quantity * i.cost_per_unit, 2), stock_status(i), i.supplier]
            for i in rows
        ],
    )


@router.post("", status_code=201)
def create_item(body: InventoryIn, db: Session = Depends(get_db)):
    data = body.model_dump()
    opening = data.pop("quantity")
    item = InventoryItem(quantity=0, **data)
    db.add(item)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, DUPLICATE)
    if opening > 0:
        _record(db, item, opening, "opening", "Opening stock")
    db.commit()
    return ser_item(item)


@router.get("/{item_id}")
def get_item(item_id: int, db: Session = Depends(get_db)):
    item = get_or_404(db, InventoryItem, item_id, "Item")
    data = ser_item(item)
    data["movements"] = [ser_movement(m) for m in item.movements[:60]]
    return data


@router.patch("/{item_id}")
def update_item(item_id: int, body: InventoryPatch, db: Session = Depends(get_db)):
    item = get_or_404(db, InventoryItem, item_id, "Item")
    for k, v in body.model_dump(exclude_unset=True).items():
        if v is not None:
            setattr(item, k, v)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, DUPLICATE)
    return ser_item(item)


@router.delete("/{item_id}")
def delete_item(item_id: int, db: Session = Depends(get_db)):
    item = get_or_404(db, InventoryItem, item_id, "Item")
    db.delete(item)
    db.commit()
    return {"ok": True}


@router.post("/{item_id}/movements", status_code=201)
def add_movement(item_id: int, body: MovementIn, db: Session = Depends(get_db)):
    item = get_or_404(db, InventoryItem, item_id, "Item")
    if body.set_to is not None:
        change = round(body.set_to - item.quantity, 6)
        reason = "count" if body.reason == "adjustment" else body.reason
        if change == 0:
            raise HTTPException(422, "The count matches the current stock.")
    else:
        change = body.change
        reason = body.reason
        if item.quantity + change < -1e-9:
            raise HTTPException(422, f"Only {round(item.quantity, 3)} {item.unit} in stock.")
        if change > 0 and reason in ("used", "waste"):
            raise HTTPException(422, f"'{reason}' must reduce stock.")
        if change < 0 and reason in ("purchase", "opening"):
            raise HTTPException(422, f"'{reason}' must add stock.")
    m = _record(db, item, change, reason, body.note)
    if body.cost_per_unit is not None and reason == "purchase":
        item.cost_per_unit = body.cost_per_unit
    db.commit()
    return {"item": ser_item(item), "movement": ser_movement(m)}
