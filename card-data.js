/* The customer's loyalty card, read from this business's database (Supabase).
   The key below is the PUBLIC one: it can only read the settings, open a card
   by phone and create a card. Each business has its own database, so only
   these two lines change per business. */
var DB = {
  url: "https://srzyparhlmhqwbdwzeyq.supabase.co",
  key: "sb_publishable_ZQPKImnWMVnlWaXIrkdvDw_0iu2e5Cl"
};

var CardData = (function () {
  function call(path, body) {
    var opts = { headers: { apikey: DB.key }, cache: "no-store" };
    if (body) {
      opts.method = "POST";
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch(DB.url + "/rest/v1/" + path, opts).then(
      function (r) {
        return r.text().then(function (t) {
          var data = null;
          try { data = t ? JSON.parse(t) : null; } catch (e) {}
          if (r.ok) return data;
          var err = new Error((data && data.message) || "db " + r.status);
          err.db = !!(data && data.message) && r.status < 500;
          throw err;
        });
      },
      function () {
        var err = new Error("network");
        err.db = false;
        throw err;
      }
    );
  }

  // Goal, reward and whether the card is switched on.
  function settings() {
    return call(
      "settings?select=business_name,business_name_ar,logo_url,stamps_goal,reward_text,reward_text_ar,loyalty_on,menu_on,menu_url,card_url&id=eq.1"
    ).then(function (rows) {
      return (rows && rows[0]) || {};
    });
  }

  // The card for this phone, or null when the phone has no card yet.
  function getCard(phone) {
    return call("rpc/get_card", { p_phone: cleanPhone(phone) });
  }

  // Make the card (if the phone already has one, that one comes back).
  function createCard(name, phone) {
    return call("rpc/create_card", { p_name: String(name || "").trim(), p_phone: cleanPhone(phone) });
  }

  function cleanPhone(s) {
    return String(s || "").replace(/\D/g, "");
  }
  function validPhone(s) {
    var d = cleanPhone(s);
    return d.length >= 7 && d.length <= 15;
  }

  // Goal from the owner's settings: a whole number from 1 to 100 (9 if unset).
  function goalOf(st) {
    var g = Math.floor(Number(st && st.goal != null ? st.goal : st && st.stamps_goal));
    return g >= 1 && g <= 100 ? g : 9;
  }

  function stampsOf(card, goal) {
    var s = Math.floor(Number(card && card.stamps)) || 0;
    return Math.max(0, Math.min(goal, s));
  }

  // "3 more stamps for Free crepe" / "Your free treat is ready!"
  function leftText(stamps, goal, reward, lang) {
    var left = goal - stamps;
    if (lang === "ar") {
      if (left <= 0) return reward ? "مكافأتك جاهزة: " + reward : "مكافأتك جاهزة!";
      var w = left === 1 ? "ختم واحد" : left === 2 ? "ختمان" : left <= 10 ? left + " أختام" : left + " ختمًا";
      return "باقي " + w + (reward ? " للحصول على " + reward : " لمكافأتك");
    }
    if (left <= 0) return reward ? "Your reward is ready: " + reward : "Your free treat is ready!";
    return left + " more " + (left === 1 ? "stamp" : "stamps") + " for " + (reward || "a free treat");
  }

  // A web address from settings, only if it is a full https:// address.
  function safeUrl(u) {
    var s = String(u || "").trim();
    return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s.replace(/\/+$/, "") : "";
  }

  // Where the menu is, or "" when the menu is off or has no address.
  function menuLink(st) {
    return st && st.menu_on !== false ? safeUrl(st.menu_url) : "";
  }

  // What the QR landing page does:
  //   both parts on  -> show two buttons
  //   only one on    -> go straight to it
  //   none on        -> say it isn't available
  function landing(st) {
    var menu = menuLink(st), card = !!st && st.loyalty_on !== false;
    if (menu && card) return { show: true, menu: menu, card: "/" };
    if (menu) return { go: menu };
    if (card) return { go: "/" };
    return { off: true };
  }

  // The menu's "My loyalty card" button adds the customer's saved phone and
  // name after "#", e.g. "#phone=70123456&name=Rana", so the card opens with
  // no typing. Returns { phone, name } or null when there is no valid phone.
  function fromLink(hash) {
    var q = String(hash || "").replace(/^#/, ""), out = { phone: "", name: "" };
    q.split("&").forEach(function (part) {
      var i = part.indexOf("="), k = i < 0 ? part : part.slice(0, i), v = i < 0 ? "" : part.slice(i + 1);
      try { v = decodeURIComponent(v.replace(/\+/g, " ")); } catch (e) { v = ""; }
      if (k === "phone") out.phone = cleanPhone(v);
      if (k === "name") out.name = v.replace(/\s+/g, " ").trim().slice(0, 80);
    });
    return validPhone(out.phone) ? out : null;
  }

  return {
    fromLink: fromLink,
    settings: settings, getCard: getCard, createCard: createCard,
    cleanPhone: cleanPhone, validPhone: validPhone, goalOf: goalOf,
    stampsOf: stampsOf, leftText: leftText,
    safeUrl: safeUrl, menuLink: menuLink, landing: landing
  };
})();

if (typeof module !== "undefined") module.exports = { CardData: CardData, DB: DB };
