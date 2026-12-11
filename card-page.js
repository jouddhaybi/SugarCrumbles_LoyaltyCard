/* Customer card page (step 5). Phone first: if the phone has a card it shows,
   otherwise the customer adds their name and the card is made. */
(function () {
  var T = {
    en: {
      toggle: "عربي",
      title: "Loyalty card",
      sub: function (goal, reward) { return "Collect " + goal + " stamps, get " + (reward || "a free treat"); },
      lPhone: "Your phone number",
      show: "Show my card",
      newText: "This number doesn't have a card yet. Add your name to make one.",
      lName: "Your name",
      create: "Create my card",
      back: "Use another number",
      other: "Not you? Use another number",
      qrcap: "Show this code to the cashier",
      qrlabel: "Your card code",
      hello: function (n) { return "Hi " + n + "!"; },
      free: "Free",
      start: "Enter your phone number to see your card.",
      needPhone: "Please enter a valid phone number.",
      needName: "Please enter your name.",
      off: "The loyalty card isn't available right now.",
      error: "Couldn't reach the card. Check your connection and try again.",
      wait: "One moment…",
      tag: "Enjoy life, it’s delicious",
      follow: "Follow us",
      menu: "See the menu",
      tipIos: "Keep this card on your phone: tap Share, then Add to Home Screen.",
      tipAndroid: "Keep this card on your phone: tap the menu (three dots), then Add to Home screen.",
      label: function (s, g) { return s + " of " + g + " stamps"; }
    },
    ar: {
      toggle: "English",
      title: "بطاقة الولاء",
      sub: function (goal, reward) { return "اجمع " + goal + " أختام واحصل على " + (reward || "مكافأة مجانية"); },
      lPhone: "رقم هاتفك",
      show: "أظهر بطاقتي",
      newText: "لا توجد بطاقة لهذا الرقم بعد. أضف اسمك لإنشاء بطاقة.",
      lName: "اسمك",
      create: "أنشئ بطاقتي",
      back: "استخدم رقمًا آخر",
      other: "لست أنت؟ استخدم رقمًا آخر",
      qrcap: "أظهر هذا الرمز عند الدفع",
      qrlabel: "رمز بطاقتك",
      hello: function (n) { return "أهلًا " + n; },
      free: "مجاني",
      start: "أدخل رقم هاتفك لرؤية بطاقتك.",
      needPhone: "يرجى إدخال رقم هاتف صحيح.",
      needName: "يرجى إدخال اسمك.",
      off: "بطاقة الولاء غير متاحة حاليًا.",
      error: "تعذّر الوصول إلى البطاقة. تحقق من اتصالك وحاول مرة أخرى.",
      wait: "لحظة…",
      tag: "استمتع بالحياة، فهي لذيذة",
      follow: "تابعنا",
      menu: "شاهد القائمة",
      tipIos: "احتفظ بالبطاقة على هاتفك: اضغط مشاركة، ثم إضافة إلى الشاشة الرئيسية.",
      tipAndroid: "احتفظ بالبطاقة على هاتفك: اضغط القائمة (النقاط الثلاث)، ثم إضافة إلى الشاشة الرئيسية.",
      label: function (s, g) { return s + " من " + g + " أختام"; }
    }
  };
  var $ = function (id) { return document.getElementById(id); };
  // booting: settings (and a remembered card) are still loading, so a skeleton shows.
  var lang = "en", st = null, card = null, view = "phone", busy = false, booting = true;
  // Opened from the menu's "My loyalty card" button: phone (and name) come in
  // the link, so the card opens, or is made, with no typing.
  var link = CardData.fromLink(location.hash);
  try {
    lang = localStorage.getItem("sg-lang") || (/^ar/i.test(navigator.language) ? "ar" : "en");
    $("phone").value = localStorage.getItem("sg-phone") || "";
  } catch (e) {}
  if (link) {
    $("phone").value = link.phone;
    $("name").value = link.name;
  }
  // Take the phone out of the address bar so it isn't bookmarked or shared.
  if (location.hash && history.replaceState) history.replaceState(null, "", location.pathname + location.search);

  function u() { return T[lang]; }
  function reward() {
    if (!st) return "";
    return (lang === "ar" && st.reward_text_ar) || st.reward_text || "";
  }
  function goal() { return CardData.goalOf(card || st); }

  function showErr(t) {
    $("err").textContent = t || "";
    $("err").hidden = !t;
  }
  function setBusy(b) {
    busy = b;
    $("b-show").disabled = b;
    $("b-create").disabled = b;
    $("b-show").textContent = b && view === "phone" ? u().wait : u().show;
    $("b-create").textContent = b && view === "name" ? u().wait : u().create;
  }

  function drawQR(phone) {
    try {
      var qr = qrcode(0, "M");
      qr.addData("SG:" + phone);
      qr.make();
      $("qr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      return true;
    } catch (e) {
      return false;
    }
  }

  function render() {
    var t = u();
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    $("lang").textContent = t.toggle;
    $("title").textContent = t.title;
    $("sub").textContent = st ? t.sub(goal(), reward()) : "";
    $("l-phone").textContent = t.lPhone;
    $("newtext").textContent = t.newText;
    $("l-name").textContent = t.lName;
    $("b-back").textContent = t.back;
    $("b-other").textContent = t.other;
    $("qrcap").textContent = t.qrcap;
    $("qr").setAttribute("aria-label", t.qrlabel);
    $("tag").textContent = t.tag;
    $("follow").textContent = t.follow;
    $("menutext").textContent = t.menu;
    var menu = CardData.menuLink(st);
    $("menulink").hidden = !menu;
    if (menu) $("menulink").href = menu;
    setBusy(busy);

    var off = st && st.loyalty_on === false;
    $("f-phone").hidden = booting || off || view !== "phone";
    $("f-name").hidden = booting || off || view !== "name";
    $("f-card").hidden = booting || off || view !== "card";
    $("skel").hidden = !booting;
    $("skel").classList.toggle("forcard", CardData.validPhone($("phone").value)); // a saved card is coming
    if (booting) {
      $("sub").innerHTML = '<span class="sk sk-dark sk-line" style="width:70%"></span>';
      $("msg").innerHTML = '<span class="sk sk-dark sk-line" style="width:55%;margin:0 auto"></span>';
    }

    if (view === "card" && card) {
      var g = goal(), s = CardData.stampsOf(card, g);
      renderCard($("grid"), s, g, false, t.free, t.label(s, g));
      $("count").textContent = s + " / " + g;
      $("count").setAttribute("dir", "ltr");
      $("msg").textContent = CardData.leftText(s, g, reward(), lang);
      $("hello").textContent = t.hello(card.name || "");
      $("hello").hidden = !card.name;
      $("qrbox").hidden = !drawQR(card.phone);
    } else {
      renderCard($("grid"), 0, st ? goal() : 9, true, t.free);
      $("count").textContent = "";
      $("hello").hidden = true;
      $("qrbox").hidden = true;
      if (!booting) $("msg").textContent = off ? t.off : t.start;
    }
    tip();
  }

  function tip() {
    var ua = navigator.userAgent, text = "";
    var installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    if (!installed && view === "card") {
      if (/iPhone|iPad|iPod/i.test(ua)) text = u().tipIos;
      else if (/Android/i.test(ua)) text = u().tipAndroid;
    }
    $("tip").textContent = text;
    $("tip").hidden = !text;
  }

  function remember(phone) {
    try { localStorage.setItem("sg-phone", phone); } catch (e) {}
  }

  function failed(e) {
    var m = String((e && e.message) || "");
    if (/turned off/i.test(m)) { st = st || {}; st.loyalty_on = false; showErr(""); }
    else if (/phone/i.test(m)) showErr(u().needPhone);
    else if (/name/i.test(m)) showErr(u().needName);
    else showErr(u().error);
  }

  function open(phone, quiet) {
    if (!CardData.validPhone(phone)) {
      if (!quiet) { showErr(u().needPhone); $("phone").focus(); }
      return;
    }
    showErr("");
    setBusy(true);
    CardData.getCard(phone).then(function (c) {
      setBusy(false);
      booting = false;
      if (c) {
        card = c;
        view = "card";
        remember(c.phone);
      } else {
        card = null;
        view = "name";
        // From the menu with a name: make the card straight away.
        if (link && link.name && link.phone === CardData.cleanPhone(phone)) { link = null; render(); create(); return; }
      }
      link = null;
      render();
      if (view === "name") $("name").focus();
    }, function (e) {
      setBusy(false);
      booting = false;
      failed(e);
      render();
    });
  }

  function create() {
    var name = $("name").value.trim(), phone = $("phone").value;
    if (!name) { showErr(u().needName); $("name").focus(); return; }
    if (!CardData.validPhone(phone)) { view = "phone"; render(); showErr(u().needPhone); return; }
    showErr("");
    setBusy(true);
    CardData.createCard(name, phone).then(function (c) {
      setBusy(false);
      card = c;
      view = c ? "card" : "phone";
      if (c) remember(c.phone);
      render();
    }, function (e) {
      setBusy(false);
      failed(e);
      render();
    });
  }

  function other() {
    card = null;
    view = "phone";
    $("phone").value = "";
    $("name").value = "";
    try { localStorage.removeItem("sg-phone"); } catch (e) {}
    showErr("");
    render();
    $("phone").focus();
  }

  $("f-phone").addEventListener("submit", function (e) { e.preventDefault(); if (!busy) open($("phone").value); });
  $("f-name").addEventListener("submit", function (e) { e.preventDefault(); if (!busy) create(); });
  $("phone").addEventListener("input", function () { showErr(""); });
  $("name").addEventListener("input", function () { showErr(""); });
  $("b-back").onclick = other;
  $("b-other").onclick = other;
  $("lang").onclick = function () {
    lang = lang === "en" ? "ar" : "en";
    try { localStorage.setItem("sg-lang", lang); } catch (e) {}
    render();
  };
  // Coming back to the page (e.g. after an order was approved) shows the new stamps.
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && view === "card" && card && !busy) {
      CardData.getCard(card.phone).then(function (c) { if (c) { card = c; render(); } }, function () {});
    }
  });

  render();
  CardData.settings().then(function (s) {
    st = s;
    // Returning customers see their card straight away.
    if (st.loyalty_on !== false && CardData.validPhone($("phone").value)) open($("phone").value, true);
    else booting = false;
    render();
  }, function () {
    st = null;
    booting = false;
    showErr(u().error);
    render();
  });
})();
