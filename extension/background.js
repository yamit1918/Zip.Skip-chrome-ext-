// Skip to ZIP - background service worker.
//
// Owns the bundled ZIP table (data/zips.json) so it is loaded once, here, and
// never injected into web pages. Content scripts ask for one ZIP at a time via
// chrome.runtime.sendMessage. There is no network access of any kind.

const DEFAULTS = {
  enabled: true,
  jump: true,
  autofill: true,
  toast: true,
  disabledSites: [],
};

const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
  MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee",
  TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
  WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  AS: "American Samoa", GU: "Guam", MP: "Northern Mariana Islands",
  PR: "Puerto Rico", VI: "U.S. Virgin Islands", FM: "Micronesia",
  MH: "Marshall Islands", PW: "Palau",
  AA: "Armed Forces Americas", AE: "Armed Forces Europe", AP: "Armed Forces Pacific",
};

let zipsPromise = null;

function loadZips() {
  if (!zipsPromise) {
    zipsPromise = fetch(chrome.runtime.getURL("data/zips.json"))
      .then((r) => {
        if (!r.ok) throw new Error("zips.json HTTP " + r.status);
        return r.json();
      })
      .catch((err) => {
        zipsPromise = null; // allow a retry on the next request
        throw err;
      });
  }
  return zipsPromise;
}

async function lookup(zip) {
  const table = await loadZips();
  const row = table[zip];
  if (!row) return null;
  const [city, state] = row;
  return {
    city,
    state,
    stateName: STATE_NAMES[state] || state,
    country: "United States",
  };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (msg && msg.type === "lookup" && /^\d{5}$/.test(String(msg.zip))) {
    lookup(String(msg.zip))
      .then(sendResponse)
      .catch(() => sendResponse(null));
    return true; // async response
  }
  return false;
});

// ---- toolbar badge + keyboard shortcut -------------------------------------

async function refreshBadge() {
  const { enabled } = await chrome.storage.local.get({ enabled: true });
  await chrome.action.setBadgeText({ text: enabled ? "" : "OFF" });
  await chrome.action.setBadgeBackgroundColor({ color: "#b91c1c" });
  await chrome.action.setTitle({
    title: enabled ? "Skip to ZIP (on)" : "Skip to ZIP (off)",
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  // Fill in any missing settings without clobbering existing ones.
  const current = await chrome.storage.local.get(null);
  const missing = {};
  for (const [k, v] of Object.entries(DEFAULTS)) {
    if (!(k in current)) missing[k] = v;
  }
  if (Object.keys(missing).length) await chrome.storage.local.set(missing);
  refreshBadge();
});

chrome.runtime.onStartup.addListener(refreshBadge);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.enabled) refreshBadge();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-enabled") return;
  const { enabled } = await chrome.storage.local.get({ enabled: true });
  await chrome.storage.local.set({ enabled: !enabled });
});

refreshBadge();
