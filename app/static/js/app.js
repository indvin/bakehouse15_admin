import { get, post } from "./api.js";
import { h, icon, field, toast } from "./ui.js";
import { createDashboard } from "./views/dashboard.js";
import { createOrders } from "./views/orders.js";
import { createInventory } from "./views/inventory.js";
import { createCustomers } from "./views/customers.js";

const root = document.getElementById("app");
const NAV = [
  ["dashboard", "Dashboard", "dashboard"],
  ["orders", "Orders", "orders"],
  ["inventory", "Inventory", "inventory"],
  ["customers", "Customers", "customers"],
];
const VIEWS = { dashboard: createDashboard, orders: createOrders, inventory: createInventory, customers: createCustomers };
let shopName = "Bake House 15";
let current = null;
let mainEl = null;

/* ---------- theme ---------- */
function isDark() {
  const t = document.documentElement.getAttribute("data-theme");
  return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
}
function toggleTheme() {
  const next = isDark() ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem("bh15-admin-theme", next); } catch { /* private mode */ }
  document.querySelectorAll("[data-theme-btn]").forEach(paintThemeBtn);
}
function paintThemeBtn(btn) {
  const dark = isDark();
  btn.replaceChildren(icon(dark ? "sun" : "moon"), ...(btn.dataset.label ? [dark ? "Light mode" : "Dark mode"] : []));
  btn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
}

/* ---------- login ---------- */
function showLogin(message) {
  current && current.view.destroy();
  current = null;
  const err = h("div", { class: "form-error", role: "alert", hidden: !message }, message || "");
  const pw = h("input", { class: "input", type: "password", required: true, autocomplete: "current-password", maxlength: 200 });
  const btn = h("button", { class: "btn primary full", type: "submit" }, "Sign in");
  const form = h("form", { class: "login-card" },
    h("div", { class: "brand" }, h("span", { class: "mark" }, "15"), h("div", null, h("h1", null, shopName), h("div", { class: "brand-sub" }, "Back-office"))),
    err, field("Password", pw), btn);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true;
    btn.disabled = true;
    try {
      await post("/api/auth/login", { password: pw.value });
      start();
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false; btn.disabled = false; pw.select();
    }
  });
  root.replaceChildren(h("main", { class: "login" }, form));
  pw.focus();
}

/* ---------- shell ---------- */
const badges = {};
function navLink(key, label, ic, cls) {
  const a = h("a", { href: `#/${key}`, "data-view": key }, icon(ic), h("span", null, label));
  const b = h("span", { class: "badge", hidden: true, "data-badge": key });
  a.append(b);
  return a;
}
function themeBtn(label) {
  const b = h("button", { type: "button", "data-theme-btn": "", "data-label": label ? "1" : null, onclick: toggleTheme });
  paintThemeBtn(b);
  return b;
}
async function signOut() {
  try { await post("/api/auth/logout"); } catch { /* already out */ }
  showLogin();
}
function renderShell() {
  mainEl = h("main", { class: "main", id: "main", tabindex: "-1" });
  const logoutTop = h("button", { class: "btn ghost icon", type: "button", "aria-label": "Sign out", onclick: signOut }, icon("logout"));
  const themeTop = themeBtn(false);
  themeTop.className = "btn ghost icon";
  root.replaceChildren(
    h("div", { class: "app" },
      h("aside", { class: "side" },
        h("div", { class: "brand" }, h("span", { class: "mark" }, "15"), h("div", null, h("div", { class: "brand-name" }, shopName), h("div", { class: "brand-sub" }, "Back-office"))),
        h("nav", { "aria-label": "Main" }, NAV.map(([k, l, i]) => navLink(k, l, i))),
        h("div", { class: "spacer" }),
        h("div", { class: "foot" }, themeBtn(true), h("button", { type: "button", onclick: signOut }, icon("logout"), "Sign out"))),
      h("div", null,
        h("header", { class: "topbar" }, h("span", { class: "mark" }, "15"), h("span", { class: "brand-name" }, shopName), themeTop, logoutTop),
        mainEl),
      h("nav", { class: "tabbar", "aria-label": "Main" }, NAV.map(([k, l, i]) => navLink(k, l, i)))));
}

async function refreshBadges() {
  try {
    const [c, s] = await Promise.all([get("/api/orders/counts"), get("/api/inventory/summary")]);
    const set = (key, n, tone) => document.querySelectorAll(`[data-badge="${key}"]`).forEach((b) => {
      b.hidden = !n; b.textContent = n; b.dataset.tone = tone || "";
      const a = b.parentElement; a.setAttribute("aria-label", n ? `${a.querySelector("span").textContent}, ${n} need attention` : a.querySelector("span").textContent);
    });
    set("orders", c.open);
    set("inventory", s.low + s.out, "bad");
  } catch { /* badges are optional */ }
}

/* ---------- routing ---------- */
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query] = raw.split("?");
  const [name, id] = path.split("/");
  return { name: VIEWS[name] ? name : "dashboard", id: id || "", params: Object.fromEntries(new URLSearchParams(query || "")) };
}
function route() {
  if (!mainEl) return;
  const { name, id, params } = parseHash();
  if (!current || current.name !== name) {
    current && current.view.destroy();
    mainEl.replaceChildren();
    current = { name, view: VIEWS[name](mainEl, { changed: refreshBadges }) };
    window.scrollTo(0, 0);
    const label = NAV.find((n) => n[0] === name)[1];
    document.title = `${label} · ${shopName}`;
  }
  document.querySelectorAll("[data-view]").forEach((a) => (a.dataset.view === name ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  current.view.show(id, params);
}
window.addEventListener("hashchange", route);
window.addEventListener("bh:unauth", () => { if (mainEl) { mainEl = null; showLogin("Your session ended. Please sign in again."); } });

async function start() {
  try {
    const me = await get("/api/auth/me");
    shopName = me.shop || shopName;
    if (!me.authenticated) return showLogin();
  } catch (e) {
    root.replaceChildren(h("p", { class: "boot" }, e.message));
    return;
  }
  current && current.view.destroy();
  current = null;
  renderShell();
  if (!location.hash) history.replaceState(null, "", "#/dashboard");
  route();
  refreshBadges();
}
start();
