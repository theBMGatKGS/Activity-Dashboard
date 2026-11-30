/* Insights shared helpers (00.14.000).  One escape function for every place the Insights code puts a name, label or any
   feed-derived text into HTML.  Names come from the snapshot, contacts, projects and trips feeds, which outside senders can
   shape, so nothing but this module's output may be concatenated into innerHTML. */
(function (root) {
  'use strict';
  var MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
  function escapeHtml(v) { return v == null ? '' : String(v).replace(/[&<>"'`]/g, function (c) { return MAP[c]; }); }
  var api = { escapeHtml: escapeHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else { root.DASH = root.DASH || {}; root.DASH.iutil = api; }
})(typeof window !== 'undefined' ? window : globalThis);
