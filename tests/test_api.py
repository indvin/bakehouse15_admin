from datetime import date, timedelta

import pytest

from app.services import next_occurrence, normalize_phone, today


def order_body(**over):
    body = {
        "customer_name": "Asha",
        "customer_phone": "98765 43210",
        "delivery_date": today().isoformat(),
        "delivery_time": "5:00 PM",
        "items": [{"name": "Vanilla", "size": "1 kg", "qty": 1, "unit_price": 600}],
    }
    body.update(over)
    return body


# ---------- auth ----------
def test_api_requires_login(client):
    for path in ["/api/dashboard", "/api/orders", "/api/customers", "/api/inventory", "/api/menu"]:
        assert client.get(path).status_code == 401
    assert client.get("/api/orders/export.csv").status_code == 401


def test_login_logout_and_me(client):
    assert client.get("/api/auth/me").json()["authenticated"] is False
    assert client.post("/api/auth/login", json={"password": "nope"}).status_code == 401
    assert client.post("/api/auth/login", json={"password": "test-pass"}).status_code == 200
    assert client.get("/api/auth/me").json()["authenticated"] is True
    client.post("/api/auth/logout")
    assert client.get("/api/orders").status_code == 401


def test_login_throttle(client):
    for _ in range(5):
        assert client.post("/api/auth/login", json={"password": "bad"}).status_code == 401
    assert client.post("/api/auth/login", json={"password": "test-pass"}).status_code == 429


def test_cross_site_write_refused(auth):
    r = auth.post("/api/customers", json={"name": "X", "phone": "9876543210"}, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403


def test_security_headers(client):
    r = client.get("/healthz")
    assert "script-src 'self'" in r.headers["content-security-policy"]
    assert r.headers["x-frame-options"] == "DENY"


# ---------- helpers ----------
@pytest.mark.parametrize(
    "raw,expected",
    [("98765 43210", "919876543210"), ("+91 98765-43210", "919876543210"), ("09876543210", "919876543210")],
)
def test_phone_normalising(raw, expected):
    assert normalize_phone(raw) == expected


def test_next_occurrence_rules():
    assert next_occurrence(12, 25, date(2026, 12, 25)) == date(2026, 12, 25)  # today counts
    assert next_occurrence(12, 24, date(2026, 12, 25)) == date(2027, 12, 24)
    assert next_occurrence(2, 29, date(2027, 1, 1)) == date(2027, 2, 28)  # non-leap year
    assert next_occurrence(2, 29, date(2028, 1, 1)) == date(2028, 2, 29)


# ---------- customers & special days ----------
def test_customer_crud_and_duplicate_phone(auth):
    r = auth.post("/api/customers", json={"name": "Ravi", "phone": "98765 43210"})
    assert r.status_code == 201 and r.json()["phone"] == "919876543210"
    cid = r.json()["id"]
    assert auth.post("/api/customers", json={"name": "Other", "phone": "+91 9876543210"}).status_code == 409
    assert auth.post("/api/customers", json={"name": "Bad", "phone": "123"}).status_code == 422
    assert auth.patch(f"/api/customers/{cid}", json={"name": "Ravi K", "notes": "Eggless"}).json()["name"] == "Ravi K"
    assert [c["name"] for c in auth.get("/api/customers", params={"q": "43210"}).json()["items"]] == ["Ravi K"]
    assert auth.get("/api/customers", params={"q": "zzz"}).json()["items"] == []
    assert auth.delete(f"/api/customers/{cid}").status_code == 200
    assert auth.get(f"/api/customers/{cid}").status_code == 404


def test_special_days(auth):
    cid = auth.post("/api/customers", json={"name": "Meera", "phone": "9000000001"}).json()["id"]
    on = today() + timedelta(days=3)
    r = auth.post(
        f"/api/customers/{cid}/special-days",
        json={"kind": "birthday", "label": "Her birthday", "month": on.month, "day": on.day, "year": on.year - 30},
    )
    assert r.status_code == 201
    sd = r.json()
    assert sd["days_until"] == 3 and sd["years"] == 30
    assert auth.post(f"/api/customers/{cid}/special-days", json={"kind": "other", "month": 2, "day": 30}).status_code == 422
    assert auth.post(f"/api/customers/{cid}/special-days", json={"kind": "other", "month": 13, "day": 1}).status_code == 422

    up = auth.get("/api/special-days/upcoming", params={"days": 7}).json()["items"]
    assert len(up) == 1 and up[0]["customer_name"] == "Meera" and up[0]["customer_phone"] == "919000000001"
    assert auth.get("/api/special-days/upcoming", params={"days": 1}).json()["items"] == []

    # year can be cleared, date can move
    p = auth.patch(f"/api/special-days/{sd['id']}", json={"year": None, "day": 1, "month": 1}).json()
    assert p["year"] is None and p["years"] is None and (p["month"], p["day"]) == (1, 1)
    assert auth.patch(f"/api/special-days/{sd['id']}", json={"month": 2, "day": 31}).status_code == 422
    detail = auth.get(f"/api/customers/{cid}").json()
    assert len(detail["special_days"]) == 1
    assert auth.delete(f"/api/special-days/{sd['id']}").status_code == 200
    assert auth.get(f"/api/customers/{cid}").json()["special_days"] == []


def test_deleting_customer_keeps_their_orders(auth):
    oid = auth.post("/api/orders", json=order_body()).json()["id"]
    cid = auth.get(f"/api/orders/{oid}").json()["customer_id"]
    assert auth.delete(f"/api/customers/{cid}").status_code == 200
    o = auth.get(f"/api/orders/{oid}").json()
    assert o["customer_id"] is None and o["customer_name"] == "Asha"


# ---------- inventory ----------
def make_item(auth, **over):
    body = {"name": "Maida", "category": "Dry goods", "unit": "kg", "quantity": 10, "reorder_level": 5, "cost_per_unit": 40}
    body.update(over)
    r = auth.post("/api/inventory", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def test_inventory_movements_and_status(auth):
    item = make_item(auth)
    assert item["status"] == "ok" and item["value"] == 400
    iid = item["id"]
    assert len(auth.get(f"/api/inventory/{iid}").json()["movements"]) == 1  # opening stock

    r = auth.post(f"/api/inventory/{iid}/movements", json={"change": -6, "reason": "used", "note": "Cake batch"})
    assert r.status_code == 201 and r.json()["item"]["quantity"] == 4 and r.json()["item"]["status"] == "low"
    assert r.json()["movement"]["balance_after"] == 4

    # cannot go below zero, cannot mislabel direction
    assert auth.post(f"/api/inventory/{iid}/movements", json={"change": -5, "reason": "used"}).status_code == 422
    assert auth.post(f"/api/inventory/{iid}/movements", json={"change": 2, "reason": "waste"}).status_code == 422
    assert auth.post(f"/api/inventory/{iid}/movements", json={"change": -1, "reason": "purchase"}).status_code == 422
    # body must have exactly one of change / set_to
    assert auth.post(f"/api/inventory/{iid}/movements", json={"reason": "used"}).status_code == 422
    assert auth.post(f"/api/inventory/{iid}/movements", json={"change": 1, "set_to": 3}).status_code == 422
    assert auth.post(f"/api/inventory/{iid}/movements", json={"change": 0}).status_code == 422

    # purchase can update the unit cost
    r = auth.post(f"/api/inventory/{iid}/movements", json={"change": 20, "reason": "purchase", "cost_per_unit": 44}).json()
    assert r["item"]["quantity"] == 24 and r["item"]["cost_per_unit"] == 44 and r["item"]["status"] == "ok"

    # a physical count
    r = auth.post(f"/api/inventory/{iid}/movements", json={"set_to": 0}).json()
    assert r["item"]["status"] == "out" and r["movement"]["change"] == -24 and r["movement"]["reason"] == "count"
    assert auth.post(f"/api/inventory/{iid}/movements", json={"set_to": 0}).status_code == 422  # no change

    hist = auth.get(f"/api/inventory/{iid}").json()["movements"]
    assert [m["balance_after"] for m in hist] == [0, 24, 4, 10]  # newest first


def test_inventory_rules_and_summary(auth):
    a = make_item(auth)
    assert auth.post("/api/inventory", json={"name": "Maida", "quantity": 1}).status_code == 409
    make_item(auth, name="Milk", category="Dairy", unit="L", quantity=2, reorder_level=4, cost_per_unit=50)
    make_item(auth, name="Cheese", category="Dairy", quantity=0, reorder_level=2, cost_per_unit=480)
    assert auth.post("/api/inventory", json={"name": "Neg", "quantity": -1}).status_code == 422

    s = auth.get("/api/inventory/summary").json()
    assert (s["total_items"], s["low"], s["out"]) == (3, 1, 1)
    assert s["stock_value"] == 400 + 100
    assert {c["category"]: c["items"] for c in s["categories"]} == {"Dry goods": 1, "Dairy": 2}

    names = lambda **p: [i["name"] for i in auth.get("/api/inventory", params=p).json()["items"]]  # noqa: E731
    assert names(status="attention") == ["Cheese", "Milk"]
    assert names(category="Dairy", status="out") == ["Cheese"]
    assert names(q="mai") == ["Maida"]
    assert auth.get("/api/inventory", params={"status": "bogus"}).status_code == 422

    assert auth.patch(f"/api/inventory/{a['id']}", json={"reorder_level": 12}).json()["status"] == "low"
    assert auth.patch(f"/api/inventory/{a['id']}", json={"name": "Milk"}).status_code == 409
    assert auth.delete(f"/api/inventory/{a['id']}").status_code == 200
    assert auth.get(f"/api/inventory/{a['id']}").status_code == 404


# ---------- orders ----------
def test_order_creates_and_links_customer(auth):
    r = auth.post("/api/orders", json=order_body(delivery_fee=50, discount=20))
    assert r.status_code == 201
    o = r.json()
    assert o["total"] == 630 and o["subtotal"] == 600 and o["number"] == f"BH-{o['id']:04d}"
    assert o["customer_phone"] == "919876543210" and o["status"] == "new" and o["paid"] is False

    custs = auth.get("/api/customers").json()["items"]
    assert len(custs) == 1 and custs[0]["name"] == "Asha"
    # same phone, different formatting => same customer
    auth.post("/api/orders", json=order_body(customer_phone="+91 9876543210"))
    custs = auth.get("/api/customers").json()["items"]
    assert len(custs) == 1 and custs[0]["orders_count"] == 2 and custs[0]["total_spent"] == 1230
    assert auth.get(f"/api/customers/{custs[0]['id']}").json()["orders"][0]["customer_id"] == custs[0]["id"]


def test_order_validation(auth):
    assert auth.post("/api/orders", json=order_body(items=[])).status_code == 422
    assert auth.post("/api/orders", json=order_body(customer_phone="12")).status_code == 422
    assert auth.post("/api/orders", json=order_body(delivery_type="delivery")).status_code == 422  # no address
    assert auth.post("/api/orders", json=order_body(delivery_type="delivery", address="KVR Valley")).status_code == 201
    assert auth.post("/api/orders", json=order_body(status="shipped")).status_code == 422
    assert auth.post("/api/orders", json=order_body(items=[{"name": "x", "qty": 0, "unit_price": 1}])).status_code == 422
    assert auth.post("/api/orders", json=order_body(customer_id=999)).status_code == 404
    # discount larger than the bill never makes a negative total
    assert auth.post("/api/orders", json=order_body(discount=5000)).json()["total"] == 0


def test_order_edit_status_and_delete(auth):
    oid = auth.post("/api/orders", json=order_body()).json()["id"]
    r = auth.patch(
        f"/api/orders/{oid}",
        json={"items": [{"name": "Red Velvet", "size": "1 kg", "qty": 2, "unit_price": 800}], "delivery_fee": 40, "notes": "Eggless"},
    ).json()
    assert r["total"] == 1640 and r["notes"] == "Eggless" and len(r["items"]) == 1 and r["items"][0]["name"] == "Red Velvet"

    r = auth.patch(f"/api/orders/{oid}/status", json={"status": "delivered", "paid": True}).json()
    assert r["status"] == "delivered" and r["paid"] is True and r["overdue"] is False
    assert auth.patch(f"/api/orders/{oid}/status", json={"status": "lost"}).status_code == 422

    # changing the phone re-links to another customer record
    r = auth.patch(f"/api/orders/{oid}", json={"customer_phone": "9111111111"}).json()
    assert r["customer_phone"] == "919111111111"
    assert len(auth.get("/api/customers").json()["items"]) == 2

    assert auth.delete(f"/api/orders/{oid}").status_code == 200
    assert auth.get(f"/api/orders/{oid}").status_code == 404


def test_order_filters_counts_and_overdue(auth):
    t = today()
    mk = lambda days, **kw: auth.post(  # noqa: E731
        "/api/orders", json=order_body(delivery_date=(t + timedelta(days=days)).isoformat(), **kw)
    ).json()
    old = mk(-2, customer_name="Late Lata", customer_phone="9000000011")
    now = mk(0, customer_name="Today Tina", customer_phone="9000000012")
    tom = mk(1, customer_name="Tomorrow Tara", customer_phone="9000000013", items=[{"name": "Pizza", "qty": 1, "unit_price": 200}])
    far = mk(20, customer_name="Far Fatima", customer_phone="9000000014")
    done = mk(-1, customer_name="Done Dev", customer_phone="9000000015", status="delivered")
    gone = mk(0, customer_name="Gone Gita", customer_phone="9000000016", status="cancelled")

    ids = lambda **p: [o["id"] for o in auth.get("/api/orders", params=p).json()["items"]]  # noqa: E731
    assert ids() == [old["id"], now["id"], tom["id"], far["id"]]  # open orders, soonest first
    assert ids(scope="all")[0] == far["id"]  # newest date first in history
    assert set(ids(scope="all")) == {o["id"] for o in (old, now, tom, far, done, gone)}
    assert ids(due="today") == [now["id"]]
    assert ids(due="tomorrow") == [tom["id"]]
    assert ids(due="overdue") == [old["id"]]
    assert set(ids(due="week")) == {now["id"], tom["id"]}
    assert ids(status="cancelled") == [gone["id"]]
    assert ids(q="tara") == [tom["id"]]
    assert ids(q="pizza") == [tom["id"]]
    assert ids(q="9000000014") == [far["id"]]
    assert auth.get("/api/orders", params={"due": "later"}).status_code == 422
    assert set(ids(scope="all", unpaid="true")) == {o["id"] for o in (old, now, tom, far, done)}  # unpaid, not cancelled

    assert next(o for o in auth.get("/api/orders").json()["items"] if o["id"] == old["id"])["overdue"] is True
    c = auth.get("/api/orders/counts").json()
    assert c["new"] == 4 and c["delivered"] == 1 and c["cancelled"] == 1 and c["open"] == 4


# ---------- dashboard ----------
def test_dashboard(auth):
    t = today()
    empty = auth.get("/api/dashboard").json()
    assert empty["kpis"]["open_orders"] == 0 and len(empty["sales"]) == 15 and empty["deliveries"] == []

    def mk(days, phone, **kw):
        return auth.post("/api/orders", json=order_body(delivery_date=(t + timedelta(days=days)).isoformat(), customer_phone=phone, **kw)).json()

    mk(0, "9000000021")
    mk(-1, "9000000022")  # overdue
    mk(3, "9000000023", paid=True)
    mk(30, "9000000024")  # beyond the 7-day list
    mk(-3, "9000000025", status="delivered", paid=True)
    mk(0, "9000000026", status="cancelled")

    make_item(auth, name="Sugar", quantity=1, reorder_level=5)
    make_item(auth, name="Eggs", quantity=0, reorder_level=5, unit="pcs")
    make_item(auth, name="Flour", quantity=50, reorder_level=5)

    cid = auth.get("/api/customers").json()["items"][0]["id"]
    soon = t + timedelta(days=2)
    auth.post(f"/api/customers/{cid}/special-days", json={"kind": "birthday", "month": soon.month, "day": soon.day})
    far = t + timedelta(days=100)
    auth.post(f"/api/customers/{cid}/special-days", json={"kind": "anniversary", "month": far.month, "day": far.day})

    d = auth.get("/api/dashboard").json()
    k = d["kpis"]
    assert k["open_orders"] == 4 and k["due_today"] == 1 and k["overdue"] == 1
    assert k["unpaid_amount"] == 600 * 3  # three unpaid; cancelled and paid excluded
    assert k["week_sales"] == 600 * 3  # today, yesterday, 3 days ago (cancelled excluded)
    assert (k["low_stock"], k["out_of_stock"]) == (1, 1)
    assert k["special_days_soon"] == 1 and len(d["special_days"]) == 1
    assert [i["name"] for i in d["low_stock"]] == ["Eggs", "Sugar"]  # out first
    assert [o["delivery_date"] for o in d["deliveries"]] == sorted(o["delivery_date"] for o in d["deliveries"])
    assert len(d["deliveries"]) == 3
    assert d["pipeline"]["new"] == 4 and d["pipeline"]["cancelled"] == 1
    today_row = next(s for s in d["sales"] if s["is_today"])
    assert today_row["total"] == 600 and today_row["orders"] == 1
    assert d["sales"][0]["date"] == (t - timedelta(days=7)).isoformat() and d["sales"][-1]["date"] == (t + timedelta(days=7)).isoformat()


# ---------- csv & menu ----------
def test_csv_exports_and_formula_guard(auth):
    auth.post("/api/orders", json=order_body(customer_name="=HYPERLINK(\"http://x\")", notes="+cmd"))
    r = auth.get("/api/orders/export.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    text = r.content.decode("utf-8-sig")
    assert "'=HYPERLINK" in text and "'+cmd" in text and "\n=HYPER" not in text
    make_item(auth)
    assert "Maida" in auth.get("/api/inventory/export.csv").text
    assert auth.get("/api/customers/export.csv").status_code == 200


def test_menu(auth):
    m = auth.get("/api/menu").json()
    assert len(m["items"]) == 47 and {"key", "title"} <= set(m["sections"][0])


def test_unknown_api_path_is_json_404(client):
    r = client.get("/api/nope")
    assert r.status_code == 404 and r.json()["detail"]
