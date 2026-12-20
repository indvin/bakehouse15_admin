"""Demo data so a fresh install is not empty. Runs only with BH15_SEED_DEMO=1 and only on an empty database."""
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Customer, InventoryItem, Order, OrderItem, SpecialDay, StockMovement
from .services import compute_total, today

CUSTOMERS = [
    # name, phone, address, [(kind, label, month, day, year)] with month/day given as days-from-today
    ("Ananya Rao", "9876501234", "Plot 12, KVR Valley", [("birthday", "Her birthday", 3, 1992), ("anniversary", "Wedding anniversary", 40, 2016)]),
    ("Kiran Patel", "9845012345", "Flat 402, Sunrise Heights", [("birthday", "Daughter Mira", 6, 2018)]),
    ("Sneha Reddy", "9900112233", "", [("birthday", "Her birthday", 11, 1989)]),
    ("Rahul & Meera Iyer", "9988776655", "H.No 8-2, Green Park", [("anniversary", "Anniversary", 2, 2012)]),
    ("Farhan Ali", "9123456780", "", [("birthday", "His birthday", 75, 1995)]),
    ("Divya Menon", "9811122233", "Lotus Residency, Block B", []),
    ("Prakash Naidu", "9700011122", "", [("birthday", "Father's birthday", 20, 1960)]),
    ("Lakshmi Devi", "9666677788", "", [("anniversary", "Anniversary", 0, 1998)]),
]

STOCK = [
    # name, category, unit, qty, reorder, cost, supplier
    ("Maida (all-purpose flour)", "Dry goods", "kg", 18, 10, 42, "Sri Balaji Traders"),
    ("Sugar", "Dry goods", "kg", 6, 8, 46, "Sri Balaji Traders"),
    ("Icing sugar", "Dry goods", "kg", 2.5, 3, 78, "Sri Balaji Traders"),
    ("Cocoa powder", "Dry goods", "kg", 1.2, 1, 620, "Bake Mart"),
    ("Baking powder", "Dry goods", "g", 450, 200, 0.45, "Bake Mart"),
    ("Butter (unsalted)", "Dairy", "kg", 4, 5, 560, "Nandini dealer"),
    ("Fresh cream", "Dairy", "L", 3, 4, 220, "Nandini dealer"),
    ("Milk", "Dairy", "L", 10, 6, 56, "Local dairy"),
    ("Mozzarella cheese", "Dairy", "kg", 0, 2, 480, "Nandini dealer"),
    ("Eggs", "Dairy", "pcs", 90, 60, 6.5, "Poultry farm"),
    ("Dark chocolate", "Flavour", "kg", 2.2, 2, 640, "Bake Mart"),
    ("Vanilla essence", "Flavour", "ml", 250, 100, 1.2, "Bake Mart"),
    ("Cake boxes 1 kg", "Packaging", "pcs", 24, 20, 22, "Pack World"),
    ("Cake boxes 1/2 kg", "Packaging", "pcs", 9, 20, 16, "Pack World"),
    ("Pizza boxes", "Packaging", "pcs", 40, 25, 11, "Pack World"),
    ("Candles", "Packaging", "pcs", 60, 30, 2, "Pack World"),
]


def _next(offset: int):
    d = today() + timedelta(days=offset)
    return d.month, d.day


def seed_demo(db: Session) -> None:
    if db.scalar(select(Customer.id).limit(1)) or db.scalar(select(InventoryItem.id).limit(1)):
        return
    on = today()

    customers = []
    for name, phone, addr, days in CUSTOMERS:
        c = Customer(name=name, phone="91" + phone, address=addr)
        for kind, label, off, year in days:
            m, d = _next(off)
            c.special_days.append(SpecialDay(kind=kind, label=label, month=m, day=d, year=year))
        db.add(c)
        customers.append(c)

    for name, cat, unit, qty, reorder, cost, sup in STOCK:
        it = InventoryItem(name=name, category=cat, unit=unit, quantity=qty, reorder_level=reorder, cost_per_unit=cost, supplier=sup)
        db.add(it)
        if qty:
            it.movements.append(StockMovement(change=qty, reason="opening", note="Opening stock", balance_after=qty))
    db.flush()

    # (customer index, day offset, time, status, type, [(name, size, qty, price)], paid, notes, fee)
    orders = [
        (0, -2, "17:00", "delivered", "delivery", [("Chocolate Truffle Cake", "1 kg", 1, 1000)], True, "Happy birthday message in white", 50),
        (1, 0, "11:00", "ready", "pickup", [("Red Velvet Cake", "\u00bd kg", 1, 550), ("Brownie", "", 4, 40)], False, "", 0),
        (3, 0, "18:30", "baking", "delivery", [("Pineapple Cake", "1 kg", 1, 700)], True, "Write 'Happy Anniversary'", 60),
        (2, 1, "16:00", "confirmed", "pickup", [("Butterscotch Cake", "1 kg", 1, 750), ("Chocolate Donut", "", 6, 70)], False, "No nuts please", 0),
        (4, 2, "12:00", "new", "delivery", [("Queen Margherita Pizza", "", 2, 350), ("Chocolate Milkshake", "", 2, 120)], False, "", 40),
        (5, 3, "10:30", "confirmed", "pickup", [("Blueberry Cake", "1 kg", 1, 900)], True, "", 0),
        (6, 5, "17:00", "new", "pickup", [("Vanilla Cake", "\u00bd kg", 2, 350)], False, "Eggless", 0),
        (0, -9, "15:00", "delivered", "pickup", [("Black Forest Cake", "1 kg", 1, 750)], True, "", 0),
        (1, -5, "13:00", "delivered", "pickup", [("Vanilla Cupcake", "", 6, 35)], True, "", 0),
        (7, -1, "19:00", "cancelled", "delivery", [("Strawberry Cake", "1 kg", 1, 850)], False, "Customer changed plan", 50),
        (2, -12, "14:00", "delivered", "pickup", [("Mango Jar Cake", "", 4, 100)], True, "", 0),
        (3, -3, "18:00", "delivered", "delivery", [("Butter Cookies", "", 12, 40)], True, "", 40),
    ]
    for ci, off, time, status, typ, lines, paid, notes, fee in orders:
        c = customers[ci]
        items = [OrderItem(name=n, size=s, qty=q, unit_price=p) for n, s, q, p in lines]
        db.add(
            Order(
                customer_id=c.id, customer_name=c.name, customer_phone=c.phone, status=status,
                delivery_type=typ, delivery_date=on + timedelta(days=off), delivery_time=time,
                address=c.address if typ == "delivery" else "", notes=notes, delivery_fee=fee,
                paid=paid, items=items, total=compute_total(items, fee, 0),
            )
        )
    db.commit()
