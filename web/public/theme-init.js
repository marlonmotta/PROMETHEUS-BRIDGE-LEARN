/* global window, document, localStorage */
(function () {
  try {
    var raw = localStorage.getItem("pbl_settings");
    var theme = raw ? JSON.parse(raw).theme : "dark";
    var resolved =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : theme === "light"
          ? "light"
          : "dark";
    document.documentElement.dataset.theme = resolved;
  } catch {
    // ignore storage failures
  }
})();
