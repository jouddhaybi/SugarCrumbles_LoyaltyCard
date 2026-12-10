// Owner dashboard (step 1: login + settings).
(function () {
  const $ = (id) => document.getElementById(id);
  const NUMBER_FIELDS = ["stamps_goal", "delivery_fee", "exchange_rate"];
  const FIELDS = ["stamps_goal", "reward_text", "reward_text_ar", "whatsapp", "delivery_fee", "exchange_rate"];

  async function api(action, data) {
    const r = await fetch("/api/admin?a=" + action, {
      method: data ? "POST" : "GET",
      headers: data ? { "Content-Type": "application/json" } : {},
      body: data ? JSON.stringify(data) : undefined,
      credentials: "same-origin"
    });
    let body = {};
    try { body = await r.json(); } catch (e) {}
    if (!r.ok) {
      const err = new Error(body.error || "Something went wrong. Please try again.");
      err.status = r.status;
      throw err;
    }
    return body;
  }

  function show(el, text, isError) {
    el.textContent = text;
    el.classList.toggle("error", !!isError);
    el.hidden = !text;
  }

  const fmt = (n) => (n === null || n === undefined || n === "" ? "" : Number(n).toLocaleString("en-US"));

  function setBusiness(me) {
    document.querySelectorAll(".bizname").forEach((el) => (el.textContent = me.business_name || ""));
    document.title = "Owner dashboard · " + (me.business_name || "");
    if (me.logo_url) {
      document.querySelectorAll(".logo").forEach((el) => {
        el.textContent = "";
        const img = document.createElement("img");
        img.src = me.logo_url;
        img.alt = "";
        el.appendChild(img);
      });
    }
  }

  function showLogin() {
    $("app").hidden = true;
    $("login").hidden = false;
    $("pin").value = "";
    $("pin").focus();
  }

  async function showApp() {
    const me = await api("me");
    setBusiness(me);
    $("login").hidden = true;
    $("app").hidden = false;
    await loadSettings();
  }

  async function loadSettings() {
    const { settings } = await api("settings");
    for (const f of FIELDS) {
      $(f).value = NUMBER_FIELDS.includes(f) && f !== "stamps_goal" ? fmt(settings[f]) : settings[f] ?? "";
      $(f).removeAttribute("aria-invalid");
    }
  }

  // Start: are we already logged in?
  api("me")
    .then(showApp)
    .catch(() => showLogin());

  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter || e.target.querySelector("button");
    btn.disabled = true;
    show($("loginMsg"), "");
    try {
      await api("login", { pin: $("pin").value.trim() });
      await showApp();
    } catch (err) {
      show($("loginMsg"), err.message, true);
      $("pin").select();
    } finally {
      btn.disabled = false;
    }
  });

  $("logout").addEventListener("click", async () => {
    try { await api("logout", {}); } catch (e) {}
    showLogin();
  });

  $("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = {};
    for (const f of FIELDS) data[f] = $(f).value;
    $("save").disabled = true;
    show($("saveMsg"), "");
    try {
      await api("settings", data);
      await loadSettings();
      show($("saveMsg"), "Saved.");
    } catch (err) {
      if (err.status === 401) return showLogin();
      show($("saveMsg"), err.message, true);
    } finally {
      $("save").disabled = false;
    }
  });

  // Change PIN dialog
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
      if (err.status === 401) { $("pinDialog").close(); return showLogin(); }
      show($("pinMsg"), err.message, true);
    } finally {
      $("pinSave").disabled = false;
    }
  });
})();
