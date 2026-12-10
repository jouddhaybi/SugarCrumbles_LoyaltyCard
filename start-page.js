/* QR landing page (step 8). One QR per business opens this page.
   Menu and card both on: two buttons. Only one on: go straight there. */
(function () {
  var T = {
    en: {
      toggle: "عربي",
      title: "Welcome",
      sub: "What would you like to do?",
      menu: "See the menu",
      menuSub: "Order and send it on WhatsApp",
      card: "My loyalty card",
      cardSub: "Collect stamps, get a free treat",
      wait: "One moment…",
      off: "This page isn't available right now.",
      error: "Couldn't load the page. Check your connection and try again.",
      retry: "Try again",
      tag: "Enjoy life, it’s delicious",
      follow: "Follow us"
    },
    ar: {
      toggle: "English",
      title: "أهلًا بك",
      sub: "ماذا تريد أن تفعل؟",
      menu: "شاهد القائمة",
      menuSub: "اطلب وأرسل طلبك على واتساب",
      card: "بطاقة الولاء",
      cardSub: "اجمع الأختام واحصل على مكافأة مجانية",
      wait: "لحظة…",
      off: "هذه الصفحة غير متاحة حاليًا.",
      error: "تعذّر تحميل الصفحة. تحقق من اتصالك وحاول مرة أخرى.",
      retry: "حاول مرة أخرى",
      tag: "استمتع بالحياة، فهي لذيذة",
      follow: "تابعنا"
    }
  };
  var $ = function (id) { return document.getElementById(id); };
  var lang = "en", plan = null, failed = false;
  try {
    lang = localStorage.getItem("sg-lang") || (/^ar/i.test(navigator.language) ? "ar" : "en");
  } catch (e) {}

  function render() {
    var t = T[lang];
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    $("lang").textContent = t.toggle;
    $("title").textContent = t.title;
    $("sub").textContent = plan && plan.show ? t.sub : "";
    $("t-menu").textContent = t.menu;
    $("s-menu").textContent = t.menuSub;
    $("t-card").textContent = t.card;
    $("s-card").textContent = t.cardSub;
    $("tag").textContent = t.tag;
    $("follow").textContent = t.follow;
    $("retry").textContent = t.retry;
    $("choices").hidden = !(plan && plan.show);
    $("retry").hidden = !failed;
    $("msg").textContent = failed ? t.error : plan && plan.off ? t.off : plan && plan.show ? "" : t.wait;
  }

  function load() {
    failed = false;
    plan = null;
    render();
    CardData.settings().then(function (st) {
      plan = CardData.landing(st);
      if (plan.go) {
        // replace() so the back button doesn't bounce back here
        location.replace(plan.go);
        return;
      }
      if (plan.show) $("go-menu").href = plan.menu;
      if (st.logo_url && CardData.safeUrl(st.logo_url)) $("logo").src = CardData.safeUrl(st.logo_url);
      render();
    }, function () {
      failed = true;
      render();
    });
  }

  $("lang").onclick = function () {
    lang = lang === "en" ? "ar" : "en";
    try { localStorage.setItem("sg-lang", lang); } catch (e) {}
    render();
  };
  $("retry").onclick = load;
  load();
})();
