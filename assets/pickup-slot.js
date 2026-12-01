/* L'Écrin du Goût — choix du créneau de retrait en boutique (Click & Collect)
   Les créneaux sont calculés à l'heure de Paris, d'après les horaires des paramètres du thème.
   Le choix est enregistré dans les attributs du panier, visibles sur la commande dans l'admin. */
(function () {
  "use strict";

  var TZ = "Europe/Paris";

  // « 10h - 12h30 / 14h30 - 19h » → [[600, 750], [870, 1140]] (minutes depuis minuit)
  function parseRanges(text) {
    var ranges = [];
    if (!text) return ranges;
    String(text).split("/").forEach(function (part) {
      var times = [];
      part.replace(/(\d{1,2})\s*[h:]\s*(\d{2})?/gi, function (m, h, min) {
        times.push(parseInt(h, 10) * 60 + (min ? parseInt(min, 10) : 0));
        return m;
      });
      if (times.length >= 2 && times[1] > times[0]) ranges.push([times[0], times[1]]);
    });
    return ranges;
  }

  function fmtTime(minutes) {
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    return h + "h" + (m < 10 ? "0" : "") + m;
  }

  // Date et heure actuelles à Paris, quel que soit le fuseau de l'appareil du client
  function parisNow() {
    var parts = {};
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
    return {
      y: +parts.year, m: +parts.month, d: +parts.day,
      minutes: +parts.hour * 60 + +parts.minute
    };
  }

  // Jours de fermeture exceptionnelle : une date JJ/MM/AAAA par ligne (ou séparées par des virgules)
  function parseClosures(text) {
    var set = {};
    String(text || "").replace(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g, function (m, d, mo, y) {
      set[y + "-" + (+mo) + "-" + (+d)] = true;
      return m;
    });
    return set;
  }

  // Au moins 10 chiffres (06 12 34 56 78, +33 6 12 34 56 78…), seuls chiffres, espaces, points, tirets, parenthèses et + autorisés
  function validPhone(v) {
    v = String(v || "").trim();
    return /^\+?[\d\s.\-()]+$/.test(v) && v.replace(/\D/g, "").length >= 10 && v.replace(/\D/g, "").length <= 15;
  }

  function validEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || "").trim());
  }

  function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function buildDays(config) {
    var now = parisNow();
    var closures = parseClosures(config.closures);
    var days = [];
    for (var i = 0; i <= config.maxDays; i++) {
      var date = new Date(Date.UTC(now.y, now.m - 1, now.d + i));
      var key = date.getUTCFullYear() + "-" + (date.getUTCMonth() + 1) + "-" + date.getUTCDate();
      if (closures[key]) continue;
      var ranges = parseRanges(config.hours[date.getUTCDay()]);
      var earliest = i === 0 ? now.minutes + config.leadMinutes : 0;
      var slots = [];
      ranges.forEach(function (r) {
        for (var start = r[0]; start + config.slotMinutes <= r[1]; start += config.slotMinutes) {
          if (start >= earliest) slots.push(fmtTime(start) + " – " + fmtTime(start + config.slotMinutes));
        }
      });
      if (!slots.length) continue;
      var label = capitalize(new Intl.DateTimeFormat("fr-FR", {
        timeZone: "UTC", weekday: "long", day: "numeric", month: "long"
      }).format(date));
      if (i === 0) label = "Aujourd'hui · " + label;
      else if (i === 1) label = "Demain · " + label;
      days.push({ label: label, full: capitalize(new Intl.DateTimeFormat("fr-FR", {
        timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric"
      }).format(date)), slots: slots });
    }
    return days;
  }

  function saveAttributes(attributes) {
    attributes["Mode de retrait"] = "Retrait en boutique";
    return fetch("/cart/update.js", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ attributes: attributes })
    }).catch(function (err) { console.error("Pickup slot save failed", err); });
  }

  function init(root) {
    if (root.dataset.pickupReady) return;
    root.dataset.pickupReady = "1";

    var config;
    try { config = JSON.parse(root.querySelector("[data-pickup-config]").textContent); } catch (e) { return; }
    config.slotMinutes = config.slotMinutes || 45;

    var daySelect = root.querySelector("[data-pickup-day]");
    var slotSelect = root.querySelector("[data-pickup-slot]");
    var valueInput = root.querySelector("[data-pickup-value]");
    var error = root.querySelector("[data-pickup-error]");
    var days = buildDays(config);

    function option(value, label) {
      var o = document.createElement("option");
      o.value = value;
      o.textContent = label;
      return o;
    }

    daySelect.appendChild(option("", "Choisir un jour"));
    days.forEach(function (d, i) { daySelect.appendChild(option(String(i), d.label)); });
    if (!days.length) {
      daySelect.innerHTML = "";
      daySelect.appendChild(option("", "Aucun créneau disponible"));
    }

    function fillSlots() {
      slotSelect.innerHTML = "";
      var day = days[daySelect.value];
      slotSelect.appendChild(option("", day ? "Choisir un créneau" : "—"));
      slotSelect.disabled = !day;
      if (day) day.slots.forEach(function (s) { slotSelect.appendChild(option(s, s)); });
    }

    function currentValue() {
      var day = days[daySelect.value];
      return day && slotSelect.value ? day.full + " · " + slotSelect.value : "";
    }

    function sync(persist) {
      var value = currentValue();
      valueInput.value = value;
      if (value) error.hidden = true;
      if (persist) saveAttributes({ "Créneau de retrait": value });
    }

    // Restaure un créneau déjà choisi, s'il est toujours proposé
    fillSlots();
    if (config.current) {
      days.some(function (d, i) {
        if (config.current.indexOf(d.full + " · ") !== 0) return false;
        var slot = config.current.slice((d.full + " · ").length);
        if (d.slots.indexOf(slot) === -1) return false;
        daySelect.value = String(i);
        fillSlots();
        slotSelect.value = slot;
        return true;
      });
    }
    sync(false);

    daySelect.addEventListener("change", function () { fillSlots(); sync(true); });

    // Coordonnées obligatoires : enregistrées dans le panier pour figurer sur la commande
    var contacts = [
      { input: root.querySelector("[data-pickup-phone]"), error: root.querySelector("[data-pickup-phone-error]"), key: "Téléphone", valid: validPhone },
      { input: root.querySelector("[data-pickup-email]"), error: root.querySelector("[data-pickup-email-error]"), key: "E-mail", valid: validEmail }
    ].filter(function (c) { return c.input; });

    contacts.forEach(function (c) {
      c.input.addEventListener("input", function () {
        if (c.valid(c.input.value)) { c.error.hidden = true; c.input.removeAttribute("aria-invalid"); }
      });
      c.input.addEventListener("change", function () {
        var attrs = {};
        attrs[c.key] = c.input.value.trim();
        saveAttributes(attrs);
      });
      // Entrée dans le champ : ne pas soumettre le formulaire du panier
      c.input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); c.input.blur(); }
      });
    });
    slotSelect.addEventListener("change", function () { sync(true); });

    // Créneau obligatoire : pas de passage au paiement sans jour ni créneau
    var form = root.closest("form");
    if (form) {
      form.addEventListener("submit", function (e) {
        var submitter = e.submitter;
        if (submitter && submitter.name !== "checkout") return;
        var firstInvalid = null;
        if (!valueInput.value) {
          error.hidden = false;
          firstInvalid = daySelect.value ? slotSelect : daySelect;
        }
        contacts.forEach(function (c) {
          c.input.value = c.input.value.trim();
          var ok = c.valid(c.input.value);
          c.error.hidden = ok;
          if (ok) c.input.removeAttribute("aria-invalid");
          else {
            c.input.setAttribute("aria-invalid", "true");
            if (!firstInvalid) firstInvalid = c.input;
          }
        });
        if (firstInvalid) {
          e.preventDefault();
          firstInvalid.focus();
        }
      });
    }
  }

  function initAll() {
    document.querySelectorAll("[data-pickup]").forEach(init);
  }

  initAll();
  // Le panier latéral est réaffiché après chaque modification : on réinitialise le module
  new MutationObserver(initAll).observe(document.body, { childList: true, subtree: true });
})();
