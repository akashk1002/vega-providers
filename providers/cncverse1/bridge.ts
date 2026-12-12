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
      var vh
