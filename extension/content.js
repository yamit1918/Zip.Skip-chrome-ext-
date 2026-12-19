// Skip to ZIP - content script.
//
// Two features, each can be switched off in the popup:
//   1. JUMP     Tab from the street (or apt/suite) field lands on the ZIP field,
//               skipping City / State / Country / County in between.
//   2. AUTOFILL Typing or pasting a 5-digit ZIP fills the empty City, State and
//               Country fields nearby from the bundled offline ZIP table.
//
// Safety rules: never overwrites something you typed, never touches password /
// card / email / phone fields, never sends anything over the network.

(() => {
  "use strict";
  if (window.__skipToZipLoaded) return;
  window.__skipToZipLoaded = true;

  // ---------------------------------------------------------------- settings
  const DEFAULTS = {
    enabled: true,
    jump: true,
    autofill: true,
    toast: true,
    disabledSites: [],
  };
  let settings = { ...DEFAULTS };
  let siteBlocked = false;

  function topHostname() {
    try {
      const origins = location.ancestorOrigins;
      if (origins && origins.length) return new URL(origins[origins.length - 1]).hostname;
    } catch (_) { /* fall through */ }
    return location.hostname;
  }

  function computeBlocked() {
    const host = topHostname().toLowerCase();
    siteBlocked = (settings.disabledSites || []).some((s) => {
      s = String(s).toLowerCase();
      return host === s || host.endsWith("." + s);
    });
  }

  try {
    chrome.storage.local.get(DEFAULTS, (s) => {
      if (chrome.runtime.lastError) return;
      settings = { ...DEFAULTS, ...s };
      computeBlocked();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      for (const k of Object.keys(changes)) settings[k] = changes[k].newValue;
      computeBlocked();
    });
  } catch (_) { /* extension was reloaded; this orphaned script goes quiet */ }

  const isActive = () => settings.enabled && !siteBlocked;

  // ----------------------------------------------------- field classification
  const SKIP_INPUT_TYPES = new Set([
    "hidden", "password", "checkbox", "radio", "file", "submit", "button",
    "reset", "image", "range", "color", "date", "datetime-local", "month",
    "week", "time", "email", "url",
  ]);

  const AUTOCOMPLETE_ROLE = {
    "postal-code": "zip",
    "address-level2": "city",
    "address-level1": "state",
    "country": "country",
    "country-name": "country",
    "street-address": "street",
    "address-line1": "street",
    "address-line2": "unit",
    "address-line3": "unit",
  };

  const SENSITIVE = /\b(card|credit|cvv|cvc|cvn|ssn|social security|password|passcode|routing|iban|account number|email|e mail|phone|mobile|tel)\b/;

  function isVisible(el) {
    if (!el.isConnected || !el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none";
  }

  function isFormControl(el) {
    return el instanceof HTMLInputElement
      || el instanceof HTMLSelectElement
      || el instanceof HTMLTextAreaElement;
  }

  function isUsable(el) {
    if (!isFormControl(el) || el.disabled) return false;
    if (el instanceof HTMLInputElement && SKIP_INPUT_TYPES.has(el.type)) return false;
    return isVisible(el);
  }

  function labelText(el) {
    const parts = [];
    if (el.labels) for (const l of el.labels) parts.push(l.textContent);
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      for (const id of by.split(/\s+/)) {
        const n = document.getElementById(id);
        if (n) parts.push(n.textContent);
      }
    }
    return parts.join(" ");
  }

  // Normalised, lowercase, word-separated description of a field.
  function describe(el) {
    const raw = [
      el.name, el.id, el.placeholder,
      el.getAttribute("aria-label"), el.getAttribute("data-testid"),
      el.getAttribute("data-automation-id"), labelText(el),
    ].filter(Boolean).join(" ");
    return raw
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2") // camelCase -> words
      .replace(/[_\-.\[\]:]+/g, " ")
      .replace(/\s+/g, " ")
      .toLowerCase();
  }

  function roleOf(el) {
    if (!isFormControl(el)) return "other";
    const ac = (el.getAttribute("autocomplete") || "").toLowerCase().trim().split(/\s+/);
    const token = ac[ac.length - 1];
    if (/^cc-|^one-time-code$|password/.test(token)) return "other";
    if (AUTOCOMPLETE_ROLE[token]) return AUTOCOMPLETE_ROLE[token];

    const t = describe(el);
    if (SENSITIVE.test(t)) return "other";
    if (/\b(zip|postal|post ?code|postcode|zipcode)\b/.test(t)) return "zip";
    if (/\bcounty\b/.test(t)) return "county";
    if (/\bcountr(y|ies)\b/.test(t)) return "country";
    if (/\b(city|town|locality|municipality)\b/.test(t)) return "city";
    if (/\b(state|province|region)\b/.test(t)) return "state";
    if (/address.{0,8}(line)?.{0,3}[23]\b|addr ?[23]\b|\bline ?[23]\b/.test(t)) return "unit";
    if (/\bstreet\b|address.{0,8}(line)?.{0,3}1\b|addr ?1\b|\bline ?1\b/.test(t)) return "street";
    if (/\b(apt|apartment|suite|unit|floor|bldg|building)\b/.test(t)) return "unit";
    if (/\baddress\b/.test(t) && !/\b(email|e mail|ip|web|url)\b/.test(t)) return "street";
    return "other";
  }

  // Custom widgets (React-Select, MUI Autocomplete, Workday...) cannot be set by
  // writing .value, so we leave them alone rather than half-fill them.
  function isCustomCombobox(el) {
    return el.getAttribute("role") === "combobox"
      || el.getAttribute("aria-haspopup") === "listbox"
      || el.hasAttribute("aria-autocomplete");
  }

  // -------------------------------------------------------------- navigation
  function focusables(scope) {
    return Array.from(
      scope.querySelectorAll("input, select, textarea, button, a[href], [tabindex]")
    ).filter(
      (el) => !el.disabled && el.tabIndex >= 0 && isVisible(el)
    );
  }

  // Walks forward from `from`, skipping fields we are allowed to skip.
  // Returns {zip} | {blocked: true} | {end: true}
  const SKIPPABLE = new Set(["city", "state", "country", "county"]);
  const LOOKAHEAD = 10;

  function scanForZip(list, startIdx) {
    const stop = Math.min(list.length, startIdx + 1 + LOOKAHEAD);
    for (let i = startIdx + 1; i < stop; i++) {
      const el = list[i];
      const role = roleOf(el);
      if (role === "zip" && isUsable(el)) return { zip: el };
      if (!SKIPPABLE.has(role)) return { blocked: true };
    }
    return { end: true };
  }

  // Tabbing out of an Apt/Suite field only jumps if the Street field just above
  // it was actually filled in (otherwise you are just tabbing through an empty form).
  function unitFollowsFilledStreet(list, idx) {
    for (let i = idx - 1; i >= Math.max(0, idx - 3); i--) {
      if (list[i] instanceof HTMLInputElement && roleOf(list[i]) === "street") {
        return list[i].value.trim() !== "";
      }
    }
    return true; // no street field nearby: the Apt box stands alone
  }

  function findZipToJumpTo(active, role) {
    let node = active.parentElement;
    for (let depth = 0; node && depth < 8; depth++, node = node.parentElement) {
      const list = focusables(node);
      const idx = list.indexOf(active);
      if (idx < 0) continue;
      if (role === "unit" && !unitFollowsFilledStreet(list, idx)) return null;
      const res = scanForZip(list, idx);
      if (res.zip) return res.zip;
      if (res.blocked) return null; // e.g. an Apt field comes first: plain Tab
    }
    return null;
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
      if (!isActive() || !settings.jump) return;

      const active = document.activeElement;
      if (!(active instanceof HTMLInputElement) || !isUsable(active)) return;
      const role = roleOf(active);
      if (role !== "street" && role !== "unit") return;
      if (role === "street" && !active.value.trim()) return; // only jump after something was typed
      if (active.getAttribute("aria-expanded") === "true") return; // suggestion list open

      const zip = findZipToJumpTo(active, role);
      if (!zip) return;
      e.preventDefault();
      zip.focus();
      if (typeof zip.select === "function") zip.select();
    },
    true
  );

  // --------------------------------------------------------------- autofill
  const lookupCache = new Map();
  const filledByUs = new WeakMap(); // element -> value we wrote

  async function lookup(zip) {
    if (lookupCache.has(zip)) return lookupCache.get(zip);
    let info = null;
    try {
      info = await chrome.runtime.sendMessage({ type: "lookup", zip });
    } catch (_) { /* extension reloaded or worker unavailable */ }
    if (info) lookupCache.set(zip, info);
    return info;
  }

  function nativeSetter(el) {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    return Object.getOwnPropertyDescriptor(proto, "value").set;
  }

  // The prototype setter + real events is what makes React/Vue-controlled
  // inputs accept the value instead of reverting it on re-render.
  function setValue(el, value) {
    nativeSetter(el).call(el, value);
    filledByUs.set(el, el.value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  const PLACEHOLDER_OPTION = /^\s*(-+|select|choose|please|pick|state|country|province)/i;

  function isOverwritable(el) {
    if (filledByUs.get(el) === el.value) return true; // our own earlier fill
    if (el instanceof HTMLSelectElement) {
      if (el.selectedIndex <= 0) return true; // browser default / placeholder
      const opt = el.options[el.selectedIndex];
      return !el.value || PLACEHOLDER_OPTION.test(opt.text);
    }
    return el.value.trim() === "";
  }

  function stateOptionMatches(opt, abbr, name) {
    const val = opt.value.trim();
    const txt = opt.text.trim();
    const up = (s) => s.toUpperCase();
    const lo = (s) => s.toLowerCase();
    if (up(val) === abbr || up(txt) === abbr) return true;
    if (lo(val) === lo(name) || lo(txt) === lo(name)) return true;
    if (new RegExp("\\(" + abbr + "\\)$", "i").test(txt)) return true;      // "Texas (TX)"
    if (new RegExp("^" + abbr + "\\s*[-\u2013\u2014:]\\s", "i").test(txt)) return true; // "TX - Texas"
    if (lo(txt).startsWith(lo(name) + " ") && /\b[A-Z]{2}\b/.test(txt) && txt.includes(abbr)) return true;
    return false;
  }

  function countryOptionMatches(opt) {
    const v = opt.value.trim().toLowerCase();
    const t = opt.text.trim().toLowerCase();
    return ["us", "usa", "united states", "united states of america", "u.s.", "u.s.a."]
      .some((c) => v === c || t === c);
  }

  function fillState(el, info) {
    if (el instanceof HTMLSelectElement) {
      const opt = Array.from(el.options).find((o) => stateOptionMatches(o, info.state, info.stateName));
      if (!opt) return false;
      setValue(el, opt.value);
      return true;
    }
    if (el.maxLength > 0 && el.maxLength < 2) return false;
    setValue(el, info.state);
    return true;
  }

  function fillCountry(el, info) {
    if (el instanceof HTMLSelectElement) {
      const opt = Array.from(el.options).find(countryOptionMatches);
      if (!opt) return false;
      setValue(el, opt.value);
      return true;
    }
    setValue(el, el.maxLength > 0 && el.maxLength < 3 ? "US" : info.country);
    return true;
  }

  function extractZip(value) {
    const m = /^\s*(\d{5})(?:[-\s]?\d{4})?\s*$/.exec(value || "");
    return m ? m[1] : null;
  }

  // Find the smallest ancestor of the ZIP field that also holds City or State.
  function fillScope(zipEl) {
    let node = zipEl.parentElement;
    for (let depth = 0; node && depth < 8; depth++, node = node.parentElement) {
      const roles = Array.from(node.querySelectorAll("input, select"))
        .filter(isUsable).map(roleOf);
      if (roles.includes("city") || roles.includes("state")) return node;
    }
    return null;
  }

  async function autofillFromZip(zipEl) {
    if (!isActive() || !settings.autofill) return;
    const zip = extractZip(zipEl.value);
    if (!zip) return;
    const info = await lookup(zip);
    if (!info || extractZip(zipEl.value) !== zip) return; // stale or unknown ZIP

    const scope = fillScope(zipEl);
    if (!scope) return;

    const controls = Array.from(scope.querySelectorAll("input, select")).filter(isUsable);
    const zi = controls.indexOf(zipEl);
    const best = {}; // role -> nearest control to the ZIP field
    controls.forEach((el, i) => {
      const role = roleOf(el);
      if (role !== "city" && role !== "state" && role !== "country") return;
      const dist = Math.abs(i - zi);
      if (!best[role] || dist < best[role].dist) best[role] = { el, dist };
    });

    const filled = [];
    const manual = [];
    for (const role of ["city", "state", "country"]) {
      const target = best[role] && best[role].el;
      if (!target) continue;
      if (role !== "city" && isCustomCombobox(target)) { manual.push(role); continue; }
      if (!isOverwritable(target)) continue;
      let ok = false;
      if (role === "city") {
        setValue(target, info.city);
        ok = true;
      } else if (role === "state") {
        ok = fillState(target, info);
      } else {
        ok = fillCountry(target, info);
      }
      (ok ? filled : manual).push(role);
    }
    if (filled.length || manual.length) showToast(filled, manual, info);
  }

  const onZipEvent = (e) => {
    const el = e.target;
    if (!isFormControl(el) || el instanceof HTMLSelectElement) return;
    if (roleOf(el) !== "zip") return;
    autofillFromZip(el);
  };
  document.addEventListener("input", onZipEvent, true);
  document.addEventListener("change", onZipEvent, true);

  // ------------------------------------------------------------------ toast
  let toastHost = null;
  let toastTimer = null;

  function showToast(filled, manual, info) {
    if (!settings.toast || window.top !== window) return; // top frame only
    const label = { city: "City", state: "State", country: "Country" };
    let msg = filled.length
      ? "Filled " + filled.map((r) => label[r]).join(", ") + " \u2192 " + info.city + ", " + info.state
      : "";
    if (manual.length) {
      msg += (msg ? " \u00b7 " : "") + "Pick " + manual.map((r) => label[r]).join(", ") + " yourself";
    }
    if (!toastHost) {
      toastHost = document.createElement("div");
      toastHost.setAttribute("data-skip-to-zip", "toast");
      toastHost.style.cssText = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;pointer-events:none;";
      const root = toastHost.attachShadow({ mode: "closed" });
      const box = document.createElement("div");
      box.style.cssText =
        "font:13px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;background:#0f172a;color:#f8fafc;" +
        "padding:9px 13px;border-radius:9px;box-shadow:0 6px 24px rgba(0,0,0,.28);" +
        "opacity:0;transform:translateY(6px);transition:opacity .15s,transform .15s;max-width:320px;";
      root.appendChild(box);
      toastHost._box = box;
    }
    if (!toastHost.isConnected) document.documentElement.appendChild(toastHost);
    const box = toastHost._box;
    box.textContent = "Skip to ZIP: " + msg;
    requestAnimationFrame(() => { box.style.opacity = "1"; box.style.transform = "none"; });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      box.style.opacity = "0";
      setTimeout(() => toastHost && toastHost.remove(), 200);
    }, 2600);
  }
})();
