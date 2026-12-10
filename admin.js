// Owner dashboard: login, Orders and Loyalty cards (step 7), QR code (step 8), Products (step 2) and Settings (step 1).
(function () {
  const $ = (id) => document.getElementById(id);
  const FIELDS = ["stamps_goal", "reward_text", "reward_text_ar", "whatsapp", "delivery_fee", "exchange_rate"];
  const MONEY_FIELDS = ["delivery_fee", "exchange_rate"];
  const ICONS = {
    up: '<path d="M6 15l6-6 6 6" />',
    down: '<path d="M6 9l6 6 6-6" />',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />',
    x: '<path d="M6 6l12 12M18 6L6 18" />'
  };

  let rate = 0; // LBP per $
  let data = { categories: [], products: [] };
  let filter = "all";
  let editing = null; // product being edited

  // ---------- helpers ----------
  async function api(action, body, params) {
    const r = await fetch("/api/admin?a=" + action + (params ? "&" + new URLSearchParams(params) : ""), {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin"
    });
    let out = {};
    try { out = await r.json(); } catch (e) {}
    if (!r.ok) {
      const err = new Error(out.error || "Something went wrong. Please try again.");
      err.status = r.status;
      if (r.status === 401) showLogin();
      throw err;
    }
    return out;
  }

  function show(el, text, isError) {
    el.textContent = text || "";
    el.classList.toggle("error", !!isError);
    el.hidden = !text;
  }

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids) if (k !== null && k !== undefined) e.append(k);
    return e;
  }

  function icon(name, label, opts) {
    const b = el("button", { type: "button", class: "iconbtn" + (opts && opts.bad ? " bad" : ""), "aria-label": label, title: label, disabled: opts && opts.disabled, onclick: opts && opts.onclick });
    b.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24">' + ICONS[name] + "</svg>";
    return b;
  }

  function sw(checked, label, onchange) {
    const input = el("input", { type: "checkbox", role: "switch", "aria-label": label, onchange });
    input.checked = !!checked;
    return el("label", { class: "switch" }, input, el("span", { "aria-hidden": "true" }));
  }

  const lbp = (n) => Number(n || 0).toLocaleString("en-US") + " LBP";
  const usd = (n) => (rate > 0 ? "$" + (Number(n || 0) / rate).toFixed(2) : "");
  const num = (s) => Number(String(s || "").replace(/[,\s]/g, "")) || 0;

  // Google Drive share link -> small picture we can show.
  function thumb(url) {
    if (!url) return "";
    const m = url.match(/drive\.google\.com\/file\/d\/([^/?]+)/) || url.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([^&#]+)/);
    return m ? "https://drive.google.com/thumbnail?id=" + m[1] + "&sz=w200" : url;
  }

  function confirmBox(title, text, yesLabel) {
    $("confirmTitle").textContent = title;
    $("confirmText").textContent = text;
    $("confirmYes").textContent = yesLabel || "Delete";
    $("confirmDialog").returnValue = "";
    $("confirmDialog").showModal();
    return new Promise((resolve) =>
      $("confirmDialog").addEventListener("close", () => resolve($("confirmDialog").returnValue === "yes"), { once: true })
    );
  }

  // ---------- login ----------
  function showLogin() {
    $("app").hidden = true;
    $("login").hidden = false;
    $("pin").value = "";
    $("pin").focus();
  }

  async function showApp() {
    const me = await api("me");
    document.querySelectorAll(".bizname").forEach((e) => (e.textContent = me.business_name || ""));
    document.title = "Owner dashboard · " + (me.business_name || "");
    if (me.logo_url) {
      document.querySelectorAll(".logo").forEach((e) => {
        e.textContent = "";
        e.appendChild(el("img", { src: me.logo_url, alt: "" }));
      });
    }
    $("login").hidden = true;
    $("app").hidden = false;
    refreshPending();
    await route();
  }

  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    show($("loginMsg"), "");
    try {
      await api("login", { pin: $("pin").value.trim() });
      await showApp();
    } catch (err) {
      show($("loginMsg"), err.message, true);
      $("login").hidden = false;
      $("pin").select();
    } finally {
      btn.disabled = false;
    }
  });

  $("logout").addEventListener("click", async () => {
    try { await api("logout", {}); } catch (e) {}
    showLogin();
  });

  // ---------- views ----------
  async function route() {
    if ($("app").hidden) return;
    const h = location.hash.replace(/^#/, "") || "orders";
    const [view, arg] = h.split("/");
    const NAV = { qr: "qr", product: "products", products: "products", settings: "settings", orders: "orders", cards: "cards", card: "cards" };
    const name = NAV[view] || "orders";
    document.querySelectorAll(".nav[data-view]").forEach((a) => {
      const on = a.dataset.view === name;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.querySelectorAll(".view").forEach((v) => (v.hidden = true));
    try {
      if (!rate) rate = Number((await api("settings")).settings.exchange_rate) || 0;
      if (view === "qr") {
        $("view-qr").hidden = false;
        await openQr();
      } else if (view === "settings") {
        $("settingsForm").hidden = false;
        await loadSettings();
      } else if (view === "product") {
        await loadProducts();
        openEditor(arg);
      } else if (view === "products") {
        $("view-products").hidden = false;
        await loadProducts();
        renderList();
      } else if (view === "cards") {
        $("view-cards").hidden = false;
        await loadCards(true);
      } else if (view === "card") {
        $("view-card").hidden = false;
        await openCard(arg);
      } else {
        $("view-orders").hidden = false;
        ordersStatus = ["pending", "approved", "rejected"].includes(arg) ? arg : "pending";
        await loadOrders(true);
      }
    } catch (err) {
      if (err.status !== 401) {
        const v = document.querySelector(".view:not([hidden])") || $("view-orders");
        v.hidden = false;
        const m = v.querySelector(".msg");
        if (m) show(m, err.message, true);
      }
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);

  // ---------- QR code (step 8) ----------
  // One QR per business. It opens /start on the card site, which shows the
  // menu and card buttons, or goes straight to the only part that is on.
  let qrUrl = "";
  let qrName = "qr";

  function httpsUrl(u) {
    const s = String(u || "").trim();
    return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s.replace(/\/+$/, "") : "";
  }

  async function openQr() {
    const me = await api("me");
    const base = httpsUrl(me.card_url) || location.origin;
    qrUrl = base + "/start";
    qrName = String(me.business_name || "business").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "business";
    const menu = me.menu_on !== false && !!httpsUrl(me.menu_url);
    const card = me.loyalty_on !== false;
    $("qrWhat").textContent =
      menu && card ? "The menu and the loyalty card are both on, so customers see two buttons: See the menu and My loyalty card."
      : menu ? "Only the menu is on, so the QR opens the menu directly."
      : card ? "Only the loyalty card is on, so the QR opens the loyalty card directly."
      : "The menu and the loyalty card are both off, so customers see a 'not available' message.";
    $("qrLink").value = qrUrl;
    $("qrOpen").href = qrUrl;
    const qr = qrcode(0, "M");
    qr.addData(qrUrl);
    qr.make();
    $("qrImg").innerHTML = qr.createSvgTag({ cellSize: 8, margin: 4, scalable: true });
    $("qrImg").dataset.url = qrUrl;
  }

  // A big PNG (black on white) that prints sharp on stickers and posters.
  function qrPng() {
    const qr = qrcode(0, "M");
    qr.addData(qrUrl);
    qr.make();
    const n = qr.getModuleCount(), cell = 32, margin = 4;
    const size = (n + margin * 2) * cell;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, size, size);
    g.fillStyle = "#000";
    for (let r = 0; r < n; r++)
      for (let k = 0; k < n; k++)
        if (qr.isDark(r, k)) g.fillRect((k + margin) * cell, (r + margin) * cell, cell, cell);
    return c;
  }

  $("qrDownload").addEventListener("click", () => {
    if (!qrUrl) return;
    qrPng().toBlob((blob) => {
      const a = el("a", { href: URL.createObjectURL(blob), download: qrName + "-qr.png" });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, "image/png");
  });
  $("qrPrint").addEventListener("click", () => window.print());

  // ---------- orders (step 7) ----------
  let ordersStatus = "pending";
  let ordersPage = 0;
  let ordersBusy = false;
  const when = (iso) =>
    iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Beirut", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Beirut", day: "numeric", month: "short", year: "numeric" }) : "");
  const usdAt = (n, r) => (Number(r) > 0 ? "$" + (Number(n || 0) / Number(r)).toFixed(2) : "");

  function setPending(n) {
    $("pendingBadge").textContent = n;
    $("pendingBadge").hidden = !n;
    $("pendingCount").textContent = n ? "(" + n + ")" : "";
  }

  async function loadOrders(reset) {
    if (reset) ordersPage = 0;
    document.querySelectorAll("[data-status]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.status === ordersStatus));
    show($("ordersMsg"), "");
    const d = await api("orders", null, { status: ordersStatus, page: ordersPage });
    setPending(d.pending);
    if (reset) $("orderList").textContent = "";
    d.orders.forEach((o) => $("orderList").append(orderCard(o)));
    if (!$("orderList").children.length)
      $("orderList").append(el("p", { class: "empty box", text: ordersStatus === "pending" ? "No orders waiting. New ones show up here." : "No " + ordersStatus + " orders yet." }));
    $("ordersMore").hidden = !d.more;
  }

  function orderCard(o) {
    const items = el("ul", { class: "oitems" });
    for (const i of o.items || []) {
      const extra = [i.flavor_name, (i.toppings || []).map((t) => "+ " + t.name).join(", ")].filter(Boolean).join(" ");
      items.append(el("li", {},
        el("span", { text: i.quantity + " × " + i.product_name }),
        extra ? el("small", { text: extra }) : null,
        el("b", { text: lbp(i.line_total) })));
    }
    const wa = "https://wa.me/" + String(o.phone).replace(/\D/g, "");
    const acts = el("div", { class: "oacts" });
    const status = el("p", { class: "ostatus" });
    if (o.status === "pending") {
      acts.append(
        el("button", { class: "btn", type: "button", text: "Approve", onclick: (e) => decide(o, "approve", e.target) }),
        el("button", { class: "btn ghost", type: "button", text: "Reject", onclick: (e) => decide(o, "reject", e.target) }));
    } else if (o.status === "approved") {
      status.textContent = "Approved " + when(o.decided_at) + " · " + (o.stamp_given ? "1 stamp given" : o.customer_id ? "no stamp (card was full)" : "no stamp (no card when ordered)");
    } else {
      status.textContent = "Rejected " + when(o.decided_at) + " · no stamp";
      acts.append(el("button", { class: "btn danger small", type: "button", text: "Delete", onclick: (e) => decide(o, "delete", e.target) }));
    }
    return el("article", { class: "ocard box", "data-id": o.id },
      el("div", { class: "ohead" },
        el("div", {},
          el("h2", { text: "#" + o.id + " · " + o.name }),
          el("div", { class: "muted small" }, el("span", { dir: "ltr", text: o.phone }), " · " + when(o.created_at)),
          el("span", { class: "tag " + (o.customer_id ? "yes" : ""), text: o.customer_id ? "Has a loyalty card" : "No card when ordered" })),
        el("div", { class: "contact" },
          el("a", { class: "btn ghost small", href: wa, target: "_blank", rel: "noopener", text: "WhatsApp" }),
          el("a", { class: "btn ghost small", href: "tel:+" + String(o.phone).replace(/\D/g, ""), text: "Call" }))),
      items,
      el("div", { class: "otot" },
        el("span", { text: "Subtotal " + lbp(o.subtotal) }),
        el("span", { text: "Delivery " + lbp(o.delivery_fee) }),
        el("b", { text: "Total " + lbp(o.total) + (usdAt(o.total, o.exchange_rate) ? " · " + usdAt(o.total, o.exchange_rate) : "") })),
      status.textContent ? status : null,
      acts.children.length ? acts : null);
  }

  async function decide(o, what, btn) {
    if (what === "reject" && !(await confirmBox("Reject order #" + o.id + "?", "No stamp is given. The order is kept under Rejected.", "Reject"))) return;
    if (what === "delete" && !(await confirmBox("Delete order #" + o.id + "?", "This removes the rejected order for good.", "Delete"))) return;
    const card = btn.closest(".ocard");
    card.querySelectorAll("button").forEach((b) => (b.disabled = true));
    ordersBusy = true;
    try {
      const r = await api("order-" + what, { id: o.id });
      let text = "Order #" + o.id + (what === "approve" ? " approved." : what === "reject" ? " rejected." : " deleted.");
      if (what === "approve")
        text += r.stamp_given ? " 1 stamp added (" + r.stamps + " of " + r.goal + ")." : r.has_card ? " No stamp: the card is already full." : " No stamp: no card when ordered.";
      card.remove();
      show($("ordersMsg"), text);
      if (!$("orderList").children.length) await loadOrders(true).then(() => show($("ordersMsg"), text));
      else refreshPending();
    } catch (err) {
      show($("ordersMsg"), err.message, true);
      card.querySelectorAll("button").forEach((b) => (b.disabled = false));
    } finally {
      ordersBusy = false;
    }
  }

  async function refreshPending() {
    try { setPending((await api("pending")).pending); } catch (e) {}
  }

  document.querySelectorAll("[data-status]").forEach((b) =>
    b.addEventListener("click", () => { location.hash = "orders/" + b.dataset.status; }));
  $("ordersRefresh").addEventListener("click", () => loadOrders(true).catch((e) => show($("ordersMsg"), e.message, true)));
  $("ordersMore").addEventListener("click", () => { ordersPage++; loadOrders(false).catch((e) => show($("ordersMsg"), e.message, true)); });

  // Every 30 seconds: update the badge, and the Pending list when it is open and idle.
  setInterval(() => {
    if ($("app").hidden || document.hidden || ordersBusy) return;
    if (!$("view-orders").hidden && ordersStatus === "pending" && ordersPage === 0 && !document.querySelector("dialog[open]"))
      loadOrders(true).catch(() => {});
    else refreshPending();
  }, 30000);

  // ---------- loyalty cards (step 7) ----------
  let cardsPage = 0;
  let cardsGoal = 9;
  let searchTimer = null;
  let currentCard = null;

  async function loadCards(reset) {
    if (reset) cardsPage = 0;
    show($("cardsMsg"), "");
    const d = await api("cards", null, { q: $("cardSearch").value.trim(), page: cardsPage });
    cardsGoal = d.goal;
    if (reset) $("cardRows").textContent = "";
    for (const c of d.cards) {
      const tr = el("tr", { class: "clickrow", tabindex: "0", onclick: () => (location.hash = "card/" + c.id),
        onkeydown: (e) => { if (e.key === "Enter") location.hash = "card/" + c.id; } },
        el("td", {}, el("b", { text: c.name })),
        el("td", { dir: "ltr", text: c.phone }),
        el("td", {}, el("span", { class: "pill" + (c.stamps >= d.goal ? " full" : ""), text: Math.min(c.stamps, d.goal) + " / " + d.goal })),
        el("td", { class: "muted", text: day(c.created_at) }));
      $("cardRows").append(tr);
    }
    if (!$("cardRows").children.length)
      $("cardRows").append(el("tr", {}, el("td", { colspan: "4", class: "empty", text: $("cardSearch").value.trim() ? "No card matches." : "No cards yet." })));
    $("cardsMore").hidden = !d.more;
  }
  $("cardSearch").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadCards(true).catch((e) => show($("cardsMsg"), e.message, true)), 250);
  });
  $("cardsMore").addEventListener("click", () => { cardsPage++; loadCards(false).catch((e) => show($("cardsMsg"), e.message, true)); });

  const SOURCE = { order: "Order", staff: "Staff", owner: "You" };
  function renderCardView(d, note) {
    currentCard = d.card;
    const c = d.card, g = d.goal, s = Math.min(c.stamps, g);
    $("cardName").textContent = c.name;
    $("cardPhone").textContent = c.phone;
    $("cardMade").textContent = "Card made " + day(c.created_at);
    $("cardStamps").textContent = s;
    $("cardGoal").textContent = " / " + g;
    $("cardDots").textContent = "";
    for (let i = 0; i < g; i++) $("cardDots").append(el("span", { class: i < s ? "on" : "" }));
    $("cardMinus").disabled = s <= 0;
    $("cardPlus").disabled = s >= g;
    $("cardReset").disabled = s <= 0;
    $("cardHistory").textContent = "";
    for (const e of d.events) {
      const what = e.change === "reset" ? "Card reset to 0" : (e.amount > 0 ? "+" : "") + e.amount + " stamp";
      const by = SOURCE[e.source] || e.source;
      $("cardHistory").append(el("li", {},
        el("span", { text: what + " · " + by + (e.order_id ? " (order #" + e.order_id + ")" : "") }),
        el("span", { class: "muted small", text: when(e.created_at) + " · now " + e.stamps_after })));
    }
    if (!d.events.length) $("cardHistory").append(el("li", { class: "muted", text: "No stamps yet." }));
    show($("cardMsg"), note || "");
  }
  async function openCard(id) {
    renderCardView(await api("card", null, { id }));
  }
  async function cardAction(action, body, note) {
    const btns = ["cardMinus", "cardPlus", "cardReset"].map($);
    btns.forEach((b) => (b.disabled = true));
    try {
      renderCardView(await api(action, body), note);
    } catch (err) {
      show($("cardMsg"), err.message, true);
      btns.forEach((b) => (b.disabled = false));
    }
  }
  $("cardPlus").addEventListener("click", () => cardAction("card-stamp", { id: currentCard.id, change: 1 }, "Stamp added."));
  $("cardMinus").addEventListener("click", () => cardAction("card-stamp", { id: currentCard.id, change: -1 }, "Stamp removed."));
  $("cardReset").addEventListener("click", async () => {
    if (!(await confirmBox("Reset " + currentCard.name + "'s card?", "Stamps go back to 0. Do this when the customer gets their reward.", "Reset to 0"))) return;
    cardAction("card-reset", { id: currentCard.id }, "Card reset to 0.");
  });

  // ---------- products list ----------
  async function loadProducts() {
    data = await api("products");
  }

  function catName(id) {
    const c = data.categories.find((x) => x.id === id);
    return c ? c.name : "No category";
  }

  function renderChips() {
    const box = $("chips");
    box.textContent = "";
    const chip = (key, label, off) =>
      el("button", { type: "button", class: "chip" + (off ? " off" : ""), "aria-pressed": String(filter === key), onclick: () => { filter = key; renderList(); } }, label);
    box.append(chip("all", "All"));
    for (const c of data.categories) box.append(chip(String(c.id), c.name + (c.active ? "" : " (hidden)"), !c.active));
    if (data.products.some((p) => p.category_id === null)) box.append(chip("none", "No category"));
  }

  function priceCell(p) {
    const fl = (p.flavors || []).filter((f) => f.active);
    if (fl.length) {
      const min = Math.min(...fl.map((f) => Number(f.price)));
      const from = Number(p.price) + min;
      return el("td", {}, (Number(p.price) ? lbp(p.price) + " + flavor" : "0 + flavor"), el("span", { class: "usd", text: "From " + lbp(from) + (rate ? " · " + usd(from) : "") }));
    }
    return el("td", {}, lbp(p.price), el("span", { class: "usd", text: usd(p.price) }));
  }

  function renderList() {
    renderChips();
    const rows = $("rows");
    rows.textContent = "";
    // Order: by category order, then product order.
    const catOrder = new Map(data.categories.map((c, i) => [c.id, i]));
    const list = data.products
      .filter((p) => filter === "all" || (filter === "none" ? p.category_id === null : String(p.category_id) === filter))
      .sort((a, b) => (catOrder.get(a.category_id) ?? 1e9) - (catOrder.get(b.category_id) ?? 1e9) || a.sort_order - b.sort_order || a.id - b.id);
    if (!list.length) {
      rows.append(el("tr", {}, el("td", { colspan: "6", class: "empty", text: data.products.length ? "No products in this category." : "No products yet. Press Add product." })));
      return;
    }
    list.forEach((p) => {
      const same = list.filter((x) => x.category_id === p.category_id);
      const pos = same.indexOf(p);
      const img = p.image_url ? el("img", { class: "thumb", src: thumb(p.image_url), alt: "", loading: "lazy" }) : el("div", { class: "thumb", "aria-hidden": "true" });
      const nf = (p.flavors || []).length, nt = (p.toppings || []).length;
      const extras = [nf && nf + (nf === 1 ? " flavor" : " flavors"), nt && nt + (nt === 1 ? " topping" : " toppings")].filter(Boolean).join(" · ") || "None";
      rows.append(
        el("tr", { class: p.active ? "" : "hiddenrow" },
          el("td", {}, el("div", { class: "pcell" }, img, el("div", { class: "pname" }, el("b", { text: p.name }), p.name_ar ? el("span", { dir: "rtl", lang: "ar", text: p.name_ar }) : null))),
          el("td", {}, catName(p.category_id)),
          priceCell(p),
          el("td", {}, extras),
          el("td", {}, sw(p.active, "Show " + p.name + " on the menu", (e) => toggleActive(p, e.target)), p.active ? null : el("span", { class: "tag", text: "Hidden" })),
          el("td", {}, el("div", { class: "acts" },
            icon("up", "Move " + p.name + " up", { disabled: pos === 0, onclick: () => moveProduct(p, "up") }),
            icon("down", "Move " + p.name + " down", { disabled: pos === same.length - 1, onclick: () => moveProduct(p, "down") }),
            el("a", { class: "iconbtn", href: "#product/" + p.id, "aria-label": "Edit " + p.name, title: "Edit" }),
            icon("trash", "Delete " + p.name, { bad: true, onclick: () => deleteProduct(p) })
          ))
        )
      );
      // pencil icon inside the edit link
      rows.lastChild.querySelector("a.iconbtn").innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24">' + ICONS.edit + "</svg>";
    });
  }

  async function toggleActive(p, input) {
    input.disabled = true;
    try {
      const r = await api("product-active", { id: p.id, active: input.checked });
      p.active = r.active;
      show($("listMsg"), p.name + (p.active ? " is now shown on the menu." : " is now hidden from the menu."));
      renderList();
    } catch (err) {
      input.checked = !input.checked;
      show($("listMsg"), err.message, true);
    } finally {
      input.disabled = false;
    }
  }

  async function moveProduct(p, dir) {
    try {
      await api("product-move", { id: p.id, dir });
      await loadProducts();
      renderList();
    } catch (err) {
      show($("listMsg"), err.message, true);
    }
  }

  async function deleteProduct(p) {
    if (!(await confirmBox("Delete " + p.name + "?", "This removes it for good, with its flavors and toppings. To only hide it from the menu, turn Active off instead.", "Delete"))) return;
    try {
      await api("product-delete", { id: p.id });
      await loadProducts();
      renderList();
      show($("listMsg"), p.name + " was deleted.");
    } catch (err) {
      show($("listMsg"), err.message, true);
    }
  }

  // ---------- product editor ----------
  function openEditor(arg) {
    const isNew = arg === "new";
    const p = isNew ? null : data.products.find((x) => String(x.id) === arg);
    if (!isNew && !p) {
      location.hash = "#products";
      return;
    }
    if (isNew && !data.categories.length) {
      location.hash = "#products";
      setTimeout(() => show($("listMsg"), "Add a category first (press Categories), then add the product.", true), 50);
      return;
    }
    editing = p
      ? JSON.parse(JSON.stringify(p))
      : { name: "", price: 0, active: true, category_id: filter !== "all" && filter !== "none" ? Number(filter) : null, flavors: [], toppings: [] };
    $("view-product").hidden = false;
    $("productTitle").textContent = isNew ? "Add product" : "Edit product";
    show($("productMsg"), "");
    $("p_name").value = editing.name || "";
    $("p_name_ar").value = editing.name_ar || "";
    $("p_description").value = editing.description || "";
    $("p_description_ar").value = editing.description_ar || "";
    $("p_price").value = Number(editing.price || 0).toLocaleString("en-US");
    $("p_image").value = editing.image_url || "";
    $("p_active").checked = editing.active !== false;
    const sel = $("p_category");
    sel.textContent = "";
    sel.append(el("option", { value: "", text: "Choose a category", disabled: true }));
    for (const c of data.categories) sel.append(el("option", { value: String(c.id), text: c.name + (c.active ? "" : " (hidden)") }));
    sel.value = editing.category_id ? String(editing.category_id) : "";
    updateUsd();
    updatePreview();
    renderExtras("flavors");
    renderExtras("toppings");
    $("p_name").focus();
  }

  function updateUsd() {
    $("p_price_usd").textContent = rate ? "= " + usd(num($("p_price").value)) + " at " + rate.toLocaleString("en-US") + " LBP per $" : "";
  }
  $("p_price").addEventListener("input", updateUsd);

  function updatePreview() {
    const src = thumb($("p_image").value.trim());
    $("p_preview").hidden = !src;
    if (src) $("p_preview").src = src;
  }
  $("p_image").addEventListener("change", updatePreview);
  $("p_preview").addEventListener("error", () => ($("p_preview").hidden = true));

  function renderExtras(kind) {
    const box = $(kind);
    box.textContent = "";
    const list = editing[kind];
    const word = kind === "flavors" ? "flavor" : "topping";
    if (!list.length) box.append(el("p", { class: "muted small", text: kind === "flavors" ? "No flavors. The product goes to the cart at its own price." : "No toppings." }));
    list.forEach((x, i) => {
      const n = i + 1;
      const name = el("input", { "aria-label": word + " " + n + " name (English)", placeholder: "Name", dir: "ltr", maxlength: "80", value: x.name || "", oninput: (e) => (x.name = e.target.value) });
      const nameAr = el("input", { "aria-label": word + " " + n + " name (Arabic)", placeholder: "الاسم", dir: "rtl", lang: "ar", maxlength: "80", value: x.name_ar || "", oninput: (e) => (x.name_ar = e.target.value) });
      const usdLine = el("span", { class: "usd", text: usd(x.price) });
      const price = el("input", { "aria-label": word + " " + n + " price (LBP)", placeholder: "Price LBP", inputmode: "numeric", dir: "ltr", value: Number(x.price || 0).toLocaleString("en-US"), oninput: (e) => { x.price = num(e.target.value); usdLine.textContent = usd(x.price); } });
      const btns = el("div", { class: "xbtns" },
        sw(x.active !== false, word + " " + n + " available", (e) => (x.active = e.target.checked)),
        icon("up", "Move " + word + " " + n + " up", { disabled: i === 0, onclick: () => { list.splice(i - 1, 0, list.splice(i, 1)[0]); renderExtras(kind); } }),
        icon("x", "Remove " + word + " " + n, { bad: true, onclick: () => { list.splice(i, 1); renderExtras(kind); } })
      );
      box.append(el("div", { class: "extra" }, name, nameAr, el("div", { class: "xprice" }, price, usdLine), btns));
    });
  }
  document.querySelectorAll("[data-add]").forEach((b) =>
    b.addEventListener("click", () => {
      const kind = b.dataset.add;
      editing[kind].push({ name: "", name_ar: "", price: 0, active: true });
      renderExtras(kind);
      const inputs = $(kind).querySelectorAll(".extra");
      inputs[inputs.length - 1].querySelector("input").focus();
    })
  );

  $("view-product").addEventListener("submit", async (e) => {
    e.preventDefault();
    const product = {
      ...(editing.id ? { id: editing.id } : {}),
      name: $("p_name").value,
      name_ar: $("p_name_ar").value,
      description: $("p_description").value,
      description_ar: $("p_description_ar").value,
      category_id: $("p_category").value || null,
      price: num($("p_price").value),
      image_url: $("p_image").value,
      active: $("p_active").checked,
      flavors: editing.flavors.map((x) => ({ id: x.id, name: x.name, name_ar: x.name_ar, price: num(x.price), active: x.active !== false })),
      toppings: editing.toppings.map((x) => ({ id: x.id, name: x.name, name_ar: x.name_ar, price: num(x.price), active: x.active !== false }))
    };
    if (!product.name.trim()) {
      show($("productMsg"), "Name (English) is required.", true);
      return $("p_name").focus();
    }
    if (!product.category_id) {
      show($("productMsg"), "Choose a category.", true);
      return $("p_category").focus();
    }
    $("productSave").disabled = true;
    try {
      await api("product-save", { product });
      location.hash = "#products";
      setTimeout(() => show($("listMsg"), product.name.trim() + " was saved."), 50);
    } catch (err) {
      show($("productMsg"), err.message, true);
      window.scrollTo(0, 0);
    } finally {
      $("productSave").disabled = false;
    }
  });

  // ---------- categories ----------
  function renderCategories() {
    const ul = $("catList");
    ul.textContent = "";
    if (!data.categories.length) ul.append(el("li", { class: "muted small", text: "No categories yet." }));
    data.categories.forEach((c, i) => {
      const name = el("input", { value: c.name, "aria-label": "Category name (English)", maxlength: "60" });
      const nameAr = el("input", { value: c.name_ar || "", "aria-label": "Category name (Arabic)", dir: "rtl", lang: "ar", maxlength: "60" });
      const save = () => saveCategory({ id: c.id, name: name.value, name_ar: nameAr.value, active: c.active });
      name.addEventListener("change", save);
      nameAr.addEventListener("change", save);
      ul.append(el("li", {}, name, nameAr, el("div", { class: "cbtns" },
        sw(c.active, "Show category " + c.name + " on the menu", (e) => saveCategory({ id: c.id, name: c.name, name_ar: c.name_ar, active: e.target.checked })),
        icon("up", "Move " + c.name + " up", { disabled: i === 0, onclick: () => catAction("category-move", { id: c.id, dir: "up" }) }),
        icon("down", "Move " + c.name + " down", { disabled: i === data.categories.length - 1, onclick: () => catAction("category-move", { id: c.id, dir: "down" }) }),
        icon("trash", "Delete category " + c.name, { bad: true, onclick: async () => {
          $("catDialog").close();
          const yes = await confirmBox("Delete category " + c.name + "?", "Only empty categories can be deleted.", "Delete");
          $("catDialog").showModal();
          if (yes) catAction("category-delete", { id: c.id });
        } })
      )));
    });
  }

  async function catAction(action, body) {
    show($("catMsg"), "");
    try {
      await api(action, body);
    } catch (err) {
      show($("catMsg"), err.message, true);
    }
    await loadProducts();
    renderCategories();
  }
  const saveCategory = (category) => catAction("category-save", { category });

  $("openCategories").addEventListener("click", () => {
    show($("catMsg"), "");
    renderCategories();
    $("catDialog").showModal();
  });
  $("catForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!$("c_name").value.trim()) return show($("catMsg"), "Type the category name in English.", true);
    await saveCategory({ name: $("c_name").value, name_ar: $("c_name_ar").value, active: true });
    if ($("catMsg").hidden) {
      $("c_name").value = "";
      $("c_name_ar").value = "";
      $("c_name").focus();
    }
  });
  $("catClose").addEventListener("click", () => $("catDialog").close());
  $("catDialog").addEventListener("close", () => {
    if (!$("view-products").hidden) renderList();
  });

  // ---------- settings ----------
  async function loadSettings() {
    const { settings } = await api("settings");
    rate = Number(settings.exchange_rate) || 0;
    for (const f of FIELDS) {
      $(f).value = MONEY_FIELDS.includes(f) ? Number(settings[f] || 0).toLocaleString("en-US") : settings[f] ?? "";
    }
  }

  $("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = {};
    for (const f of FIELDS) body[f] = $(f).value;
    $("save").disabled = true;
    show($("saveMsg"), "");
    try {
      await api("settings", body);
      await loadSettings();
      show($("saveMsg"), "Saved.");
    } catch (err) {
      show($("saveMsg"), err.message, true);
    } finally {
      $("save").disabled = false;
    }
  });

  let pinKind = "owner";
  document.querySelectorAll("[data-pin]").forEach((b) =>
    b.addEventListener("click", () => {
      pinKind = b.dataset.pin;
      $("pinTitle").textContent = pinKind === "owner" ? "Change owner PIN" : "Change staff PIN";
      ["current_pin", "new_pin", "new_pin2"].forEach((id) => ($(id).value = ""));
      show($("pinMsg"), "");
      $("pinDialog").showModal();
      $("current_pin").focus();
    })
  );
  $("pinCancel").addEventListener("click", () => $("pinDialog").close());
  $("pinForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const np = $("new_pin").value.trim();
    if (!/^[0-9]{4,12}$/.test(np)) return show($("pinMsg"), "The new PIN must be 4 to 12 digits.", true);
    if (np !== $("new_pin2").value.trim()) return show($("pinMsg"), "The two new PINs are not the same.", true);
    $("pinSave").disabled = true;
    try {
      await api("pin", { kind: pinKind, current_pin: $("current_pin").value.trim(), new_pin: np });
      $("pinDialog").close();
      show($("saveMsg"), pinKind === "owner" ? "Owner PIN changed." : "Staff PIN changed.");
    } catch (err) {
      if (err.status === 401) $("pinDialog").close();
      else show($("pinMsg"), err.message, true);
    } finally {
      $("pinSave").disabled = false;
    }
  });

  // ---------- start ----------
  api("me").then(showApp).catch(() => showLogin());
})();
