/* Staff page (step 6): log in with the staff PIN, find a card by phone or by
   scanning its code, add or remove a stamp. Only the owner resets a card. */
(function () {
  var T = {
    en: {
      toggle: "عربي", bar: "Staff only", lPin: "Staff PIN", login: "Log in", logout: "Log out",
      phone: "Customer phone number", find: "Show card", scan: "Scan customer code", cancel: "Cancel scan",
      add: "Add stamp", remove: "Remove stamp", wait: "One moment…",
      wrongPin: "Wrong PIN", noCard: "No card for this number. The customer can make one on the card page or by ordering on the menu.",
      badPhone: "Enter a valid phone number.", error: "Couldn't reach the server. Check the connection and try again.",
      added: function (c) { return "Stamp added. " + line("en", c); }, removed: function (c) { return "Stamp removed. " + line("en", c); },
      full: "Card is full. Give the reward. The owner resets the card from the dashboard.",
      left: function (n) { return n + " more " + (n === 1 ? "stamp" : "stamps") + " to go."; },
      noCam: "This browser can’t use the camera. Type the number instead.",
      allowCam: "Allow camera access to scan, or type the number instead.",
      point: "Point the camera at the customer’s code.", cancelled: "Scan cancelled.",
      free: "Free", label: function (s, g) { return s + " of " + g + " stamps"; },
      all: "All cards", found: "Cards matching", none: "No cards yet.", noMatch: "No card has this number.", more: "Show more",
      listErr: "Couldn't load the cards. Check the connection and try again."
    },
    ar: {
      toggle: "English", bar: "للموظفين فقط", lPin: "رمز الموظفين", login: "دخول", logout: "خروج",
      phone: "رقم هاتف الزبون", find: "أظهر البطاقة", scan: "امسح رمز الزبون", cancel: "إلغاء المسح",
      add: "أضف ختمًا", remove: "احذف ختمًا", wait: "لحظة…",
      wrongPin: "الرمز غير صحيح", noCard: "لا توجد بطاقة لهذا الرقم. يمكن للزبون إنشاؤها من صفحة البطاقة أو عند الطلب من القائمة.",
      badPhone: "أدخل رقم هاتف صحيح.", error: "تعذّر الوصول إلى الخادم. تحقق من الاتصال وحاول مرة أخرى.",
      added: function (c) { return "تمت إضافة ختم. " + line("ar", c); }, removed: function (c) { return "تم حذف ختم. " + line("ar", c); },
      full: "البطاقة ممتلئة. قدّم المكافأة. يعيد المالك ضبط البطاقة من لوحة التحكم.",
      left: function (n) { return "باقي " + n + (n === 1 ? " ختم." : " أختام."); },
      noCam: "هذا المتصفح لا يستطيع استخدام الكاميرا. اكتب الرقم بدلًا من ذلك.",
      allowCam: "اسمح باستخدام الكاميرا للمسح، أو اكتب الرقم.",
      point: "وجّه الكاميرا نحو رمز الزبون.", cancelled: "تم إلغاء المسح.",
      free: "مجاني", label: function (s, g) { return s + " من " + g + " أختام"; },
      all: "كل البطاقات", found: "البطاقات المطابقة", none: "لا توجد بطاقات بعد.", noMatch: "لا توجد بطاقة بهذا الرقم.", more: "أظهر المزيد",
      listErr: "تعذّر تحميل البطاقات. حاول مرة أخرى."
    }
  };
  function line(l, c) {
    return c.stamps >= c.goal ? T[l].full : T[l].left(c.goal - c.stamps);
  }
  var $ = function (id) { return document.getElementById(id); };
  var lang = "en", state = "loading", card = null, msgKey = null, msgArg = null, busy = false;
  try { lang = localStorage.getItem("sg-lang") || "en"; localStorage.removeItem("sg-staff-pin"); } catch (e) {}
  function u() { return T[lang]; }

  // Messages are kept as a key so they switch language too.
  function say(key, arg) {
    msgKey = key; msgArg = arg;
    var t = !key ? "" : typeof u()[key] === "function" ? u()[key](arg) : u()[key];
    $("msg").textContent = t;
    $("msg").hidden = !t;
  }

  function api(a, opts) {
    opts = opts || {};
    var init = { method: opts.body ? "POST" : opts.method || "GET", credentials: "same-origin", headers: {} };
    if (opts.body) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    return fetch("/api/staff?a=" + a + (opts.q || ""), init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error(d.error || "error"); e.status = r.status; throw e; }
        return d;
      });
    });
  }

  /* ---- list of every card, filtered by what is typed in the phone box ---- */
  var list = { q: "", page: 0, rows: [], more: false, goal: 9, err: false, seq: 0, loading: false }, timer = null;
  function loadList(reset) {
    var q = $("phone").value.replace(/\D/g, "");
    if (reset) { list.q = q; list.page = 0; list.rows = []; }
    var mine = ++list.seq;
    list.loading = true;
    if (reset) renderList();
    return api("cards", { q: "&q=" + list.q + "&page=" + list.page }).then(function (d) {
      if (mine !== list.seq) return;
      list.loading = false;
      list.rows = list.rows.concat(d.cards); list.more = d.more; list.goal = d.goal; list.err = false;
      renderList();
    }, function (e) {
      if (mine !== list.seq) return;
      list.loading = false;
      if (e && e.status === 401) { loggedOut(); return; }
      list.err = true; renderList();
    });
  }
  function renderList() {
    var t = u();
    $("list").hidden = state !== "work";
    $("listTitle").textContent = list.q ? t.found : t.all;
    var ul = $("rows");
    ul.innerHTML = "";
    list.rows.forEach(function (c) {
      var li = document.createElement("li");
      var b = document.createElement("button");
      b.type = "button"; b.className = "row"; b.dataset.phone = c.phone;
      var n = document.createElement("span"); n.className = "rn"; n.textContent = c.name || "";
      var p = document.createElement("span"); p.className = "rp"; p.dir = "ltr"; p.textContent = c.phone;
      var k = document.createElement("span"); k.className = "rs"; k.dir = "ltr";
      k.textContent = Math.min(c.stamps, list.goal) + " / " + list.goal;
      if (c.stamps >= list.goal) k.classList.add("full");
      b.appendChild(n); b.appendChild(p); b.appendChild(k);
      if (card && card.phone === c.phone) b.setAttribute("aria-current", "true");
      li.appendChild(b); ul.appendChild(li);
    });
    if (list.loading && !list.rows.length) {
      for (var i = 0; i < 4; i++) {
        var li = document.createElement("li");
        li.innerHTML = '<span class="sk sk-row"></span>';
        ul.appendChild(li);
      }
    }
    var m = list.err ? t.listErr : list.loading || list.rows.length ? "" : list.q ? t.noMatch : t.none;
    $("listMsg").textContent = m; $("listMsg").hidden = !m;
    $("more").textContent = t.more;
    $("more").hidden = !list.more || list.err;
  }
  $("rows").addEventListener("click", function (e) {
    var b = e.target.closest(".row");
    if (!b || busy) return;
    $("phone").value = b.dataset.phone;
    find(b.dataset.phone).then(function () {
      if (card) $("result").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  $("more").onclick = function () { list.page++; loadList(false); };

  function render() {
    var t = u();
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    $("lang").textContent = t.toggle;
    $("bar").textContent = t.bar;
    $("l-pin").textContent = t.lPin;
    $("b-login").textContent = busy && state === "login" ? t.wait : t.login;
    $("b-logout").textContent = t.logout;
    $("phone").placeholder = t.phone;
    $("phone").setAttribute("aria-label", t.phone);
    $("b-find").setAttribute("aria-label", t.find);
    $("scan").textContent = t.scan;
    $("cancelScan").textContent = t.cancel;
    $("stamp").textContent = t.add;
    $("unstamp").textContent = t.remove;
    $("skel").hidden = state !== "loading";
    $("f-login").hidden = state !== "login";
    $("work").hidden = state !== "work";
    $("f-out").hidden = state !== "work";
    $("result").hidden = !(state === "work" && card);
    if (card) {
      renderCard($("grid"), card.stamps, card.goal, false, t.free, t.label(card.stamps, card.goal));
      $("cname").textContent = card.name || "";
      $("cphone").textContent = card.phone;
      $("count").textContent = card.stamps + " / " + card.goal;
      $("unstamp").disabled = busy || card.stamps <= 0;
      $("stamp").disabled = busy || card.stamps >= card.goal;
    }
    document.querySelectorAll("#work button").forEach(function (b) { b.disabled = busy; });
    say(msgKey, msgArg);
    renderList();
  }

  function loggedOut() {
    state = "login"; card = null; busy = false; stopScan();
    list.rows = []; list.seq++;
    render();
    $("pin").focus();
  }

  function failed(e) {
    busy = false;
    if (e && e.status === 401) { say(null); loggedOut(); return; }
    if (e && e.status === 404) { card = null; say("noCard"); }
    else if (e && e.status === 400) say("badPhone");
    else say("error");
    render();
  }

  function find(phone) {
    var d = String(phone || "").replace(/\D/g, "");
    if (d.length < 7 || d.length > 15) { card = null; say("badPhone"); render(); return Promise.resolve(); }
    busy = true; say(null); render();
    return api("card", { q: "&phone=" + d }).then(function (c) {
      busy = false; card = c;
      say(c.stamps >= c.goal ? "full" : "left", c.goal - c.stamps);
      render();
    }, failed);
  }

  function change(delta) {
    if (!card || busy) return;
    busy = true; render();
    api("stamp", { body: { phone: card.phone, change: delta } }).then(function (c) {
      busy = false; card = c;
      say(delta > 0 ? "added" : "removed", c);
      list.rows.forEach(function (r) { if (r.phone === c.phone) r.stamps = c.stamps; });
      render();
    }, failed);
  }

  $("f-login").addEventListener("submit", function (e) {
    e.preventDefault();
    if (busy) return;
    busy = true; say(null); render();
    api("login", { body: { pin: $("pin").value.trim() } }).then(function () {
      busy = false; state = "work"; $("pin").value = ""; render(); loadList(true); $("phone").focus();
    }, function (err) {
      busy = false;
      say(err.status === 401 ? "wrongPin" : "error");
      render();
      $("pin").select();
    });
  });
  $("b-logout").onclick = function () {
    api("logout", { body: {} }).catch(function () {}).then(function () { say(null); $("phone").value = ""; loggedOut(); });
  };
  $("find").addEventListener("submit", function (e) { e.preventDefault(); if (!busy) find($("phone").value); });
  $("stamp").onclick = function () { change(1); };
  $("unstamp").onclick = function () { change(-1); };
  $("phone").oninput = function () {
    card = null; say(null); render();
    clearTimeout(timer);
    timer = setTimeout(function () { loadList(true); }, 250);
  };
  $("lang").onclick = function () {
    lang = lang === "en" ? "ar" : "en";
    try { localStorage.setItem("sg-lang", lang); } catch (e) {}
    render();
  };

  /* ---- camera scanner for the customer's code (SG:<phone>) ---- */
  var stream = null, scanning = false;
  var canvas = document.createElement("canvas");
  var ctx = canvas.getContext("2d", { willReadFrequently: true });
  function stopScan() {
    scanning = false;
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    $("video").srcObject = null;
    $("scanner").hidden = true;
  }
  function startScan() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say("noCam"); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }).then(function (s) {
      stream = s;
      var v = $("video");
      v.srcObject = s; v.muted = true; v.setAttribute("playsinline", "");
      var p = v.play(); if (p && p.catch) p.catch(function () {});
      $("scanner").hidden = false;
      say("point");
      scanning = true;
      requestAnimationFrame(tick);
    }, function () { say("allowCam"); });
  }
  function tick() {
    if (!scanning) return;
    var v = $("video");
    if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth) {
      var scale = Math.min(1, 640 / v.videoWidth);
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var code = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
      if (code && /^SG:\d{7,15}$/.test(code.data)) {
        stopScan();
        var phone = code.data.slice(3);
        $("phone").value = phone;
        find(phone).then(function () {
          if (card) $("result").scrollIntoView({ behavior: "smooth", block: "start" });
        });
        return;
      }
    }
    requestAnimationFrame(tick);
  }
  $("scan").onclick = startScan;
  $("cancelScan").onclick = function () { stopScan(); say("cancelled"); };
  document.addEventListener("visibilitychange", function () { if (document.hidden) stopScan(); });
  window.addEventListener("pagehide", stopScan);

  // Already logged in on this phone?
  render();
  api("me").then(function () { state = "work"; render(); loadList(true); }, function () { loggedOut(); });
})();
