import { ProviderContext } from "../types";

/**
- The bridge is per-user: users run the CNCVerse Bridge app (or a self-hosted
- server) and paste its addon URL. There is deliberately no shared default.
 */
export const SETUP_FILTER = "other|__setup__";
/** Tapping this entry opens the CNCVerse page so the user can copy their addon link. */
export const SETUP_HELP_FILTER = "other|__setup_help__";

export const HELP_URL = "https://cncverse.dpdns.org/";

export const SETUP_HINT =
  "CNCVerse: set your bridge manifest URL in Provider Manager > CNCVerse > settings " +
  "(CNCVerse Bridge app > Server tab, the URL ends in /manifest.json) and make sure the bridge is running.";

/**
- Runs inside the CNCVerse page. The site builds the profile manifest URL in
- `currentManifestUrl` and its install button points at the `stremio://` form;
- this rewrites that button to hand the https URL back to Vega instead, so the
- user never has to copy and paste it.
 */
const SETUP_SCRIPT = `(function () {
  if (window.__vegaCncSetup) return;
  window.__vegaCncSetup = true;

  function send(url) {
    if (!url || !window.ReactNativeWebView) return;
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        __waf: true,
        data: JSON.stringify({ cncverseManifest: url })
      }));
    } catch (e) {}
  }

  function manifestUrl() {
    var url = "";
    try { url = window.currentManifestUrl || ""; } catch (e) {}
    if (!url) {
      var btn = document.getElementById("install-btn");
      if (btn && btn.href) url = String(btn.href);
    }
    if (!url) {
      var pid = "";
      try { pid = window.pid || ""; } catch (e) {}
      if (pid) url = location.protocol + "//" + location.host + "/u/" + encodeURIComponent(pid) + "/manifest.json";
    }
    url = String(url || "").replace(/^stremio:\\/\\//i, "https://");
    if (!url || /\\s/.test(url) || url.indexOf("<") !== -1) return "";
    if (!/\\/manifest\\.json$/i.test(url)) return "";
    return url;
  }

  var sent = false;
  function saveAndSend() {
    var url = manifestUrl();
    if (!url) return;
    if (typeof window.markProfileUsed === "function") {
      try { window.markProfileUsed(); } catch (e) {}
    }
    function go() {
      if (sent) return;
      sent = true;
      send(url);
    }
    // The site's own button saves the Dev's Choice selection before handing the
    // link out; do the same, but never wait forever on that request.
    if (typeof window.withSavedSelection === "function") {
      try { window.withSavedSelection(go); } catch (e) { go(); }
      setTimeout(go, 4000);
    } else {
      go();
    }
  }

  // The welcome sheet opens on first visit and covers the install button.
  // Dismiss it as a guest (same as its own close button) so the button is
  // reachable; never touch a sign-in sheet the user opened themselves.
  function dismissWelcome() {
    try {
      if (window.authMode !== "welcome") return;
      var modal = document.getElementById("auth-modal");
      if (!modal || !modal.classList.contains("open")) return;
      if (typeof window.continueAsGuest === "function") window.continueAsGuest();
      else if (typeof window.closeAuthModal === "function") window.closeAuthModal(true);
    } catch (e) {}
  }

  // Bring "Save to Vega" into view once the sheet is out of the way.
  var revealed = false;
  function reveal() {
    if (revealed) return;
    var btn = document.getElementById("install-btn");
    if (!btn) return;
    try {
      var modal = document.getElementById("auth-modal");
      if (modal && modal.classList.contains("open")) return;
      var vh = window.innerHeight || 0;
      var rect = btn.getBoundingClientRect();
      if (vh && rect.top >= 0 && rect.bottom <= vh) {
        revealed = true;
        return;
      }
      btn.scrollIntoView({ block: "center", behavior: "smooth" });
      revealed = true;
    } catch (e) {}
  }

  function patch() {
    dismissWelcome();
    var btn = document.getElementById("install-btn");
    if (btn) {
      if (btn.getAttribute("data-vega-save") !== "1") {
        btn.setAttribute("data-vega-save", "1");
        btn.onclick = function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          if (ev && ev.stopPropagation) ev.stopPropagation();
          saveAndSend();
          return false;
        };
      }
      var label = document.getElementById("install-btn-text");
      if (label && label.textContent !== "Save to Vega") label.textContent = "Save to Vega";
    }
    // Profile cards on the hub use this helper; make them save too.
    if (typeof window.installProfileStremio === "function" && !window.installProfileStremio.__vegaSave) {
      window.installProfileStremio = function (profileId) {
        if (typeof window.markProfileUsed === "function") {
          try { window.markProfileUsed(profileId); } catch (e) {}
        }
        send(location.protocol + "//" + location.host + "/u/" + encodeURIComponent(profileId) + "/manifest.json");
      };
      window.installProfileStremio.__vegaSave = true;
    }
    reveal();
  }

  patch();
  setInterval(patch, 500);
})(); true;`;

/** Pulls the manifest URL out of whatever shape openWebView returns. */
function readSetupUrl(result: any): string {
  let payload: any = result?.data;
  for (let depth = 0; depth < 5; depth++) {
    if (typeof payload === "string") {
      try {
        payload = JSON.parse(payload);
      } catch {
        return "";
      }
    }
    if (!payload || typeof payload !== "object") return "";
    const candidate = payload.cncverseManifest;
    if (typeof candidate === "string") {
      const url = candidate.trim();
      return /^https?:\/\/[^\s<>]+\/manifest\.json$/i.test(url) ? url : "";
    }
    payload = payload.data;
  }
  return "";
}

/**
- Opens the CNCVerse page and waits for the user to tap "Save to Vega" there.
- The manifest URL is stored in settings automatically; returns "" when the
- dialog was cancelled or the page could not be opened.
 */
export async function openSetupPage(providerContext: ProviderContext): Promise<string> {
  const openWebView = providerContext?.openWebView;
  if (typeof openWebView !== "function") return "";
  try {
    const result = await openWebView(HELP_URL, {
      title: "Configure the settings",
      description: "Click Save to Vega to add.",
      force: true,
      injectedJavaScript: SETUP_SCRIPT,
    });
    const url = readSetupUrl(result);
    if (!url) return "";
    await providerContext.kvStore?.set("cncverse1_bridgeUrl", url);
    return url;
  } catch {
    // Cancelled or blocked: callers fall back to the settings hint.
    return "";
  }
}

/**
- Accepts whatever the bridge app shows the user — a full addon URL such as
- `http://192.168.1.5:8080/manifest.json`, a `stremio://` install link, a
- manifest URL with a trailing slash or query — and returns the base URL the
- rest of the provider appends paths to. Returns "" when it is not a URL.
 */
export function normalizeBridge(value: unknown): string {
  let base = String(value || "").trim();
  if (!base) return "";
  base = base.replace(/^stremio:\/\//i, "https://");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(base)) base = `https://${base}`;
  base = base
    .split("#")[0]
    .split("?")[0]
    .replace(/\/+$/, "")
    .replace(/\/manifest\.json$/i, "")
    .replace(/\/+$/, "");
  if (/\s/.test(base)) return "";
  return /^https?:\/\/[^/]+(\/.*)?$/i.test(base) ? base : "";
}

/** The bridge base URL saved in settings, or "" until the user sets one. */
export async function getBridge(providerContext: ProviderContext): Promise<string> {
  let custom: unknown = "";
  try {
    custom = await providerContext.kvStore?.get<string>("cncverse1_bridgeUrl");
  } catch {
    custom = "";
  }
  return normalizeBridge(custom);
}

/** Reads one saved setting, falling back when unset or unavailable. */
export async function readSetting<T>(providerContext: ProviderContext, key: string, fallback: T): Promise<T> {
  try {
    const value = await providerContext.kvStore?.get<T>(key);
    return value === undefined || value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

/** Catalog refs the user chose to hide (empty = show every catalog). */
export async function hiddenCatalogs(providerContext: ProviderContext): Promise<string[]> {
  const value = await readSetting<string[]>(providerContext, "cncverse1_hideCatalogs", []);
  return Array.isArray(value) ? value.filter(item => typeof item === "string" && item) : [];
}

/** Blank-title lookups cost one /meta request each, so they can be disabled. */
export async function lookupTitlesEnabled(providerContext: ProviderContext): Promise<boolean> {
  return (await readSetting<boolean>(providerContext, "cncverse1_lookupTitles", true)) !== false;
}

export const RESOLUTIONS = ["2160", "1080", "720", "480", "360"];

/** Null means "do not filter" (the user cleared every option). */
export async function allowedResolutions(providerContext: ProviderContext): Promise<string[] | null> {
  const value = await readSetting<string[]>(providerContext, "cncverse1_resolutions", RESOLUTIONS);
  if (!Array.isArray(value)) return null;
  const list = value.filter(item => typeof item === "string" && item);
  return list.length ? list : null;
}

/**
- Vega passes a single opaque string between posts -> meta -> stream, so the
- Stremio media type is carried alongside the addon id: `other|cnc:...`.
 */
export function makeRef(type: string, id: string): string {
  return `${type}|${id}`;
}

export function parseRef(link: string): { type: string; id: string } {
  const value = String(link || "").trim();
  const index = value.indexOf("|");
  if (index === -1) return { type: "other", id: value };
  return { type: value.slice(0, index), id: value.slice(index + 1) };
}

function decodeUtf8(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i++];
    let cp = b;
    if (b >= 0xf0 && i + 2 < bytes.length) {
      cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    } else if (b >= 0xe0 && i + 1 < bytes.length) {
      cp = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    } else if (b >= 0xc0 && i < bytes.length) {
      cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    }
    if (cp > 0xffff) {
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      out += String.fromCharCode(cp);
    }
  }
  return out;
}

function toObject(data: unknown): any {
  if (typeof data === "string") return JSON.parse(data);
  if (data && typeof data === "object") {
    if (ArrayBuffer.isView(data)) {
      const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      return JSON.parse(decodeUtf8(view));
    }
    if (typeof ArrayBuffer !== "undefined" &&
