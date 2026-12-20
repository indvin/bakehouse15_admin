import { get } from "../api.js";
import {
  h, icon, inr, inrShort, qty, fmtDate, fmtDateLong, parseDate, to12, relDays, itemsSummary, level,
  statusPill, stockPill, paidPill, loading, errorBox, waLink, firstName, KIND_ICON, KIND_LABEL, MONTHS,
} from "../ui.js";

export function wishText(sd, shop = "Bake House 15") {
  const n = firstName(sd.customer_name);
  if (sd.kind === "birthday")
    return `Happy Birthday, ${n}! 🎂 Wishing you a day full of joy and something sweet. Order a celebration cake from ${shop} and make it extra special.`;
  if (sd.kind === "anniversary")
    return `Happy Anniversary, ${n}! 💐 Wishing you many more happy years together. ${shop} would love to bake something for your celebration.`;
  return `Hi ${n}, warm wishes from ${shop}! Let us know if you'd like a cake for the occasion.`;
}

export function specialLine(sd) {
  const kind = KIND_LABEL[sd.kind];
  const extra = sd.kind === "birthday" && sd.years ? `turning ${sd.years}` : sd.kind === "anniversary" && sd.years ? `${sd.years} years` : "";
  return [sd.label && sd.label.toLowerCase() !== kind.toLowerCase() ? sd.label : kind, extra].filter(Boolean).join(" · ");
}

export function createDashboard(root) {
  let alive = true;
  const page = h("div", { class: "page" });
  root.append(page);

  async function load() {
    page.replaceChildren(loading());
    try {
      const d = await get("/api/dashboard");
      if (alive) render(d);
    } catch (e) {
      if (alive) page.replaceChildren(errorBox(e.message, load));
    }
  }

  function kpi(href, label, value, sub, tone) {
    return h("a", { class: "kpi", href },
      h("span", { class: "l" }, label),
      h("span", { class: "v" }, value),
      h("span", { class: "s", "data-tone": tone || null }, sub));
  }

  function deliveries(d) {
    const card = h("section", { class: "card c-deliv", "aria-labelledby": "h-deliv" },
      h("div", { class: "card-head" }, h("h2", { id: "h-deliv" }, "Deliveries and pickups · next 7 days"), h("a", { href: "#/orders" }, "All orders")));
    if (!d.deliveries.length) {
      card.append(h("p", { class: "muted" }, "Nothing is due in the next 7 days."));
      return card;
    }
    const groups = [];
    for (const o of d.deliveries) {
      const label = o.overdue ? "Overdue" : o.days_until === 0 ? "Today" : o.days_until === 1 ? "Tomorrow" : fmtDate(o.delivery_date);
      let g = groups[groups.length - 1];
      if (!g || g.label !== label) groups.push((g = { label, tone: o.overdue ? "bad" : null, rows: [] }));
      g.rows.push(o);
    }
    for (const g of groups) {
      card.append(h("div", { class: "dgroup" },
        h("h3", { "data-tone": g.tone }, g.label),
        g.rows.map((o) =>
          h("a", { class: "drow", href: `#/orders/${o.id}` },
            h("span", { class: "t" }, to12(o.delivery_time) || "Any time"),
            h("span", { class: "w" }, h("strong", null, o.customer_name), h("span", null, itemsSummary(o.items, 2))),
            h("span", { class: "r" }, statusPill(o.status), h("span", null, inr(o.total), o.paid ? "" : " · due"))))));
    }
    return card;
  }

  function pipeline(d) {
    const open = ["new", "confirmed", "baking", "ready"];
    const total = open.reduce((n, s) => n + d.pipeline[s], 0);
    const bar = h("div", { class: "pipe-bar", "aria-hidden": "true" });
    for (const s of open) if (d.pipeline[s]) { const i = h("i", { "data-s": s }); i.style.flexGrow = d.pipeline[s]; bar.append(i); }
    const label = { new: "New", confirmed: "Confirmed", baking: "Baking", ready: "Ready" };
    return h("section", { class: "card c-pipe", "aria-labelledby": "h-pipe" },
      h("div", { class: "card-head" }, h("h2", { id: "h-pipe" }, "Order pipeline"), h("span", { class: "muted" }, `${total} open`)),
      total ? bar : null,
      h("div", { class: "plist" },
        open.map((s) => h("a", { href: `#/orders?status=${s}` }, statusPill(s), h("strong", null, d.pipeline[s]))),
        h("a", { href: "#/orders?status=delivered" }, statusPill("delivered"), h("strong", null, d.pipeline.delivered))),
      h("span", { class: "sr" }, open.map((s) => `${label[s]} ${d.pipeline[s]}`).join(", ")));
  }

  function lowStock(d) {
    const card = h("section", { class: "card c-stock", "aria-labelledby": "h-stock" },
      h("div", { class: "card-head" }, h("h2", { id: "h-stock" }, "Needs restocking"), h("a", { href: "#/inventory?status=attention" }, "Inventory")));
    if (!d.low_stock.length) card.append(h("p", { class: "muted" }, "Every item is above its reorder level."));
    for (const i of d.low_stock)
      card.append(h("a", { class: "srow", href: `#/inventory/${i.id}` },
        h("span", null, h("span", { class: "nm", style: "display:block" }, i.name), h("span", { class: "sub" }, `${qty(i.quantity)} ${i.unit} left · reorder at ${qty(i.reorder_level)}`)),
        stockPill(i.status), level(i)));
    return card;
  }

  function specials(d) {
    const card = h("section", { class: "card c-days", "aria-labelledby": "h-days" },
      h("div", { class: "card-head" }, h("h2", { id: "h-days" }, "Birthdays and anniversaries"), h("a", { href: "#/customers?tab=days" }, "See all")));
    if (!d.special_days.length) card.append(h("p", { class: "muted" }, "No special days in the next 14 days."));
    for (const sd of d.special_days)
      card.append(h("div", { class: "spec" },
        h("span", { class: "k" }, icon(KIND_ICON[sd.kind])),
        h("div", { style: "min-width:0" }, h("div", { class: "nm" }, sd.customer_name), h("div", { class: "sub" }, specialLine(sd))),
        h("div", { style: "display:grid;justify-items:end;gap:.2rem" },
          h("span", { class: "when", "data-soon": sd.days_until <= 2 ? "" : null }, relDays(sd.days_until)),
          h("a", { class: "btn sm wa", href: waLink(sd.customer_phone, wishText(sd)), target: "_blank", rel: "noopener", "aria-label": `Send wishes to ${sd.customer_name} on WhatsApp` }, icon("chat"), "Wish"))));
    return card;
  }

  function chart(d) {
    const max = Math.max(...d.sales.map((s) => s.total), 1);
    const step = max <= 2000 ? 500 : max <= 5000 ? 1000 : max <= 10000 ? 2500 : 5000;
    const top = Math.ceil(max / step) * step;
    const plot = h("div", { class: "chart-plot" });
    const grid = h("div", { class: "chart-grid", "aria-hidden": "true" });
    for (const f of [1, 0.5]) {
      const line = h("span", null, h("em", null, inrShort(top * f)));
      line.style.top = (1 - f) * 100 + "%";
      grid.append(line);
    }
    plot.append(grid);
    const xs = h("div", { class: "chart-x", "aria-hidden": "true" });
    d.sales.forEach((s, idx) => {
      const kind = s.is_today ? "today" : idx < 7 ? "past" : "future";
      const bar = h("span", { class: "bar", "data-k": kind, "data-zero": s.total ? null : "" });
      if (s.total) bar.style.height = (s.total / top) * 100 + "%";
      plot.append(h("div", { class: "bar-col", title: `${fmtDate(s.date)}: ${inr(s.total)} (${s.orders} orders)` }, bar));
      const dt = parseDate(s.date);
      xs.append(h("span", { "data-today": s.is_today ? "" : null }, dt.toLocaleDateString("en-IN", { weekday: "narrow" }), h("br"), dt.getDate()));
    });
    const sum = (a, b) => d.sales.slice(a, b).reduce((n, s) => n + s.total, 0);
    const swatch = (c) => { const i = h("i"); i.style.background = c; return i; };
    return h("section", { class: "card c-chart", "aria-labelledby": "h-chart" },
      h("div", { class: "card-head" }, h("h2", { id: "h-chart" }, "Sales by delivery date"), h("span", { class: "muted" }, "excl. cancelled")),
      h("div", { class: "chart", role: "img", "aria-label": `Last 7 days ${inr(sum(0, 7))}, today ${inr(sum(7, 8))}, next 7 days ${inr(sum(8, 15))}` }, plot, xs),
      h("dl", { class: "chart-sum" },
        h("div", null, h("dt", null, swatch("var(--bar-past)"), "Last 7 days"), h("dd", null, inr(sum(0, 7)))),
        h("div", null, h("dt", null, swatch("var(--brand)"), "Today"), h("dd", null, inr(sum(7, 8)))),
        h("div", null, h("dt", null, swatch("var(--caramel)"), "Next 7 days"), h("dd", null, inr(sum(8, 15))))));
  }

  function render(d) {
    const k = d.kpis;
    page.replaceChildren(
      h("div", { class: "page-head" },
        h("div", null, h("h1", null, "Today"), h("p", { class: "sub" }, fmtDateLong(d.today))),
        h("div", { class: "page-actions" }, h("a", { class: "btn primary", href: "#/orders/new" }, icon("plus"), "New order"))),
      h("div", { class: "kpis" },
        kpi("#/orders", "Open orders", k.open_orders, k.overdue ? `${k.overdue} overdue` : "none overdue", k.overdue ? "bad" : null),
        kpi("#/orders?due=today", "Due today", k.due_today, k.due_today ? "check the list" : "nothing today"),
        kpi("#/orders?unpaid=1&scope=all", "To collect", inr(k.unpaid_amount), "unpaid orders", k.unpaid_amount ? "warn" : null),
        kpi("#/orders?scope=all", "Last 7 days", inr(k.week_sales), "by delivery date"),
        kpi("#/inventory?status=attention", "Stock alerts", k.low_stock + k.out_of_stock, `${k.out_of_stock} out · ${k.low_stock} low`, k.out_of_stock ? "bad" : k.low_stock ? "warn" : null),
        kpi("#/customers?tab=days", "Special days", k.special_days_soon, "in the next 7 days")),
      h("div", { class: "dash" },
        h("div", { class: "col" }, deliveries(d), chart(d)),
        h("div", { class: "col" }, specials(d), lowStock(d), pipeline(d))));
  }

  load();
  return { show() {}, destroy() { alive = false; } };
}
