import { get, post, patch, del, qs } from "../api.js";
import {
  h, icon, field, seg, inr, fmtDate, fmtPhone, relDays, waLink, statusPill, loading, errorBox, toast, openSheet, confirmBox,
  debounce, KIND_ICON, KIND_LABEL, MONTHS, MONTHS_LONG, parseDate,
} from "../ui.js";
import { wishText, specialLine } from "./dashboard.js";

const chipLabel = (sd) => `${sd.label && sd.label.toLowerCase() !== KIND_LABEL[sd.kind].toLowerCase() ? sd.label : KIND_LABEL[sd.kind]} · ${relDays(sd.days_until).toLowerCase()}`;

export function createCustomers(root, { changed }) {
  let alive = true, seq = 0, sheet = null, sheetKey = null;
  const state = { tab: "all", q: "", days: 30 };

  const tabs = seg([["all", "All customers"], ["days", "Special days"]], "all", (v) => { state.tab = v; render(); }, "View");
  const searchIn = h("input", { class: "input", type: "search", placeholder: "Search name or phone", "aria-label": "Search customers", autocomplete: "off" });
  const daysSel = h("select", { class: "input", "aria-label": "Show special days within" },
    [[7, "Next 7 days"], [14, "Next 14 days"], [30, "Next 30 days"], [60, "Next 60 days"], [90, "Next 90 days"]].map(([v, t]) => h("option", { value: v }, t)));
  daysSel.value = "30";
  const searchBox = h("div", { class: "search" }, icon("search"), searchIn);
  const toolbar = h("div", { class: "toolbar" }, searchBox, daysSel);
  const listEl = h("div");
  const page = h("div", { class: "page" },
    h("div", { class: "page-head" },
      h("h1", null, "Customers"),
      h("div", { class: "page-actions" },
        h("a", { class: "btn", href: "/api/customers/export.csv" }, icon("download"), "Export CSV"),
        h("a", { class: "btn primary", href: "#/customers/new" }, icon("plus"), "Add customer"))),
    tabs.el, toolbar, listEl);
  root.append(page);
  searchIn.addEventListener("input", debounce(() => { state.q = searchIn.value.trim(); load(); }));
  daysSel.addEventListener("change", () => { state.days = +daysSel.value; load(); });

  function render() {
    searchBox.hidden = state.tab !== "all";
    daysSel.hidden = state.tab !== "days";
    tabs.set(state.tab);
    load();
  }

  /* ---------- lists ---------- */
  function customerCard(c) {
    return h("article", { class: "card hover ccard" },
      h("div", { class: "card-top" }, h("span", { class: "tag" }, fmtPhone(c.phone)), c.orders_count ? h("span", { class: "pill plain" }, `${c.orders_count} order${c.orders_count === 1 ? "" : "s"}`) : null),
      h("h3", null, h("a", { class: "stretch", href: `#/customers/${c.id}` }, c.name)),
      c.special_days.length
        ? h("div", { class: "sp-chips" }, c.special_days.slice(0, 3).map((sd) =>
            h("span", { class: "sp-chip", "data-soon": sd.days_until <= 7 ? "" : null }, icon(KIND_ICON[sd.kind]), chipLabel(sd))))
        : h("p", { class: "muted" }, "No special days saved"),
      h("div", { class: "meta" },
        h("span", null, c.orders_count ? `${inr(c.total_spent)} spent` : "No orders yet"),
        c.last_order ? h("span", null, `Last: ${fmtDate(c.last_order)}`) : null));
  }

  function dayCard(sd) {
    const dt = parseDate(sd.next_date);
    return h("article", { class: "card dcard" },
      h("div", { class: "datebox", "aria-hidden": "true" }, h("b", null, dt.getDate()), h("small", null, MONTHS[dt.getMonth()])),
      h("div", { style: "min-width:0" },
        h("h3", { style: "font-size:1.05rem;font-weight:700" }, h("a", { href: `#/customers/${sd.customer_id}` }, sd.customer_name)),
        h("div", { class: "meta" }, h("span", { "data-tone": sd.days_until <= 2 ? "warn" : null }, icon(KIND_ICON[sd.kind]), specialLine(sd)), h("span", null, relDays(sd.days_until)))),
      h("div", { class: "actions" },
        h("a", { class: "btn sm wa", href: waLink(sd.customer_phone, wishText(sd)), target: "_blank", rel: "noopener" }, icon("chat"), "Send wishes"),
        h("a", { class: "btn sm", href: `#/orders/new?customer=${sd.customer_id}` }, icon("cake"), "New order")));
  }

  async function load() {
    const my = ++seq;
    if (!listEl.firstChild) listEl.replaceChildren(loading());
    try {
      if (state.tab === "all") {
        const res = await get("/api/customers?" + qs({ q: state.q, limit: 1000 }));
        if (!alive || my !== seq) return;
        listEl.replaceChildren(res.items.length
          ? h("div", { class: "cards" }, res.items.map(customerCard))
          : h("div", { class: "empty" },
              h("p", null, state.q ? "No customers match your search." : "No customers yet. They are added automatically when you save an order, or add one here."),
              state.q ? null : h("a", { class: "btn primary", href: "#/customers/new" }, icon("plus"), "Add customer")));
      } else {
        const res = await get("/api/special-days/upcoming?" + qs({ days: state.days }));
        if (!alive || my !== seq) return;
        listEl.replaceChildren(res.items.length
          ? h("div", { class: "cards" }, res.items.map(dayCard))
          : h("div", { class: "empty" }, h("p", null, `No birthdays or anniversaries in the next ${state.days} days.`), h("p", { class: "hint" }, "Open a customer to save their dates.")));
      }
    } catch (e) {
      if (alive && my === seq) listEl.replaceChildren(errorBox(e.message, load));
    }
  }

  /* ---------- sheets ---------- */
  function openFor(key, build) {
    if (sheet && sheetKey === key) return sheet;
    if (sheet) { const s = sheet; sheet = null; s.close(false); }
    sheetKey = key;
    const s = openSheet({ onClose: (fromUser) => { if (sheet === s) { sheet = null; sheetKey = null; } if (fromUser) location.hash = "#/customers"; } });
    sheet = s;
    build(s);
    return s;
  }
  const after = () => { changed(); load(); };

  async function showDetail(id) {
    const s = openFor("c" + id, (s) => s.setBody(loading()));
    await renderDetail(s, id);
  }

  async function renderDetail(s, id) {
    try {
      const c = await get(`/api/customers/${id}`);
      if (sheet !== s) return;
      s.setTitle(c.name, [h("span", { class: "pill plain" }, `${c.orders_count} order${c.orders_count === 1 ? "" : "s"}`), c.orders_count ? h("span", { class: "pill plain" }, `${inr(c.total_spent)} spent`) : null]);
      const refresh = () => { renderDetail(s, id); after(); };

      const daysSec = h("div", { class: "sec" }, h("h3", null, "Birthdays and anniversaries"));
      const slot = h("div");
      const list = h("div");
      c.special_days.forEach((sd) => list.append(h("div", { class: "sd-row" },
        h("span", { class: "k" }, icon(KIND_ICON[sd.kind])),
        h("div", { style: "min-width:0" },
          h("div", { style: "font-weight:700" }, specialLine(sd)),
          h("div", { class: "hint" }, `${sd.day} ${MONTHS_LONG[sd.month - 1]}${sd.year ? " " + sd.year : ""} · ${relDays(sd.days_until).toLowerCase()}`)),
        h("div", { class: "links" },
          h("a", { class: "btn sm ghost icon wa", href: waLink(c.phone, wishText({ ...sd, customer_name: c.name })), target: "_blank", rel: "noopener", "aria-label": "Send wishes on WhatsApp" }, icon("chat")),
          h("button", { class: "btn sm ghost icon", type: "button", "aria-label": "Edit date", onclick: () => slot.replaceChildren(dayForm(c.id, sd, refresh, () => slot.replaceChildren())) }, icon("edit")),
          h("button", { class: "btn sm ghost icon", type: "button", "aria-label": "Remove date", onclick: async () => {
            if (!(await confirmBox({ title: "Remove this date?", message: specialLine(sd), confirm: "Remove", danger: true }))) return;
            try { await del(`/api/special-days/${sd.id}`); refresh(); } catch (e) { toast(e.message, "error"); }
          } }, icon("trash"))))));
      if (!c.special_days.length) list.append(h("p", { class: "muted" }, "None saved yet. Add a birthday or anniversary to get a reminder on the dashboard."));
      daysSec.append(list, slot, h("div", null, h("button", { class: "btn sm", type: "button", onclick: () => slot.replaceChildren(dayForm(c.id, null, refresh, () => slot.replaceChildren())) }, icon("plus"), "Add a date")));

      s.setBody(
        h("div", { class: "sec" }, h("h3", null, "Contact"),
          h("dl", { class: "kv" },
            h("dt", null, "Phone"), h("dd", null, fmtPhone(c.phone)),
            c.email ? [h("dt", null, "Email"), h("dd", null, c.email)] : null,
            c.address ? [h("dt", null, "Address"), h("dd", null, c.address)] : null),
          h("div", { class: "links" },
            h("a", { class: "btn sm", href: `tel:+${c.phone}` }, icon("phone"), "Call"),
            h("a", { class: "btn sm wa", href: waLink(c.phone, `Hi ${c.name.split(" ")[0]}, this is Bake House 15.`), target: "_blank", rel: "noopener" }, icon("chat"), "WhatsApp"),
            h("a", { class: "btn sm primary", href: `#/orders/new?customer=${c.id}` }, icon("plus"), "New order"))),
        daysSec,
        c.notes ? h("div", { class: "sec" }, h("h3", null, "Notes"), h("div", { class: "notebox" }, c.notes)) : null,
        h("div", { class: "sec" }, h("h3", null, "Recent orders"),
          c.orders.length
            ? h("div", { class: "mini" }, c.orders.map((o) =>
                h("a", { href: `#/orders/${o.id}` },
                  h("span", null, `${o.number} · ${fmtDate(o.delivery_date)}`),
                  h("span", { class: "num-r" }, inr(o.total)),
                  h("small", null, o.items.map((i) => i.name).slice(0, 2).join(", ")), statusPill(o.status))))
            : h("p", { class: "muted" }, "No orders yet.")));
      s.setFoot(
        h("button", { class: "btn danger grow", type: "button", onclick: async () => {
          if (!(await confirmBox({ title: `Delete ${c.name}?`, message: "Their saved dates are removed. Past orders stay in your order list with the name and phone on them.", confirm: "Delete customer", danger: true }))) return;
          try { await del(`/api/customers/${c.id}`); toast("Customer deleted"); after(); s.close(true); } catch (e) { toast(e.message, "error"); }
        } }, icon("trash"), "Delete"),
        h("button", { class: "btn primary", type: "button", onclick: () => renderForm(s, c) }, icon("edit"), "Edit"));
    } catch (e) {
      toast(e.message, "error");
      if (sheet === s) { sheet = null; sheetKey = null; s.close(false); location.hash = "#/customers"; }
    }
  }

  function dayForm(customerId, sd, onSaved, onCancel) {
    const err = h("div", { class: "form-error", role: "alert", hidden: true });
    const kind = seg([["birthday", "Birthday"], ["anniversary", "Anniversary"], ["other", "Other"]], sd ? sd.kind : "birthday", null, "Kind");
    const label = h("input", { class: "input", maxlength: 80, value: sd ? sd.label : "", placeholder: "e.g. Daughter's birthday" });
    const day = h("input", { class: "input", type: "number", min: 1, max: 31, required: true, inputmode: "numeric", value: sd ? sd.day : "" });
    const month = h("select", { class: "input", value: sd ? sd.month : new Date().getMonth() + 1 }, MONTHS_LONG.map((m, i) => h("option", { value: i + 1 }, m)));
    const year = h("input", { class: "input", type: "number", min: 1900, max: 2100, inputmode: "numeric", value: sd && sd.year ? sd.year : "", placeholder: "Optional" });
    const form = h("form", { class: "sd-form" }, err, kind.el,
      field("Label (optional)", label),
      h("div", { class: "cols3" }, field("Day", day), field("Month", month), field("Year", year, "Gives the age")),
      h("div", { class: "links" },
        h("button", { class: "btn primary sm", type: "submit" }, sd ? "Save date" : "Add date"),
        h("button", { class: "btn sm", type: "button", onclick: onCancel }, "Cancel")));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.hidden = true;
      const body = { kind: kind.get(), label: label.value.trim(), day: +day.value, month: +month.value, year: year.value ? +year.value : null };
      try {
        if (sd) await patch(`/api/special-days/${sd.id}`, body);
        else await post(`/api/customers/${customerId}/special-days`, body);
        toast("Date saved");
        onSaved();
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false;
      }
    });
    return form;
  }

  function renderForm(s, existing) {
    const isNew = !existing;
    s.setTitle(isNew ? "Add customer" : `Edit ${existing.name}`, null);
    const o = existing ? { ...existing, phone: existing.phone.slice(-10) } : { name: "", phone: "", email: "", address: "", notes: "" };
    const err = h("div", { class: "form-error", role: "alert", hidden: true });
    const name = h("input", { class: "input", required: true, maxlength: 120, autocomplete: "off", value: o.name });
    const phone = h("input", { class: "input", type: "tel", inputmode: "tel", required: true, maxlength: 20, autocomplete: "off", value: o.phone, placeholder: "10-digit mobile number" });
    const email = h("input", { class: "input", type: "email", maxlength: 200, value: o.email });
    const addr = h("textarea", { class: "input", maxlength: 500, value: o.address });
    const notes = h("textarea", { class: "input", maxlength: 2000, value: o.notes, placeholder: "Allergies, favourite flavours, delivery gate code…" });
    const form = h("form", { class: "form", id: "cust-form" }, err,
      field("Name", name), field("Phone", phone, "Used for WhatsApp. Indian numbers are saved as +91."),
      field("Email (optional)", email), field("Address", addr), field("Notes", notes));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.hidden = true;
      const body = { name: name.value.trim(), phone: phone.value.trim(), email: email.value.trim(), address: addr.value.trim(), notes: notes.value.trim() };
      save.disabled = true;
      try {
        const saved = isNew ? await post("/api/customers", body) : await patch(`/api/customers/${existing.id}`, body);
        toast(`${saved.name} saved`);
        after();
        if (isNew) location.hash = `#/customers/${saved.id}`;
        else renderDetail(s, saved.id);
      } catch (ex) {
        err.textContent = ex.message; err.hidden = false; save.disabled = false; s.body.scrollTop = 0;
      }
    });
    const save = h("button", { class: "btn primary", type: "submit", form: "cust-form" }, isNew ? "Add customer" : "Save changes");
    s.setBody(form);
    s.setFoot(h("button", { class: "btn", type: "button", onclick: () => (isNew ? s.close(true) : renderDetail(s, existing.id)) }, "Cancel"), save);
    name.focus();
  }

  render();
  return {
    show(id, params = {}) {
      if (params.tab && params.tab !== state.tab && (params.tab === "days" || params.tab === "all")) { state.tab = params.tab; render(); }
      if (id === "new") { if (!(sheet && sheetKey === "new")) { const s = openFor("new", () => {}); renderForm(s, null); } }
      else if (id && /^\d+$/.test(id)) showDetail(+id);
      else if (sheet) { const s = sheet; sheet = null; sheetKey = null; s.close(false); }
    },
    destroy() { alive = false; if (sheet) { const s = sheet; sheet = null; s.close(false); } },
  };
}
