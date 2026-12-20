import { get, post, patch, del, qs } from "../api.js";
import {
  h, icon, field, seg, inr, qty, fmtDate, level, stockPill, loading, errorBox, toast, openSheet, confirmBox, debounce,
} from "../ui.js";

const REASON = { purchase: "Stock added", used: "Used", waste: "Wasted", adjustment: "Adjusted", count: "Counted", opening: "Opening stock" };
const UNITS = ["kg", "g", "L", "ml", "pcs", "dozen", "pack"];

export function createInventory(root, { changed }) {
  let alive = true, seq = 0, sheet = null, sheetKey = null, summary = null;
  const state = { q: "", category: "", status: "" };

  const searchIn = h("input", { class: "input", type: "search", placeholder: "Search items", "aria-label": "Search items", autocomplete: "off" });
  const catSel = h("select", { class: "input", "aria-label": "Category" }, h("option", { value: "" }, "All categories"));
  const chipsEl = h("div", { class: "chips", role: "group", "aria-label": "Filter by stock level" });
  const tilesEl = h("div", { class: "tiles" });
  const listEl = h("div");
  const page = h("div", { class: "page" },
    h("div", { class: "page-head" },
      h("h1", null, "Inventory"),
      h("div", { class: "page-actions" },
        h("a", { class: "btn", href: "/api/inventory/export.csv" }, icon("download"), "Export CSV"),
        h("a", { class: "btn primary", href: "#/inventory/new" }, icon("plus"), "Add item"))),
    tilesEl, chipsEl,
    h("div", { class: "toolbar" }, h("div", { class: "search" }, icon("search"), searchIn), catSel),
    listEl);
  root.append(page);
  searchIn.addEventListener("input", debounce(() => { state.q = searchIn.value.trim(); load(); }));
  catSel.addEventListener("change", () => { state.category = catSel.value; load(); });

  function sync() { searchIn.value = state.q; catSel.value = state.category; }
  function applyParams(p = {}) {
    if (!["status", "category", "q"].some((k) => k in p)) return false;
    Object.assign(state, { status: ["ok", "low", "out", "attention"].includes(p.status) ? p.status : "", category: p.category || "", q: p.q || "" });
    sync();
    return true;
  }

  function tile(label, value, sub, tone) {
    return h("div", { class: "kpi" }, h("span", { class: "l" }, label), h("span", { class: "v" }, value), h("span", { class: "s", "data-tone": tone || null }, sub));
  }
  function renderSummary(s) {
    summary = s;
    tilesEl.replaceChildren(
      tile("Items tracked", s.total_items, `${s.categories.length} categories`),
      tile("Low stock", s.low, "at or below reorder level", s.low ? "warn" : null),
      tile("Out of stock", s.out, s.out ? "restock before baking" : "none", s.out ? "bad" : null),
      tile("Stock value", inr(s.stock_value), "at cost price"));
    const cur = catSel.value;
    catSel.replaceChildren(h("option", { value: "" }, "All categories"), ...s.categories.map((c) => h("option", { value: c.category }, `${c.category} (${c.items})`)));
    catSel.value = state.category || cur;
    const defs = [["", "All", s.total_items], ["attention", "Needs restock", s.low + s.out], ["out", "Out of stock", s.out]];
    chipsEl.replaceChildren(...defs.map(([k, label, n]) =>
      h("button", { class: "chip", type: "button", "aria-pressed": String(state.status === k), onclick: () => { state.status = k; load(); } }, label, h("span", { class: "n" }, n))));
  }

  function card(i) {
    return h("article", { class: "card hover icard" },
      h("div", { class: "card-top" }, h("span", { class: "tag" }, i.supplier || i.category), stockPill(i.status)),
      h("h3", null, h("a", { class: "stretch", href: `#/inventory/${i.id}` }, i.name)),
      h("div", { class: "qty-big" }, qty(i.quantity), h("small", null, i.unit)),
      level(i),
      h("div", { class: "meta" }, h("span", null, i.reorder_level ? `Reorder at ${qty(i.reorder_level)} ${i.unit}` : "No reorder level"), h("span", null, `Value ${inr(i.value)}`)),
      h("div", { class: "card-foot" },
        h("button", { class: "btn sm above", type: "button", onclick: () => openMovement(i, "purchase") }, icon("plus"), "Add stock"),
        h("button", { class: "btn sm above", type: "button", onclick: () => openMovement(i, "used") }, icon("minus"), "Use")));
  }

  function renderList(items) {
    if (!items.length) {
      const filtered = state.q || state.category || state.status;
      listEl.replaceChildren(h("div", { class: "empty" },
        h("p", null, filtered ? "No items match these filters." : "No items yet. Add the ingredients and packaging you buy."),
        filtered
          ? h("button", { class: "btn", type: "button", onclick: () => { Object.assign(state, { q: "", category: "", status: "" }); sync(); load(); } }, "Clear filters")
          : h("a", { class: "btn primary", href: "#/inventory/new" }, icon("plus"), "Add first item")));
      return;
    }
    const grid = h("div", { class: "cards" });
    let last = null;
    for (const i of [...items].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))) {
      if (i.category !== last) { grid.append(h("h2", { class: "group-h" }, i.category)); last = i.category; }
      grid.append(card(i));
    }
    listEl.replaceChildren(grid);
  }

  async function load() {
    const my = ++seq;
    if (!listEl.firstChild) listEl.replaceChildren(loading());
    try {
      const [res, sum] = await Promise.all([get("/api/inventory?" + qs(state)), get("/api/inventory/summary")]);
      if (!alive || my !== seq) return;
      renderSummary(sum);
      renderList(res.items);
    } catch (e) {
      if (alive && my === seq) listEl.replaceChildren(errorBox(e.message, load));
    }
  }

  /* ---------- sheets ---------- */
  function openFor(key, build) {
    if (sheet && sheetKey === key) return sheet;
    if (sheet) { const s = sheet; sheet = null; s.close(false); }
    sheetKey = key;
    const s = openSheet({ onClose: (fromUser) => { if (sheet === s) { sheet = null; sheetKey = null; } if (fromUser) location.hash = "#/inventory"; } });
    sheet = s;
    build(s);
    return s;
  }
  const after = () => { changed(); load(); };

  async function showDetail(id) {
    const s = openFor("i" + id, (s) => s.setBody(loading()));
    await renderDetail(s, id);
  }

  async function renderDetail(s, id) {
    try {
      const i = await get(`/api/inventory/${id}`);
      if (sheet !== s) return;
      s.setTitle(i.name, [stockPill(i.status), h("span", { class: "pill plain" }, i.category)]);
      s.setBody(
        h("div", { class: "sec" },
          h("div", { class: "qty-big" }, qty(i.quantity), h("small", null, i.unit)), level(i),
          h("dl", { class: "kv" },
            h("dt", null, "Reorder at"), h("dd", null, i.reorder_level ? `${qty(i.reorder_level)} ${i.unit}` : "Not set"),
            h("dt", null, "Cost"), h("dd", null, `${inr(i.cost_per_unit)} per ${i.unit}`),
            h("dt", null, "Stock value"), h("dd", null, inr(i.value)),
            h("dt", null, "Supplier"), h("dd", null, i.supplier || "—")),
          h("div", { class: "links" },
            h("button", { class: "btn sm primary", type: "button", onclick: () => openMovement(i, "purchase", () => renderDetail(s, id)) }, icon("plus"), "Add stock"),
            h("button", { class: "btn sm", type: "button", onclick: () => openMovement(i, "used", () => renderDetail(s, id)) }, icon("minus"), "Use"),
            h("button", { class: "btn sm", type: "button", onclick: () => openMovement(i, "count", () => renderDetail(s, id)) }, "Count"))),
        i.notes ? h("div", { class: "sec" }, h("h3", null, "Notes"), h("div", { class: "notebox" }, i.notes)) : null,
        h("div", { class: "sec" }, h("h3", null, "History"),
          i.movements.length
            ? h("div", { class: "hist" }, i.movements.map((m) =>
                h("div", { class: "h" },
                  h("div", null, REASON[m.reason] || m.reason, m.note ? h("small", null, ` · ${m.note}`) : null, h("small", { style: "display:block" }, `${fmtDate(m.created_at.slice(0, 10))} · balance ${qty(m.balance_after)} ${i.unit}`)),
                  h("div", { class: "chg", "data-d": m.change > 0 ? "up" : "down" }, `${m.change > 0 ? "+" : "−"}${qty(Math.abs(m.change))}`))))
            : h("p", { class: "muted" }, "No movements yet.")));
      s.setFoot(
        h("button", { class: "btn danger grow", type: "button", onclick: async () => {
          if (!(await confirmBox({ title: `Delete ${i.name}?`, message: "The item and its history are removed. This cannot be undone.", confirm: "Delete item", danger: true }))) return;
          try { await del(`/api/inventory/${i.id}`); toast("Item deleted"); after(); s.close(true); } catch (e) { toast(e.message, "error"); }
        } }, icon("trash"), "Delete"),
        h("button", { class: "btn primary", type: "button", onclick: () => renderForm(s, i) }, icon("edit"), "Edit item"));
    } catch (e) {
      toast(e.message, "error");
      if (sheet === s) { sheet = null; sheetKey = null; s.close(false); location.hash = "#/inventory"; }
    }
  }

  function openMovement(item, kind, done) {
    const m = openSheet({ title: item.name });
    const labels = { purchase: "Add stock", used: "Use", waste: "Waste", count: "Count" };
    const kindSeg = seg(Object.entries(labels), kind, () => redraw(), "Movement type");
    const err = h("div", { class: "form-error", role: "alert", hidden: true });
    const amount = h("input", { class: "input", type: "number", min: 0, step: "any", inputmode: "decimal", required: true });
    const note = h("input", { class: "input", maxlength: 300, placeholder: "Optional, e.g. supplier bill, cake batch" });
    const cost = h("input", { class: "input", type: "number", min: 0, step: "any", inputmode: "decimal", value: item.cost_per_unit || "" });
    const costField = field(`Cost per ${item.unit} (₹)`, cost, "Updates the item's cost price.");
    const amountLabel = h("label", { for: "mv-amount" });
    amount.id = "mv-amount";
    const hint = h("div", { class: "hint" });
    function redraw() {
      const k = kindSeg.get();
      amountLabel.textContent = k === "count" ? `Counted quantity (${item.unit})` : `Quantity (${item.unit})`;
      costField.hidden = k !== "purchase";
      const now = `Now: ${qty(item.quantity)} ${item.unit}`;
      hint.textContent = k === "count" ? `${now}. Enter what is on the shelf; the difference is recorded.` : k === "purchase" ? now : `${now}. Cannot go below zero.`;
    }
    const form = h("form", { class: "form", id: "mv-form" },
      err, kindSeg.el,
      h("div", { class: "field" }, amountLabel, amount, hint),
      costField, field("Note", note));
    redraw();
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.hidden = true;
      const k = kindSeg.get(), v = Number(amount.value);
      const body = k === "count" ? { set_to: v, reason: "count" }
        : { change: k === "purchase" ? v : -v, reason: k };
      if (note.value.trim()) body.note = note.value.trim();
      if (k === "purchase" && cost.value !== "") body.cost_per_unit = Number(cost.value);
      save.disabled = true;
      try {
        const r = await post(`/api/inventory/${item.id}/movements`, body);
        toast(`${r.item.name}: ${qty(r.item.quantity)} ${r.item.unit} now`);
        m.close(false);
        after();
        done && done();
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false; save.disabled = false;
      }
    });
    const save = h("button", { class: "btn primary", type: "submit", form: "mv-form" }, "Save");
    m.setBody(form);
    m.setFoot(h("button", { class: "btn", type: "button", onclick: () => m.close(true) }, "Cancel"), save);
    amount.focus();
  }

  function renderForm(s, existing) {
    const isNew = !existing;
    s.setTitle(isNew ? "Add item" : `Edit ${existing.name}`, null);
    const o = existing || { name: "", category: "", unit: "kg", quantity: 0, reorder_level: "", cost_per_unit: "", supplier: "", notes: "" };
    const err = h("div", { class: "form-error", role: "alert", hidden: true });
    const name = h("input", { class: "input", required: true, maxlength: 120, value: o.name });
    const cat = h("input", { class: "input", required: true, maxlength: 60, list: "cat-list", value: o.category, placeholder: "e.g. Dairy, Dry goods, Packaging" });
    const cats = h("datalist", { id: "cat-list" }, (summary ? summary.categories : []).map((c) => h("option", { value: c.category })));
    const unit = h("input", { class: "input", required: true, maxlength: 20, list: "unit-list", value: o.unit });
    const units = h("datalist", { id: "unit-list" }, UNITS.map((u) => h("option", { value: u })));
    const opening = h("input", { class: "input", type: "number", min: 0, step: "any", inputmode: "decimal", value: o.quantity || "" });
    const reorder = h("input", { class: "input", type: "number", min: 0, step: "any", inputmode: "decimal", value: o.reorder_level || "" });
    const cost = h("input", { class: "input", type: "number", min: 0, step: "any", inputmode: "decimal", value: o.cost_per_unit || "" });
    const supplier = h("input", { class: "input", maxlength: 120, value: o.supplier });
    const notes = h("textarea", { class: "input", maxlength: 1000, value: o.notes });
    const form = h("form", { class: "form", id: "item-form" },
      err, field("Item name", name), cats, units,
      h("div", { class: "cols2 keep" }, field("Category", cat), field("Unit", unit)),
      isNew ? field("Opening stock", opening, "What you have right now. Later changes go through Add stock / Use.") : null,
      h("div", { class: "cols2 keep" }, field("Reorder level", reorder, "Alert at or below this."), field("Cost per unit (₹)", cost)),
      field("Supplier", supplier), field("Notes", notes));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.hidden = true;
      const body = {
        name: name.value.trim(), category: cat.value.trim(), unit: unit.value.trim(),
        reorder_level: Number(reorder.value) || 0, cost_per_unit: Number(cost.value) || 0,
        supplier: supplier.value.trim(), notes: notes.value.trim(),
      };
      if (isNew) body.quantity = Number(opening.value) || 0;
      save.disabled = true;
      try {
        const saved = isNew ? await post("/api/inventory", body) : await patch(`/api/inventory/${existing.id}`, body);
        toast(`${saved.name} saved`);
        after();
        if (isNew) location.hash = `#/inventory/${saved.id}`;
        else renderDetail(s, saved.id);
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false; save.disabled = false; s.body.scrollTop = 0;
      }
    });
    const save = h("button", { class: "btn primary", type: "submit", form: "item-form" }, isNew ? "Add item" : "Save changes");
    s.setBody(form);
    s.setFoot(h("button", { class: "btn", type: "button", onclick: () => (isNew ? s.close(true) : renderDetail(s, existing.id)) }, "Cancel"), save);
    name.focus();
  }

  load();
  return {
    show(id, params) {
      if (applyParams(params)) load();
      if (id === "new") { if (!(sheet && sheetKey === "new")) { const s = openFor("new", () => {}); renderForm(s, null); } }
      else if (id && /^\d+$/.test(id)) showDetail(+id);
      else if (sheet) { const s = sheet; sheet = null; sheetKey = null; s.close(false); }
    },
    destroy() { alive = false; if (sheet) { const s = sheet; sheet = null; s.close(false); } },
  };
}
