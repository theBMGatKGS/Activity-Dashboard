/* Standalone insights.html trampoline: open the same-origin index.html in wall-only mode so the store (IndexedDB + BroadcastChannel, and the Data folder) and the unlock are shared, including on file://. */
(function () {
  const q = new URLSearchParams(location.search);
  q.set("view", "insights");
  q.set("standalone", "1");
  location.replace("index.html?" + q.toString());
})();
