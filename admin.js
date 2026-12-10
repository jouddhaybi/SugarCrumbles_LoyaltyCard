// Owner dashboard: login, Products (step 2) and Settings (step 1).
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
  async function api(action, body) {
    const r = await fetch("/api/admin?a=" + action, {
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
    const h = location.hash.replace(/^#/, "") || "products";
    const [view, arg] = h.split("/");
    const name = view === "product" ? "products" : view === "settings" ? "settings" : "products";
    document.querySelectorAll(".nav[data-view]").forEach((a) => {
      const on = a.dataset.view === name;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.querySelectorAll(".view").forEach((v) => (v.hidden = true));
    try {
      if (!rate) rate = Number((await api("settings")).settings.exchange_rate) || 0;
      if (view === "settings") {
        $("settingsForm").hidden = false;
        await loadSettings();
      } else if (view === "product") {
        await loadProducts();
        openEditor(arg);
      } else {
        $("view-products").hidden = false;
        await loadProducts();
        renderList();
      }
    } catch (err) {
      if (err.status !== 401) {
        $("view-products").hidden = false;
        show($("listMsg"), err.message, true);
      }
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);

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
