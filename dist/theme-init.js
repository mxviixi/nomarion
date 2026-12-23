(function () {
  var saved;
  try {
    saved = localStorage.getItem("nomarion-theme");
  } catch (_) {
    // System appearance still works when device storage is unavailable.
  }
  var theme =
    saved === "light" || saved === "dark"
      ? saved
      : matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";

  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#15171b" : "#f7f8fa");
})();
