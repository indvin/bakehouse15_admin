// Runs before first paint so the saved theme never flashes.
(function () {
  try {
    var t = localStorage.getItem("bh15-admin-theme");
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
  } catch (e) {}
})();
