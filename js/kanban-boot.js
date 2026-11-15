/* Standalone kanban.html trampoline: open the same-origin index.html board so the store (IndexedDB + BroadcastChannel, and the Data folder) is shared, including on file://. */
(function () {
  const q = new URLSearchParams(location.search);
  q.set("view", "kanban");
  q.set("standalone", "1");
  location.replace("index.html?" + q.toString());
})();
