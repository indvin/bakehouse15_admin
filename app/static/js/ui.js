// Small UI toolkit: element builder, icons, formatting, drawer sheet, dialog, toast.

/* ---------- element builder (text is always set as text, never as HTML) ---------- */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "value") value = v;
    else if (k === "checked") el.checked = true;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  append(el, kids);
  if (value !== undefined) el.value = value; // after <option>s exist
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
}
let uidN = 0;
export const uid = (p = "id") => `${p}-${++uidN}`;

export function field(label, input, hint) {
  const id = uid("f");
  input.id = id;
  return h("div", { class: "field" }, h("label", { for: id }, label), input, hint ? h("div", { class: "hint" }, hint) : null);
}

/* ---------- icons (static strings only) ---------- */
const P = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  orders: '<path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1z"/><path d="M8 6H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-2"/><path d="M9 12h6M9 16h4"/>',
  inventory: '<path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  customers: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2.2.7 3.5 2.6 3.5 5.7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  logout: '<path d="M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4"/><path d="M15 8l4 4-4 4M19 12H9"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  cake: '<path d="M4 20h16M5 20v-6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v6"/><path d="M5 16c2 1.5 3 1.5 4.5 0s3-1.5 4.5 0 3 1.5 5 0"/><path d="M12 13V9M12 6.5c.8-.8.8-1.7 0-2.5-.8.8-.8 1.7 0 2.5z"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/>',
  chat: '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  truck: '<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/>',
  bag: '<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
};
export function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", "ic");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = P[name] || "";
  return s;
}
export const KIND_ICON = { birthday: "cake", anniversary: "heart", other: "star" };
export const KIND_LABEL = { birthday: "Birthday", anniversary: "Anniversary", other: "Special day" };

/* ---------- formatting ---------- */
const NUM = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
export const inr = (n) => "₹" + NUM.format(Number(n) || 0);
export function inrShort(n) {
  n = Number(n) || 0;
  if (n >= 100000) return "₹" + +(n / 100000).toFixed(1) + "L";
  if (n >= 1000) return "₹" + +(n / 1000).toFixed(1) + "k";
  return "₹" + Math.round(n);
}
export const qty = (n) => NUM.format(Number(n) || 0);
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const parseDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const fmtDate = (iso) => parseDate(iso).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
export const fmtDateLong = (iso) => parseDate(iso).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
export const localISO = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function relDays(n) {
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}
export function to12(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t || "");
  if (!m) return t || "";
  const H = +m[1];
  return `${H % 12 || 12}:${m[2]} ${H >= 12 ? "PM" : "AM"}`;
}
export function to24(t) {
  if (!t) return "";
  let m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (m) return `${m[1].padStart(2, "0")}:${m[2]}`;
  m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(t);
  if (!m) return "";
  let H = +m[1] % 12;
  if (m[3].toUpperCase() === "PM") H += 12;
  return `${String(H).padStart(2, "0")}:${m[2]}`;
}
export function fmtPhone(p) {
  const d = String(p || "");
  return d.length === 12 && d.startsWith("91") ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : d ? "+" + d : "";
}
export const waLink = (phone, text) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
export const firstName = (n) => String(n || "").trim().split(/\s+/)[0] || "there";
export function itemsSummary(items, max = 2) {
  const part = (i) => `${i.name}${i.size ? ` (${i.size})` : ""} ×${i.qty}`;
  const shown = items.slice(0, max).map(part).join(", ");
  return items.length > max ? `${shown} +${items.length - max} more` : shown;
}
export const debounce = (fn, ms = 250) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};

/* ---------- small components ---------- */
export const STATUS_LABEL = { new: "New", confirmed: "Confirmed", baking: "Baking", ready: "Ready", delivered: "Delivered", cancelled: "Cancelled" };
export const statusPill = (s) => h("span", { class: "pill", "data-s": s }, STATUS_LABEL[s] || s);
export const STOCK_LABEL = { ok: "In stock", low: "Low", out: "Out of stock" };
export const stockPill = (s) => h("span", { class: "pill", "data-s": s }, STOCK_LABEL[s] || s);
export const paidPill = (paid) => h("span", { class: "pill", "data-s": paid ? "paid" : "unpaid" }, paid ? "Paid" : "Unpaid");

export function level(item) {
  const max = Math.max(item.reorder_level * 2, item.quantity, 1);
  const fill = h("i");
  fill.style.width = Math.max(0, Math.min(100, (item.quantity / max) * 100)) + "%";
  const box = h("div", { class: "level", "data-s": item.status, "aria-hidden": "true" }, fill);
  if (item.reorder_level > 0) {
    const mark = h("b");
    mark.style.left = Math.min(100, (item.reorder_level / max) * 100) + "%";
    box.append(mark);
  }
  return box;
}

export function seg(options, value, onChange, label) {
  let current = value;
  const el = h("div", { class: "seg", role: "group", "aria-label": label || null });
  const btns = options.map(([v, text]) =>
    h("button", {
      type: "button",
      "aria-pressed": String(v === current),
      onclick: () => {
        current = v;
        sync();
        onChange && onChange(v);
      },
    }, text)
  );
  const sync = () => btns.forEach((b, i) => b.setAttribute("aria-pressed", String(options[i][0] === current)));
  el.append(...btns);
  return { el, get: () => current, set: (v) => { current = v; sync(); } };
}

export const loading = () => h("div", { class: "loading", role: "status" }, "Loading…");
export const errorBox = (msg, retry) =>
  h("div", { class: "errbox", role: "alert" }, h("span", null, msg), retry ? h("button", { class: "btn sm", type: "button", onclick: retry }, "Try again") : null);

/* ---------- toast ---------- */
export function toast(msg, kind = "ok") {
  const box = document.getElementById("toasts");
  const t = h("div", { class: "toast", "data-k": kind, role: kind === "error" ? "alert" : "status" }, msg);
  box.append(t);
  setTimeout(() => t.remove(), kind === "error" ? 6000 : 3200);
}

/* ---------- layers: drawer sheet and confirm dialog ---------- */
const layers = [];
function refreshLayers() {
  document.documentElement.classList.toggle("lock", layers.length > 0);
  const app = document.getElementById("app");
  if (app) app.inert = layers.length > 0;
  layers.forEach((l, i) => {
    const under = i !== layers.length - 1;
    l.panel.inert = under;
    l.back.inert = under;
  });
}
function removeLayer(layer) {
  const i = layers.indexOf(layer);
  if (i >= 0) layers.splice(i, 1);
  layer.back.remove();
  layer.panel.remove();
  refreshLayers();
}
document.addEventListener("keydown", (e) => {
  const top = layers[layers.length - 1];
  if (!top) return;
  if (e.key === "Escape") {
    e.preventDefault();
    top.esc();
  } else if (e.key === "Tab") {
    const f = [...top.panel.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
    if (!f.length) return e.preventDefault();
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || a === top.panel)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }
});

export function openSheet({ title = "", sub = null, onClose } = {}) {
  const opener = document.activeElement;
  const tid = uid("sheet");
  const titleEl = h("h2", { class: "sheet-title", id: tid }, title);
  const subEl = h("div", { class: "sheet-sub" }, sub);
  const body = h("div", { class: "sheet-body" });
  const foot = h("div", { class: "sheet-foot", hidden: true });
  const back = h("div", { class: "sheet-back", onclick: () => s.close(true) });
  const panel = h("section", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": tid, tabindex: "-1" },
    h("header", { class: "sheet-head" },
      h("div", { class: "sheet-titles" }, titleEl, subEl),
      h("button", { class: "btn ghost icon", type: "button", "aria-label": "Close", onclick: () => s.close(true) }, icon("close"))),
    body, foot);
  let closed = false;
  const layer = { panel, back, esc: () => s.close(true) };
  const s = {
    panel, body, foot,
    setTitle(t, subNode) {
      titleEl.textContent = t;
      subEl.replaceChildren(...(subNode ? [].concat(subNode) : []));
    },
    setBody(...n) {
      body.replaceChildren(...n.flat(Infinity).filter(Boolean));
      body.scrollTop = 0;
    },
    setFoot(...n) {
      const nodes = n.flat(Infinity).filter(Boolean);
      foot.replaceChildren(...nodes);
      foot.hidden = !nodes.length;
    },
    close(fromUser = false) {
      if (closed) return;
      closed = true;
      removeLayer(layer);
      if (opener && opener.isConnected && fromUser) opener.focus();
      onClose && onClose(fromUser);
    },
  };
  layers.push(layer);
  document.body.append(back, panel);
  refreshLayers();
  panel.focus();
  return s;
}

export function confirmBox({ title, message, confirm = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    const opener = document.activeElement;
    const a = uid("dlg"), b = uid("dlg");
    let layer;
    const done = (v) => {
      removeLayer(layer);
      if (opener && opener.isConnected) opener.focus();
      resolve(v);
    };
    const back = h("div", { class: "sheet-back", onclick: () => done(false) });
    const yes = h("button", { class: `btn ${danger ? "danger" : "primary"}`, type: "button", onclick: () => done(true) }, confirm);
    const panel = h("div", { class: "dialog", role: "alertdialog", "aria-modal": "true", "aria-labelledby": a, "aria-describedby": b, tabindex: "-1" },
      h("h2", { class: "dialog-title", id: a }, title),
      h("p", { class: "muted", id: b }, message),
      h("div", { class: "dialog-actions" }, h("button", { class: "btn", type: "button", onclick: () => done(false) }, "Cancel"), yes));
    layer = { panel, back, esc: () => done(false) };
    layers.push(layer);
    document.body.append(back, panel);
    refreshLayers();
    panel.focus();
  });
}
