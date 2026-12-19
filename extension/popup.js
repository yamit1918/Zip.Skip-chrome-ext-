const DEFAULTS = { enabled: true, jump: true, autofill: true, toast: true, disabledSites: [] };
const $ = (id) => document.getElementById(id);

let settings = { ...DEFAULTS };
let host = null; // hostname of the active tab, if it is a normal web page

function isBlocked() {
  return !!host && settings.disabledSites.some((s) => host === s || host.endsWith("." + s));
}

function render() {
  const status = $("status");
  const blocked = isBlocked();
  if (!settings.enabled) {
    status.textContent = "Off everywhere";
    status.className = "status off";
  } else if (blocked) {
    status.textContent = "Off on this site";
    status.className = "status off";
  } else {
    status.textContent = "On";
    status.className = "status on";
  }
  $("enabled").checked = settings.enabled;
  $("jump").checked = settings.jump;
  $("autofill").checked = settings.autofill;
  $("toast").checked = settings.toast;
  $("options").classList.toggle("dim", !settings.enabled);

  $("site").hidden = !host;
  if (host) $("siteBtn").textContent = blocked ? "Turn back on for " + host : "Turn off for " + host;
}

function save(patch) {
  Object.assign(settings, patch);
  chrome.storage.local.set(patch);
  render();
}

for (const key of ["enabled", "jump", "autofill", "toast"]) {
  $(key).addEventListener("change", (e) => save({ [key]: e.target.checked }));
}

$("siteBtn").addEventListener("click", () => {
  const list = settings.disabledSites.filter((s) => s !== host && !host.endsWith("." + s));
  save({ disabledSites: isBlocked() ? list : [...settings.disabledSites, host] });
});

(async () => {
  settings = { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = new URL(tab && tab.url ? tab.url : "about:blank");
    if (url.protocol === "http:" || url.protocol === "https:") host = url.hostname.toLowerCase();
  } catch (_) { /* no tab info; hide the per-site button */ }
  $("ver").textContent = "v" + chrome.runtime.getManifest().version;
  render();
})();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  for (const k of Object.keys(changes)) settings[k] = changes[k].newValue;
  render();
});
