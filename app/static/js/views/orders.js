import { get, post, patch, del, qs, ApiError } from "../api.js";
import {
  h, icon, field, seg, inr, fmtDate, fmtDateLong, to12, to24, relDays, localISO, itemsSummary, fmtPhone, waLink, firstName,
  statusPill, paidPill, loading, errorBox, toast, openSheet, confirmBox, debounce, STATUS_LABEL,
} from "../ui.js";

const STATUSES = ["new", "confirmed", "baking", "ready", "delivered", "cancelled"];

function nextStep(o) {
  const map = {
    new: ["confirmed", "Confirm"],
    confirmed: ["baking", "Start baking"],
    baking: ["ready", "Mark ready"],
    ready: ["delivered", o.delivery_type === "delivery" ? "Delivered" : "Handed over"],
  };
  return map[o.status] || null;
}

function orderMessage(o) {
  const n = firstName(o.customer_name);
  const when = `${fmtDate(o.delivery_date)}${o.delivery_time ? ", " + to12(o.delivery_time) : ""}`;
  if (o.status === "ready")
    return `Hi ${n}, your order ${o.number} from Bake House 15 is ready${o.delivery_type === "delivery" ? " and will be on its way shortly" : " for pickup"}. Total ${inr(o.total)}${o.paid ? " (paid)" : ""}. Thank you!`;
  if (o.status === "delivered") return `Hi ${n}, thank you for ordering from Bake House 15! We hope you enjoyed it. Do share your feedback.`;
  return `Hi ${n}, your order ${o.number} from Bake House 15 is confirmed for ${when}. Total ${inr(o.total)}. Thank you!`;
}

export function createOrders(root, { changed }) {
  let alive = true, seq = 0, sheet = null, sheetKey = null;
  const state = { scope: "open", status: "", q: "", due: "", unpaid: false };

  /* ---------- page skeleton ---------- */
  const chipsEl = h("div", { class: "chips", role: "group", "aria-label": "Filter by status" });
  const searchIn = h("input", { class: "input", type: "search", placeholder: "Search name, phone or item", "aria-label": "Search orders", autocomplete: "off" });
  const dueSel = h("select", { class: "input", "aria-label": "Delivery date" },
    h("option", { value: "" }, "Any date"), h("option", { value: "today" }, "Today"), h("option", { value: "tomorrow" }, "Tomorrow"),
    h("option", { value: "week" }, "Next 7 days"), h("option", { value: "overdue" }, "Overdue"));
  const unpaidBtn = h("button", { class: "chip", type: "button", "aria-pressed": "false", onclick: () => { state.unpaid = !state.unpaid; syncControls(); load(); } }, "Unpaid only");
  const listEl = h("div");
  const page = h("div", { class: "page" },
    h("div", { class: "page-head" },
      h("h1", null, "Orders"),
      h("div", { class: "page-actions" },
        h("a", { class: "btn", href: "/api/orders/export.csv" }, icon("download"), "Export CSV"),
        h("a", { class: "btn primary", href: "#/orders/new" }, icon("plus"), "New order"))),
    chipsEl,
    h("div", { class: "toolbar" }, h("div", { class: "search" }, icon("search"), searchIn), dueSel, unpaidBtn),
    listEl);
  root.append(page);

  searchIn.addEventListener("input", debounce(() => { state.q = searchIn.value.trim(); load(); }));
  dueSel.addEventListener("change", () => { state.due = dueSel.value; load(); });

  function syncControls() {
    searchIn.value = state.q;
    dueSel.value = state.due;
    unpaidBtn.setAttribute("aria-pressed", String(state.unpaid));
  }

  function applyParams(p = {}) {
    const keys = ["scope", "status", "q", "due", "unpaid"];
    if (!keys.some((k) => k in p)) return false;
    Object.assign(state, { scope: p.scope === "all" ? "all" : "open", status: STATUSES.includes(p.status) ? p.status : "", q: p.q || "", due: p.due || "", unpaid: p.unpaid === "1" });
    if (state.status) state.scope = "all";
    if (state.unpaid && !p.scope) state.scope = "all";
    syncControls();
    return true;
  }

  /* ---------- list ---------- */
  function renderChips(c) {
    const all = STATUSES.reduce((n, s) => n + c[s], 0);
    const defs = [["open", "Open", c.open], ["all", "All", all], ...STATUSES.map((s) => [s, STATUS_LABEL[s], c[s]])];
    const active = state.status || state.scope;
    chipsEl.replaceChildren(...defs.map(([key, label, n]) =>
      h("button", {
        class: "chip", type: "button", "aria-pressed": String(active === key),
        onclick: () => {
          if (key === "open" || key === "all") Object.assign(state, { scope: key, status: "" });
          else Object.assign(state, { scope: "all", status: key });
          load();
        },
      }, label, h("span", { class: "n" }, n))));
  }

  function card(o) {
    const step = nextStep(o);
    return h("article", { class: "card hover ocard" },
      h("div", { class: "card-top" }, h("span", { class: "tag" }, o.number), statusPill(o.status)),
      h("h3", null, h("a", { class: "stretch", href: `#/orders/${o.id}` }, o.customer_name)),
      h("p", { class: "items" }, itemsSummary(o.items, 3)),
      h("div", { class: "meta" },
        h("span", { "data-tone": o.overdue ? "bad" : o.days_until === 0 && o.status !== "delivered" ? "warn" : null }, icon("clock"),
          `${relDays(o.days_until)}${o.delivery_time ? " · " + to12(o.delivery_time) : ""}`),
        h("span", null, icon(o.delivery_type === "delivery" ? "truck" : "bag"), o.delivery_type === "delivery" ? "Delivery" : "Pickup")),
      h("div", { class: "card-foot" },
        h("div", null, h("span", { class: "price" }, inr(o.total)), " ", paidPill(o.paid)),
        step ? h("button", { class: "btn sm above", type: "button", onclick: () => advance(o, step[0]) }, step[1]) : null));
  }

  function groupLabel(o) {
    if (o.overdue) return ["Overdue", "bad"];
    if (o.days_until === 0) return ["Today", null];
    if (o.days_until === 1) return ["Tomorrow", null];
    return [fmtDate(o.delivery_date), null];
  }

  function renderList(res) {
    if (!res.items.length) {
      const filtered = state.q || state.due || state.unpaid || state.status || state.scope === "all";
      listEl.replaceChildren(h("div", { class: "empty" },
        h("p", null, filtered ? "No orders match these filters." : "No open orders right now."),
        filtered
          ? h("button", { class: "btn", type: "button", onclick: () => { Object.assign(state, { scope: "open", status: "", q: "", due: "", unpaid: false }); syncControls(); load(); } }, "Show open orders")
          : h("a", { class: "btn primary", href: "#/orders/new" }, icon("plus"), "Add an order")));
      return;
    }
    const grid = h("div", { class: "cards" });
    const grouped = state.scope === "open" && !state.status;
    let last = null;
    for (const o of res.items) {
      if (grouped) {
        const [label, tone] = groupLabel(o);
        if (label !== last) { grid.append(h("h2", { class: "group-h", "data-tone": tone }, label)); last = label; }
      }
      grid.append(card(o));
    }
    listEl.replaceChildren(grid, h("p", { class: "muted", style: "margin-top:.8rem" }, `${res.total} order${res.total === 1 ? "" : "s"}${res.total > res.items.length ? `, showing ${res.items.length}` : ""}`));
  }

  async function load() {
    const my = ++seq;
    if (!listEl.firstChild) listEl.replaceChildren(loading());
    try {
      const [res, counts] = await Promise.all([
        get("/api/orders?" + qs({ scope: state.scope, status: state.status, q: state.q, due: state.due, unpaid: state.unpaid, limit: 300 })),
        get("/api/orders/counts"),
      ]);
      if (!alive || my !== seq) return;
      renderChips(counts);
      renderList(res);
    } catch (e) {
      if (alive && my === seq) listEl.replaceChildren(errorBox(e.message, load));
    }
  }

  async function advance(o, status) {
    try {
      await patch(`/api/orders/${o.id}/status`, { status });
      toast(`${o.number} is now ${STATUS_LABEL[status].toLowerCase()}`);
      changed();
      load();
    } catch (e) {
      toast(e.message, "error");
    }
  }

  /* ---------- detail sheet ---------- */
  function openFor(key, build) {
    if (sheet && sheetKey === key) return sheet;
    if (sheet) { const s = sheet; sheet = null; s.close(false); }
    sheetKey = key;
    const s = openSheet({ onClose: (fromUser) => { if (sheet === s) { sheet = null; sheetKey = null; } if (fromUser) location.hash = "#/orders"; } });
    sheet = s;
    build(s);
    return s;
  }

  async function showDetail(id) {
    const s = openFor("o" + id, (s) => s.setBody(loading()));
    try {
      const o = await get(`/api/orders/${id}`);
      if (sheet === s) renderDetail(s, o);
    } catch (e) {
      toast(e.message, "error");
      if (sheet === s) s.close(false), (sheet = null), (location.hash = "#/orders");
    }
  }

  function renderDetail(s, o) {
    s.setTitle(`${o.number}`, [statusPill(o.status), paidPill(o.paid)]);
    const refresh = (next) => { renderDetail(s, next); changed(); load(); };
    const act = async (fn) => { try { refresh(await fn()); } catch (e) { toast(e.message, "error"); } };

    const statusSeg = seg(STATUSES.map((x) => [x, STATUS_LABEL[x]]), o.status, (v) => act(() => patch(`/api/orders/${o.id}/status`, { status: v })), "Order status");
    const lines = o.items.map((i) =>
      h("div", { class: "ln" }, h("div", null, `${i.qty} × ${i.name}`, i.size ? h("small", null, i.size) : null), h("div", { class: "num-r" }, inr(i.qty * i.unit_price))));
    const money = (label, v, cls) => h("div", { class: `ln ${cls || "sum"}` }, h("div", null, label), h("div", { class: "num-r" }, v));

    s.setBody(
      h("div", { class: "sec" }, h("h3", null, "Status"), statusSeg.el,
        h("div", { class: "links" },
          h("button", { class: "btn sm", type: "button", onclick: () => act(() => patch(`/api/orders/${o.id}/status`, { status: o.status, paid: !o.paid })) }, o.paid ? "Mark as unpaid" : "Mark as paid"))),
      h("div", { class: "sec" }, h("h3", null, "Customer"),
        h("dl", { class: "kv" },
          h("dt", null, "Name"), h("dd", null, o.customer_id ? h("a", { href: `#/customers/${o.customer_id}` }, o.customer_name) : o.customer_name),
          h("dt", null, "Phone"), h("dd", null, fmtPhone(o.customer_phone))),
        h("div", { class: "links" },
          h("a", { class: "btn sm", href: `tel:+${o.customer_phone}` }, icon("phone"), "Call"),
          h("a", { class: "btn sm wa", href: waLink(o.customer_phone, orderMessage(o)), target: "_blank", rel: "noopener" }, icon("chat"), "WhatsApp"))),
      h("div", { class: "sec" }, h("h3", null, o.delivery_type === "delivery" ? "Delivery" : "Pickup"),
        h("dl", { class: "kv" },
          h("dt", null, "When"), h("dd", null, `${fmtDateLong(o.delivery_date)}${o.delivery_time ? ", " + to12(o.delivery_time) : ""}`, " ", o.overdue ? h("span", { class: "pill", "data-s": "overdue" }, "Overdue") : h("span", { class: "muted" }, `(${relDays(o.days_until).toLowerCase()})`)),
          o.address ? [h("dt", null, "Address"), h("dd", null, o.address)] : null)),
      h("div", { class: "sec" }, h("h3", null, "Items"),
        h("div", { class: "lines" }, lines,
          money("Subtotal", inr(o.subtotal)),
          o.delivery_fee ? money("Delivery fee", inr(o.delivery_fee)) : null,
          o.discount ? money("Discount", "−" + inr(o.discount)) : null,
          money("Total", inr(o.total), "tot"))),
      o.notes ? h("div", { class: "sec" }, h("h3", null, "Notes"), h("div", { class: "notebox" }, o.notes)) : null);

    s.setFoot(
      h("button", { class: "btn danger grow", type: "button", onclick: async () => {
        if (!(await confirmBox({ title: `Delete ${o.number}?`, message: "This removes the order for good. To keep a record, set it to Cancelled instead.", confirm: "Delete order", danger: true }))) return;
        try { await del(`/api/orders/${o.id}`); toast("Order deleted"); changed(); load(); s.close(true); } catch (e) { toast(e.message, "error"); }
      } }, icon("trash"), "Delete"),
      h("button", { class: "btn primary", type: "button", onclick: () => renderForm(s, o) }, icon("edit"), "Edit order"));
  }

  /* ---------- order form ---------- */
  async function showForm(params) {
    const s = openFor("new", (s) => s.setBody(loading()));
    let pre = {};
    if (params && params.customer) {
      try { const c = await get(`/api/customers/${+params.customer}`); pre = { customer_id: c.id, customer_name: c.name, customer_phone: c.phone, address: c.address }; } catch { /* ignore */ }
    }
    if (sheet === s) renderForm(s, null, pre);
  }

  async function renderForm(s, existing, pre = {}) {
    const isNew = !existing;
    s.setTitle(isNew ? "New order" : `Edit ${existing.number}`, null);
    const o = existing ? { ...existing, customer_phone: existing.customer_phone.slice(-10) } : { status: "new", delivery_type: "pickup", delivery_date: localISO(), delivery_time: "", delivery_fee: 0, discount: 0, paid: false, notes: "", address: pre.address || "", customer_name: pre.customer_name || "", customer_phone: pre.customer_phone ? pre.customer_phone.slice(-10) : "", items: [] };

    const [menu, custRes] = await Promise.all([get("/api/menu"), get("/api/customers?limit=1000").catch(() => ({ items: [] }))]);
    if (!alive || sheet !== s) return;
    const customers = custRes.items;
    const byName = new Map(menu.items.map((m) => [m.name.toLowerCase(), m]));

    const errEl = h("div", { class: "form-error", role: "alert", hidden: true });
    const phone = h("input", { class: "input", type: "tel", inputmode: "tel", required: true, maxlength: 20, autocomplete: "off", list: "cust-list", value: o.customer_phone, placeholder: "10-digit mobile number" });
    const name = h("input", { class: "input", required: true, maxlength: 120, autocomplete: "off", value: o.customer_name, placeholder: "Customer name" });
    const known = h("div", { class: "hint", "aria-live": "polite" });
    const dl = h("datalist", { id: "cust-list" }, customers.map((c) => h("option", { value: c.phone.slice(-10), label: c.name })));
    let autoName = !o.customer_name;
    name.addEventListener("input", () => { autoName = false; });
    const lookup = () => {
      const d = phone.value.replace(/\D/g, "").slice(-10);
      const c = d.length === 10 ? customers.find((x) => x.phone.endsWith(d)) : null;
      known.textContent = c ? `Existing customer: ${c.name}` : d.length === 10 ? "New customer, saved with this order." : "";
      if (c && (autoName || !name.value)) { name.value = c.name; autoName = true; if (!addr.value && c.address) addr.value = c.address; }
    };
    phone.addEventListener("input", lookup);

    const type = seg([["pickup", "Pickup"], ["delivery", "Delivery"]], o.delivery_type, () => { syncType(); recalc(); }, "Order type");
    const date = h("input", { class: "input", type: "date", required: true, value: o.delivery_date });
    const time = h("input", { class: "input", type: "time", value: to24(o.delivery_time) });
    const addr = h("textarea", { class: "input", maxlength: 500, placeholder: "Delivery address", value: o.address });
    const addrField = field("Delivery address", addr);
    const fee = h("input", { class: "input", type: "number", min: 0, step: "any", inputmode: "decimal", value: o.delivery_fee || "" });
    const feeField = field("Delivery fee (₹)", fee);
    const disc = h("input", { class: "input", type: "number", min: 0, step: "any", inputmode: "decimal", value: o.discount || "" });
    const status = h("select", { class: "input", value: o.status }, STATUSES.map((x) => h("option", { value: x }, STATUS_LABEL[x])));
    const paid = h("input", { type: "checkbox" });
    paid.checked = !!o.paid;
    const notes = h("textarea", { class: "input", maxlength: 2000, placeholder: "Message on cake, eggless, allergies…", value: o.notes });
    const totals = h("div", { class: "totals", "aria-live": "polite" });
    const rowsEl = h("div", { class: "irows" });
    const rows = [];

    function syncType() {
      const d = type.get() === "delivery";
      addrField.hidden = !d; feeField.hidden = !d;
      addr.required = d;
    }

    function recalc() {
      const sub = rows.reduce((n, r) => n + r.total(), 0);
      const f = type.get() === "delivery" ? Number(fee.value) || 0 : 0;
      const dsc = Number(disc.value) || 0;
      totals.replaceChildren(
        h("div", null, h("span", null, "Subtotal"), h("span", null, inr(sub))),
        f ? h("div", null, h("span", null, "Delivery fee"), h("span", null, inr(f))) : null,
        dsc ? h("div", null, h("span", null, "Discount"), h("span", null, "−" + inr(dsc))) : null,
        h("div", { class: "grand" }, h("span", null, "Total"), h("span", null, inr(Math.max(0, sub + f - dsc)))));
    }
    [fee, disc].forEach((i) => i.addEventListener("input", recalc));

    function addRow(data = { name: "", size: "", qty: 1, unit_price: "" }, autoPrice = false) {
      const nameIn = h("input", { class: "input", list: "menu-list", required: true, maxlength: 120, placeholder: "Pick from menu or type", value: data.name, autocomplete: "off" });
      const sizeSel = h("select", { class: "input" }, menu.sizes.map((x) => h("option", { value: x.label }, x.label)));
      const qtyIn = h("input", { class: "input", type: "number", min: 1, max: 500, step: 1, required: true, inputmode: "numeric", value: data.qty });
      const priceIn = h("input", { class: "input", type: "number", min: 0, step: "any", required: true, inputmode: "decimal", value: data.unit_price });
      const lt = h("div", { class: "lt" });
      const sizeField = field("Size", sizeSel);
      const line = h("div", { class: "irow-line" }, field("Item", nameIn));
      const wrap = h("div", { class: "irow" });
      let menuItem = null;

      const hasSizes = () => menuItem && typeof menuItem.half === "number";
      const priceFor = () => (hasSizes() && sizeSel.value === menu.sizes.find((x) => x.key === "half").label ? menuItem.half : menuItem.price);
      const layout = () => {
        const show = hasSizes() || (data.size && !menuItem);
        line.replaceChildren(wrap.nameField, ...(show ? [sizeField] : []), wrap.qtyField, wrap.priceField, lt, removeBtn);
        line.classList.toggle("nosize", !show);
      };
      const upd = () => { lt.textContent = inr(r.total()); recalc(); };
      const matched = () => {
        menuItem = byName.get(nameIn.value.trim().toLowerCase()) || null;
        if (menuItem && hasSizes() && !menu.sizes.some((x) => x.label === sizeSel.value)) sizeSel.value = menu.sizes.find((x) => x.key === "full").label;
      };
      const removeBtn = h("button", { class: "btn ghost icon", type: "button", "aria-label": "Remove item", onclick: () => { rows.splice(rows.indexOf(r), 1); wrap.remove(); recalc(); if (!rows.length) addRow(); } }, icon("trash"));
      wrap.nameField = line.firstChild;
      wrap.qtyField = field("Qty", qtyIn);
      wrap.priceField = field("Price (₹)", priceIn);
      wrap.append(line);
      if (data.size) sizeSel.value = data.size;
      matched();
      layout();

      nameIn.addEventListener("input", () => {
        const before = menuItem;
        matched();
        if (menuItem && menuItem !== before) {
          if (hasSizes()) sizeSel.value = menu.sizes.find((x) => x.key === "full").label; // default to the 1 kg price
          priceIn.value = priceFor();
        }
        layout(); upd();
      });
      sizeSel.addEventListener("change", () => { if (menuItem) priceIn.value = priceFor(); upd(); });
      [qtyIn, priceIn].forEach((i) => i.addEventListener("input", upd));

      const r = {
        total: () => (Number(qtyIn.value) || 0) * (Number(priceIn.value) || 0),
        value: () => ({ name: nameIn.value.trim(), size: hasSizes() || (data.size && !menuItem) ? sizeSel.value : "", qty: parseInt(qtyIn.value, 10) || 1, unit_price: Number(priceIn.value) || 0 }),
      };
      rows.push(r);
      rowsEl.append(wrap);
      if (autoPrice && menuItem) priceIn.value = priceFor();
      upd();
      return nameIn;
    }

    const form = h("form", { class: "form", id: "order-form", novalidate: false },
      errEl,
      h("div", { class: "sec" }, h("h3", null, "Customer"),
        field("Phone", phone, null), known,
        field("Name", name), dl),
      h("div", { class: "sec" }, h("h3", null, "Pickup or delivery"),
        type.el,
        h("div", { class: "cols2 keep" }, field("Date", date), field("Time", time)),
        addrField, feeField),
      h("div", { class: "sec" }, h("h3", null, "Items"),
        h("datalist", { id: "menu-list" }, menu.items.map((m) => h("option", { value: m.name }, `₹${m.price}`))),
        rowsEl,
        h("button", { class: "btn sm", type: "button", onclick: () => addRow(undefined, true).focus() }, icon("plus"), "Add item"),
        field("Discount (₹)", disc),
        totals),
      h("div", { class: "sec" }, h("h3", null, "Order"),
        h("div", { class: "cols2 keep" }, field("Status", status), h("div", { class: "field" }, h("span", { class: "lbl" }, "Payment"), h("label", { class: "check" }, paid, "Paid"))),
        field("Notes", notes)));

    (o.items.length ? o.items : [undefined]).forEach((it) => addRow(it));
    syncType();
    lookup();
    recalc();

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errEl.hidden = true;
      const delivery = type.get() === "delivery";
      const body = {
        customer_name: name.value.trim(), customer_phone: phone.value.trim(), status: status.value,
        delivery_type: type.get(), delivery_date: date.value, delivery_time: time.value,
        address: delivery ? addr.value.trim() : "", notes: notes.value.trim(),
        delivery_fee: delivery ? Number(fee.value) || 0 : 0, discount: Number(disc.value) || 0, paid: paid.checked,
        items: rows.map((r) => r.value()).filter((i) => i.name),
      };
      if (!body.items.length) { errEl.textContent = "Add at least one item."; errEl.hidden = false; return; }
      save.disabled = true;
      try {
        const saved = isNew ? await post("/api/orders", body) : await patch(`/api/orders/${existing.id}`, body);
        toast(`${saved.number} saved`);
        changed(); load();
        if (isNew) location.hash = `#/orders/${saved.id}`;
        else renderDetail(s, saved);
      } catch (err) {
        errEl.textContent = err.message; errEl.hidden = false;
        s.body.scrollTop = 0;
        save.disabled = false;
      }
    });

    const save = h("button", { class: "btn primary", type: "submit", form: "order-form" }, isNew ? "Save order" : "Save changes");
    s.setBody(form);
    s.setFoot(h("button", { class: "btn", type: "button", onclick: () => (isNew ? s.close(true) : renderDetail(s, existing)) }, "Cancel"), save);
    if (isNew && !pre.customer_name) phone.focus();
  }

  load();
  return {
    show(id, params) {
      const had = applyParams(params);
      if (had) load();
      if (id === "new") showForm(params);
      else if (id && /^\d+$/.test(id)) showDetail(+id);
      else if (sheet) { const s = sheet; sheet = null; sheetKey = null; s.close(false); }
    },
    destroy() { alive = false; if (sheet) { const s = sheet; sheet = null; s.close(false); } },
  };
}
