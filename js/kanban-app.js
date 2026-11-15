/* Activity Dashboard 00.12.000 — shared Kanban board renderer (tab + standalone). */
(function (g) {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CHAN = "dash-kanban-v1";
  const OPEN0 = ["now", "next", "waiting"];

  function chicagoYmd(iso) {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
    } catch (e) { return ""; }
  }
  function chicagoTz(iso) {
    try {
      const part = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", timeZoneName: "short" }).formatToParts(new Date(iso)).find(x => x.type === "timeZoneName");
      return part && /^(CT|CST|CDT)$/.test(part.value) ? part.value : "CT";
    } catch (e) { return "CT"; }
  }
  function fmtUpdated(iso, today) {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      const hm = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }).format(d);
      const tz = chicagoTz(iso);
      const day = chicagoYmd(iso);
      if (today && day && day !== today) {
        const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "numeric", day: "numeric" }).format(d);
        return "Updated " + wd + ", " + hm + " " + tz;
      }
      return "Updated " + hm + " " + tz;
    } catch (e) { return "Updated"; }
  }
  function fmtSeedAsOf(iso) {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      const when = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
      return "Seed as of " + when + " " + chicagoTz(iso) + " (To Do capture is not live)";
    } catch (e) { return ""; }
  }
  function dueWord(todo, today) {
    if (!todo.due) return "No date";
    if (todo.overdue) return todo.overdueLabel || "Overdue";
    if (todo.due === today) return "Today";
    return todo.due.slice(5);
  }

  function createController(hooks) {
    const K = g.DASH.kanban, R = g.DASH.rules;
    const st = { open: OPEN0.slice(), sel: "", editor: null, textT: null, focusBack: "", live: "" };
    function today() { return hooks.today(); }
    function store() { return hooks.getStore(); }
    function isLocked() { return !!(hooks.locked && hooks.locked()); }
    function cards() {
      const s = store(); if (!s) return [];
      return (s.plans || []).map(p => K.planToCard(p, today())).sort((a, b) => (a.order != null && b.order != null ? a.order - b.order : 0) || a.id.localeCompare(b.id));
    }
    function toast(m) { if (hooks.toast) hooks.toast(m); }
    function guardWrite() {
      if (isLocked()) { toast(K.COPY.lockedEdit); return false; }
      return true;
    }
    async function persist() {
      await flushEditor();
      const r = hooks.saveStore ? await hooks.saveStore({ surface: "board" }) : { ok: true };
      render();
      return r;
    }
    function planById(id) { const s = store(); return s && (s.plans || []).find(p => p.id === id); }
    function recomputeOrder() {
      const s = store(); if (!s) return;
      K.COLUMNS.forEach(col => {
        s.plans.filter(p => K.effectiveColumn(p) === col.id).sort((a, b) => (a.order != null && b.order != null ? a.order - b.order : 0) || a.id.localeCompare(b.id))
          .forEach((p, i) => { p.order = i; });
      });
    }
    function maxOrder(col) {
      const s = store(); if (!s) return 0;
      const nums = s.plans.filter(p => K.effectiveColumn(p) === col).map(p => (p.order == null ? 0 : p.order));
      return nums.length ? Math.max.apply(null, nums) : -1;
    }
    function revealColumn(id) {
      if (st.open.indexOf(id) >= 0) return false;
      const next = st.open.slice();
      next[next.length - 1] = id;
      const seen = [];
      next.forEach(c => { if (seen.indexOf(c) < 0) seen.push(c); });
      const rest = K.COLUMN_IDS.filter(c => seen.indexOf(c) < 0);
      while (seen.length < 3 && rest.length) seen.push(rest.shift());
      st.open = seen.slice(0, 3);
      return true;
    }
    function expandRail(id) {
      if (revealColumn(id)) render();
    }
    function announce(msg) { st.live = msg || ""; }
    function bannerHtml(s) {
      const kicker = `<div class="kb-kicker">★ TODAY'S ONE THING</div>`;
      const tot = s && s.today_one_thing;
      if (!tot || !tot.card_id) return `<div class="kb-banner"><div class="kb-one-wrap">${kicker}<div class="kb-one">${esc(K.COPY.bannerEmpty)}</div></div><button type="button" class="kb-menu" data-kb="pick-one">Pick</button></div>`;
      const p = planById(tot.card_id);
      if (!p) return `<div class="kb-banner"><div class="kb-one-wrap">${kicker}<div class="kb-one">${esc(K.COPY.bannerMissing)}</div></div><button type="button" class="kb-menu" data-kb="pick-one">Pick</button></div>`;
      const card = K.planToCard(p, today());
      const flag = card.overdue ? ` <span class="kb-flag">Overdue</span>` : "";
      return `<div class="kb-banner"><div class="kb-one-wrap">${kicker}<div class="kb-one"><button type="button" data-kb="jump" data-id="${esc(p.id)}">${esc(p.name)}</button>${flag}</div><div class="kb-reason">${esc(tot.reason || "")}</div></div><button type="button" class="kb-menu" data-kb="pick-one">Change</button><button type="button" class="kb-menu" data-kb="clear-one">Clear</button></div>`;
    }
    function legendHtml() {
      const item = (color, label) => `<span><i class="kb-swatch" style="--kanban-accent:${color}"></i>${esc(label)}</span>`;
      return `<div class="kb-legend" aria-label="Card color legend">${item("#E54D2E","Overdue")}${item("#E0A100","Due soon")}${item("#2AA876","Due later")}${item("#8A968F","No date")}${item("#4EA8FF","Waiting 0–3d")}${item("#E0A100","Waiting 4–7d")}${item("#E54D2E","Waiting 8+d")}</div>`;
    }
    function cardHtml(card) {
      const acc = card.accent || K.accentForCard(card, today());
      const todos = (card.todos || []).filter(t => t.status !== "done");
      const doneN = (card.todos || []).length - todos.length;
      const list = todos.slice(0, 3).map(t => `<label class="kb-todo"><input type="checkbox" data-kb="tick" data-id="${esc(card.id)}" data-tid="${esc(t.id)}"><span>${esc(t.text)}</span><span class="kb-due${t.overdue ? " over" : ""}">${esc(dueWord(t, today()))}</span></label>`).join("");
      const more = todos.length > 3 ? `<div class="kb-cluster">+${todos.length - 3} more</div>` : "";
      const cluster = card.needsClustering ? `<div class="kb-cluster">${esc(K.COPY.needsClustering)}</div>` : "";
      const wait = card.column === "waiting" && card.owner_or_waiting_on ? `<div class="kb-waiton kb-waiton-acc">Waiting on ${esc(card.owner_or_waiting_on)}.</div>` : "";
      const pin = card.pinned ? `<span class="kb-pin" title="Front and center">📌</span>` : "";
      return `<article class="kb-card" draggable="true" tabindex="0" data-id="${esc(card.id)}" data-col="${esc(card.column)}" style="--kanban-accent:${esc(acc.color)}" aria-label="Kanban card">
        <div class="kb-card-top"><div class="kb-card-acct">${esc(card.account || "")}${pin}</div><span class="kb-card-tag">${esc(acc.label)}</span></div>
        <div class="kb-card-title">${esc(card.project)}</div>
        ${card.one_thing_next ? `<p class="kb-next"><span class="kb-next-lab">Next:</span> ${esc(card.one_thing_next)}</p>` : ""}
        ${cluster}${wait}
        ${card.todos.length ? `<div class="kb-prog">${card.progress.done} / ${card.progress.total}</div>` : ""}
        ${list}
        ${doneN ? `<div class="kb-done-n">${doneN} done</div>` : ""}
        ${more}
      </article>`;
    }
    function colHtml(colId, list) {
      const meta = K.COLUMNS.find(c => c.id === colId);
      const doneCls = colId === "done" ? " kb-done" : "";
      const plus = (!isLocked() && colId === "now") ? `<button type="button" class="kb-col-add" data-kb="add" data-col="now" aria-label="Add a card to Now">+</button>` : "";
      const drop = list.length ? "" : `<div class="kb-drop" data-col="${esc(colId)}">${esc(K.COPY.dropHere)}</div>`;
      const body = list.map(cardHtml).join("") + drop;
      return `<section class="kb-col${doneCls}" data-col="${esc(colId)}"><div class="kb-col-h"><h2>${esc(meta.label)}</h2><span class="kb-count">${list.length}</span>${plus}</div><div class="kb-col-body" data-col="${esc(colId)}">${body}</div></section>`;
    }
    function railHtml(colId, n) {
      const meta = K.COLUMNS.find(c => c.id === colId);
      return `<button type="button" class="kb-rail${colId === "done" ? " kb-done" : ""}" data-kb="rail" data-col="${esc(colId)}" id="expand-${esc(colId)}" aria-label="Open ${esc(meta.label)}"><span class="kb-count">${n}</span><span class="kb-rail-name">${esc(meta.label)}</span><span aria-hidden="true">‹</span></button>`;
    }
    function firstRunHtml() {
      return `<div class="kb-banner"><div class="kb-one">${esc(K.COPY.firstRun)}</div><button type="button" class="kb-add" data-kb="import">Import Kanban JSON…</button> <button type="button" class="kb-add" data-kb="example">Show example data</button></div>`;
    }
    function lockedHtml(byCol, open, rails) {
      const cols = open.map(c => {
        const meta = K.COLUMNS.find(x => x.id === c);
        const n = (byCol[c] || []).length;
        return `<section class="kb-col${c === "done" ? " kb-done" : ""}" data-col="${esc(c)}"><div class="kb-col-h"><h2>${esc(meta.label)}</h2><span class="kb-count">${n}</span></div><div class="kb-col-body" data-col="${esc(c)}"><div class="kb-drop">Locked</div></div></section>`;
      }).join("");
      const rs = rails.map(c => railHtml(c, (byCol[c] || []).length)).join("");
      return `<div class="kb-banner kb-locked-strip"><div class="kb-one">${esc(K.COPY.lockedStrip)}</div><button type="button" class="kb-add" data-kb="unlock">Unlock</button></div>
        <div class="kb-board">${cols}${rs}</div>`;
    }
    function seedLine(s) {
      if (!s || !s.kanban_seed_generated) return "";
      if (s.kanban_seed_imported_at && s.updated_at && s.updated_at !== s.kanban_seed_imported_at) return "";
      const line = fmtSeedAsOf(s.kanban_seed_generated);
      return line ? `<div class="kb-seed">${esc(line)}</div>` : "";
    }
    function snapshotEditor() {
      if (!st.editor || !$("#kb-name")) return null;
      const ae = document.activeElement;
      const todos = $$("[data-kb=etitle]").map(inp => ({
        id: inp.dataset.tid,
        title: inp.value,
        due: (($(`[data-kb=edue][data-tid="${CSS.escape(inp.dataset.tid)}"]`) || {}).value) || "",
        checked: !!(`[data-kb=etick][data-tid="${CSS.escape(inp.dataset.tid)}"]` && ($(`[data-kb=etick][data-tid="${CSS.escape(inp.dataset.tid)}"]`) || {}).checked)
      }));
      return {
        name: $("#kb-name").value, acct: $("#kb-acct").value, col: $("#kb-col").value,
        next: $("#kb-next").value, own: $("#kb-own").value, notes: $("#kb-notes").value,
        newtodo: ($("#kb-newtodo") || {}).value || "", todos,
        focus: ae && ae.id ? ae.id : (ae && ae.getAttribute && ae.getAttribute("data-kb") && ae.dataset.tid ? ae.getAttribute("data-kb") + ":" + ae.dataset.tid : ""),
        start: ae && ae.selectionStart, end: ae && ae.selectionEnd
      };
    }
    function restoreEditor(d) {
      if (!d || !$("#kb-name")) return;
      $("#kb-name").value = d.name; $("#kb-acct").value = d.acct; $("#kb-col").value = d.col;
      $("#kb-next").value = d.next; $("#kb-own").value = d.own; $("#kb-notes").value = d.notes;
      if ($("#kb-newtodo")) $("#kb-newtodo").value = d.newtodo || "";
      (d.todos || []).forEach(td => {
        const title = $(`[data-kb=etitle][data-tid="${CSS.escape(td.id)}"]`);
        const due = $(`[data-kb=edue][data-tid="${CSS.escape(td.id)}"]`);
        if (title) title.value = td.title;
        if (due) due.value = td.due;
      });
      let el = null;
      if (d.focus && d.focus.indexOf(":") > 0) {
        const parts = d.focus.split(":");
        el = $(`[data-kb="${parts[0]}"][data-tid="${CSS.escape(parts[1])}"]`);
      } else if (d.focus) el = document.getElementById(d.focus);
      if (el && typeof el.focus === "function") {
        el.focus();
        if (typeof d.start === "number" && el.setSelectionRange) {
          try { el.setSelectionRange(d.start, d.end); } catch (e) {}
        }
      }
    }
    function render() {
      const root = hooks.root; if (!root) return;
      const draft = snapshotEditor();
      const s = store();
      const locked = isLocked();
      const all = s ? cards() : [];
      const byCol = {};
      K.COLUMN_IDS.forEach(c => { byCol[c] = all.filter(x => x.column === c); });
      const updated = s ? fmtUpdated(s.updated_at, today()) : "";
      const ex = hooks.example && hooks.example() ? `<span class="chip example">EXAMPLE DATA</span>` : "";
      const open = st.open.filter((c, i, a) => a.indexOf(c) === i).slice(0, 3);
      const rails = K.COLUMN_IDS.filter(c => open.indexOf(c) < 0);
      const board = open.map(c => colHtml(c, byCol[c])).join("") + rails.map(c => railHtml(c, byCol[c].length)).join("");
      const add = locked ? "" : `<button type="button" class="kb-add" data-kb="add" data-col="now">+ Card</button>`;
      let headExtra = "";
      if (hooks.standalone) {
        const exportBtn = locked || (hooks.example && hooks.example()) ? "" : `<button type="button" class="kb-menu" data-kb="export">Export</button>`;
        headExtra = `<div class="kb-head"><span class="kb-ad">AD</span><span class="appname">Activity Dashboard</span><span class="kb-title">Kanban</span>${ex}<span class="kb-updated">${esc(updated)}</span>
          <details class="kb-menu-wrap"><summary class="kb-menu">Menu</summary><div class="kb-menu-list" role="menu">
            <button type="button" data-kb="import">Import</button>${exportBtn}
            <button type="button" data-kb="unlock">Unlock</button>
            <button type="button" data-kb="focus">Open Daily Focus</button>
          </div></details></div>`;
      } else {
        headExtra = `<div class="kb-updated" style="padding:4px 0 0">${esc(updated)}${ex ? " " + ex : ""}</div>`;
      }
      const empty = !s || !s.plans || !s.plans.length;
      root.classList.toggle("kb-locked", !!locked);
      let body;
      if (locked && !empty) body = lockedHtml(byCol, open, rails);
      else body = `${empty ? firstRunHtml() : bannerHtml(s) + legendHtml() + seedLine(s)}
        <div class="kb-board">${board}</div>${hooks.standalone ? "" : `<div style="padding:0 16px 12px">${add}</div>`}`;
      root.innerHTML = `${headExtra}${body}
        <div class="kb-live" aria-live="polite">${esc(st.live || "")}</div>
        <div id="kb-editor-slot"></div>`;
      if (!hooks.standalone && !empty && !locked && add) {
        const u = root.querySelector(".kb-updated");
        if (u) u.insertAdjacentHTML("beforeend", " " + add);
      }
      if (st.sel && !locked) {
        const el = root.querySelector(`.kb-card[data-id="${CSS.escape(st.sel)}"]`);
        if (el) { el.focus(); el.scrollIntoView({ block: "nearest" }); }
      }
      if (st.editor && !locked) {
        paintEditor();
        if (draft) restoreEditor(draft);
      } else if (locked) st.editor = null;
    }
    function paintEditor() {
      const p = planById(st.editor); if (!p) { st.editor = null; return; }
      const slot = $("#kb-editor-slot", hooks.root); if (!slot) return;
      const todos = (p.tasks || []).map(t => `<div class="kb-todo"><input type="checkbox" data-kb="etick" data-tid="${esc(t.id)}"${t.status === "completed" ? " checked" : ""}><input data-kb="etitle" data-tid="${esc(t.id)}" value="${esc(t.title)}"><input type="date" data-kb="edue" data-tid="${esc(t.id)}" value="${esc(t.due || "")}"></div>`).join("");
      slot.innerHTML = `<div class="kb-editor" id="kbeditor"><div class="kb-dlg" role="dialog" aria-modal="true" aria-labelledby="kb-ed-h" id="kb-dlg">
        <h3 id="kb-ed-h">Edit card</h3>
        <label>Project</label><input id="kb-name" value="${esc(p.name)}">
        <label>Account</label><input id="kb-acct" value="${esc(p.account || "")}">
        <label>Column</label><select id="kb-col">${K.COLUMNS.map(c => `<option value="${c.id}"${K.effectiveColumn(p) === c.id ? " selected" : ""}>${esc(c.label)}</option>`).join("")}</select>
        <label>Next action</label><input id="kb-next" value="${esc(p.one_thing_next || "")}">
        <label>Owner / waiting on</label><input id="kb-own" value="${esc(p.owner_or_waiting_on || "")}">
        <label>Notes</label><textarea id="kb-notes">${esc(p.notes || "")}</textarea>
        <div class="kb-prog">To-dos</div>${todos}
        <div class="kb-todo"><input id="kb-newtodo" placeholder="Add a to-do"><button type="button" class="kb-menu" data-kb="addtodo">Add</button></div>
        <div class="kb-actions">
          <button type="button" class="kb-add" data-kb="editsave">Save</button>
          <button type="button" class="kb-menu" data-kb="editcancel">Close</button>
          <button type="button" class="kb-menu" data-kb="openproj">Open in Projects</button>
          <button type="button" class="kb-menu" data-kb="delplan">Delete plan</button>
        </div>
        <p id="kb-err" class="kb-flag"></p>
      </div></div>`;
      const first = $("#kb-name");
      if (first && !st._skipFocus) first.focus();
      st._skipFocus = false;
    }
    function closeEditor() {
      const back = st.focusBack || st.editor;
      st.editor = null;
      st.focusBack = "";
      render();
      if (back) {
        const el = hooks.root && hooks.root.querySelector(`.kb-card[data-id="${CSS.escape(back)}"]`);
        if (el) el.focus();
      }
    }
    function applyEditorFields() {
      const p = planById(st.editor); if (!p || !$("#kb-name")) return { ok: true };
      const name = $("#kb-name").value;
      const errEl = $("#kb-err");
      const fail = m => { if (errEl) errEl.textContent = m; return { ok: false, err: m }; };
      const nerr = R.namedProblem(name, "plan"); if (nerr) return fail(nerr);
      const acct = $("#kb-acct").value.trim();
      const next = $("#kb-next").value;
      const own = $("#kb-own").value;
      const notes = $("#kb-notes").value;
      for (const s of [acct, next, own, notes]) {
        if (R.hasMoney && R.hasMoney(s)) return fail("no pricing or dollar figures in projects");
        if (R.hasEmail && R.hasEmail(s)) return fail("no email addresses in projects");
      }
      if (acct.length > 80) return fail("account is too long (80 max)");
      if (next.length > 200) return fail("next action is too long (200 max)");
      if (own.length > 200) return fail("owner / waiting on is too long (200 max)");
      if (notes.length > 2000) return fail("notes are too long (2000 max)");
      const bIds = new Set((p.buckets || []).map(b => b.id));
      const pending = [];
      for (const inp of $$("[data-kb=etitle]")) {
        const t = p.tasks.find(x => x.id === inp.dataset.tid); if (!t) continue;
        const dueInp = $(`[data-kb=edue][data-tid="${CSS.escape(t.id)}"]`);
        const copy = Object.assign({}, t, { title: inp.value.trim() || t.title, due: (dueInp && dueInp.value) || null });
        const e = R.taskProblem(copy, bIds);
        if (e) return fail(e);
        pending.push(copy);
      }
      p.name = name.trim(); p.account = acct || null; p.one_thing_next = next; p.owner_or_waiting_on = own; p.notes = notes;
      K.movePlanToColumn(p, $("#kb-col").value, today(), p.order);
      pending.forEach(copy => {
        const t = p.tasks.find(x => x.id === copy.id);
        if (t) { t.title = copy.title; t.due = copy.due; }
      });
      if (errEl) errEl.textContent = "";
      return { ok: true };
    }
    async function flushEditor() {
      if (!st.editor || !$("#kb-name")) return true;
      const r = applyEditorFields();
      return !r || r.ok;
    }
    function scheduleAutosave() {
      if (st.textT) clearTimeout(st.textT);
      st.textT = setTimeout(async () => {
        st.textT = null;
        if (!st.editor || isLocked()) return;
        st._skipFocus = true;
        const r = applyEditorFields();
        if (r && r.ok && hooks.saveStore) await hooks.saveStore();
      }, 200);
    }
    async function saveEditor() {
      if (!guardWrite()) return;
      const r = applyEditorFields();
      if (!r.ok) return;
      await persist();
    }
    function uid(pre) { return pre + "-" + Math.random().toString(36).slice(2, 8); }
    async function addCard(col) {
      if (!guardWrite()) return;
      const s = store(); if (!s) return;
      const name = hooks.prompt ? hooks.prompt("New card name") : window.prompt("New card name");
      if (!name) return;
      const e = R.namedProblem(name, "plan"); if (e) { toast(e); return; }
      const id = uid("PLAN");
      const dest = col || "now";
      const p = { id, name: name.trim(), buckets: [{ id: uid("B"), name: "To do" }], tasks: [], column: dest, order: -1, pinned: false };
      s.plans.push(p); recomputeOrder(); st.sel = id; st.editor = id; st.focusBack = id; await persist();
    }
    async function onTick(planId, tid, on) {
      if (!guardWrite()) return;
      const p = planById(planId); if (!p) return;
      const r = on ? K.tickTodo(p, tid, today()) : K.untickTodo(p, tid);
      if (r && r.allDone) toast(K.COPY.allDoneToast);
      const saved = await persist();
      if (on && saved && saved.ok && hooks.queueOutbox) hooks.queueOutbox(p, r && r.task);
    }
    function bind(root) {
      root.addEventListener("click", e => {
        const t = e.target.closest("[data-kb]"); if (!t) {
          const card = e.target.closest(".kb-card");
          if (card && !e.target.closest("input") && !e.target.closest("label.kb-todo")) {
            if (!guardWrite()) return;
            st.editor = card.dataset.id; st.focusBack = card.dataset.id; render();
          }
          return;
        }
        const act = t.dataset.kb;
        if (act === "rail") expandRail(t.dataset.col);
        if (act === "add") addCard(t.dataset.col || "now");
        if (act === "jump") { st.sel = t.dataset.id; revealColumn((planById(t.dataset.id) && K.effectiveColumn(planById(t.dataset.id))) || "now"); render(); }
        if (act === "pick-one") {
          if (!guardWrite()) return;
          const id = hooks.prompt ? hooks.prompt("Plan id or name for Today's one thing") : window.prompt("Plan id or name for Today's one thing");
          if (!id) return;
          const s = store(); const p = s.plans.find(x => x.id === id || x.name.toLowerCase() === id.toLowerCase());
          if (!p) { toast("No such plan."); return; }
          s.today_one_thing = { card_id: p.id, reason: (s.today_one_thing && s.today_one_thing.reason) || "", set_on: today() }; persist();
        }
        if (act === "clear-one") { if (!guardWrite()) return; const s = store(); s.today_one_thing = { card_id: null, reason: "", set_on: today() }; persist(); }
        if (act === "import") hooks.importJson && hooks.importJson();
        if (act === "export") hooks.exportJson && hooks.exportJson();
        if (act === "example") hooks.showExample && hooks.showExample();
        if (act === "unlock") hooks.unlock && hooks.unlock();
        if (act === "focus") { window.open("index.html?view=focus"); }
        if (act === "editcancel") closeEditor();
        if (act === "editsave") saveEditor();
        if (act === "openproj") { hooks.openProjects && hooks.openProjects(st.editor); }
        if (act === "delplan") {
          if (!guardWrite()) return;
          if (!window.confirm("Delete this plan and its to-dos?")) return;
          const s = store(); s.plans = s.plans.filter(p => p.id !== st.editor); st.editor = null; persist();
        }
        if (act === "addtodo") {
          if (!guardWrite()) return;
          const p = planById(st.editor), title = ($("#kb-newtodo") || {}).value; if (!p || !title) return;
          const probe = { id: uid("T"), title: title.trim(), bucketId: (p.buckets[0] || {}).id || null, assignees: [], status: "notStarted", percent: 0, start: null, due: null, priority: "medium", labels: [], notes: "", account: p.account || null, checklist: [], completedOn: null };
          const e = R.taskProblem ? R.taskProblem(probe, new Set((p.buckets || []).map(b => b.id))) : (R.namedProblem && R.namedProblem(title, "task"));
          if (e) { $("#kb-err").textContent = e; return; }
          p.tasks.push(probe);
          $("#kb-newtodo").value = ""; persist();
        }
      });
      root.addEventListener("input", e => {
        if (e.target && e.target.closest && e.target.closest("#kbeditor")) scheduleAutosave();
      });
      root.addEventListener("change", e => {
        const tick = e.target.closest("[data-kb=tick]");
        if (tick) { onTick(tick.dataset.id, tick.dataset.tid, tick.checked); e.stopPropagation(); }
        const et = e.target.closest("[data-kb=etick]");
        if (et) { onTick(st.editor, et.dataset.tid, et.checked); }
      });
      let dragId = null;
      root.addEventListener("dragstart", e => {
        if (isLocked()) { e.preventDefault(); return; }
        const c = e.target.closest(".kb-card"); if (!c) return;
        dragId = c.dataset.id;
        e.dataTransfer.setData("text/plain", dragId);
        e.dataTransfer.effectAllowed = "move";
      });
      root.addEventListener("dragover", e => {
        const col = e.target.closest("[data-col]"); if (!col) return;
        e.preventDefault();
        col.closest(".kb-col") && col.closest(".kb-col").classList.add("drag");
        col.classList.contains("kb-rail") && col.classList.add("drag");
      });
      root.addEventListener("dragleave", e => {
        const col = e.target.closest(".kb-col, .kb-rail"); if (col) col.classList.remove("drag");
      });
      root.addEventListener("drop", e => {
        const colEl = e.target.closest("[data-col]"); if (!colEl) return; e.preventDefault();
        $$(".kb-col, .kb-rail", root).forEach(x => x.classList.remove("drag"));
        if (!guardWrite()) return;
        const dest = colEl.dataset.col;
        const p = planById(dragId || e.dataTransfer.getData("text/plain")); if (!p) return;
        const over = e.target.closest(".kb-card");
        if (over && over.dataset.id !== p.id && planById(over.dataset.id)) {
          const sib = planById(over.dataset.id);
          p.order = (sib.order != null ? sib.order : 0) - 0.5;
          K.movePlanToColumn(p, dest, today(), p.order);
        } else {
          K.movePlanToColumn(p, dest, today(), maxOrder(dest) + 1);
        }
        recomputeOrder();
        st.sel = p.id;
        if (st.open.indexOf(dest) < 0) {
          revealColumn(dest);
          announce("Moved to " + ((K.COLUMNS.find(c => c.id === dest) || {}).label || dest) + ".");
        }
        persist();
      });
      root.addEventListener("keydown", e => {
        if (e.key === "Escape" && st.editor) { e.preventDefault(); closeEditor(); return; }
        const inEditor = e.target && e.target.closest && e.target.closest("#kbeditor");
        if (inEditor) return;
        const card = e.target.closest && e.target.closest(".kb-card"); if (!card) return;
        const p = planById(card.dataset.id); if (!p) return;
        const idx = K.COLUMN_IDS.indexOf(K.effectiveColumn(p));
        const go = col => {
          if (!guardWrite()) return;
          K.movePlanToColumn(p, col, today(), p.order);
          recomputeOrder();
          st.sel = p.id;
          if (st.open.indexOf(col) < 0) {
            revealColumn(col);
            announce("Moved to " + ((K.COLUMNS.find(c => c.id === col) || {}).label || col) + ".");
          }
          persist();
        };
        if (e.key === "[" && idx > 0) { e.preventDefault(); go(K.COLUMN_IDS[idx - 1]); }
        if (e.key === "]" && idx < K.COLUMN_IDS.length - 1) { e.preventDefault(); go(K.COLUMN_IDS[idx + 1]); }
        if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          if (!guardWrite()) return;
          e.preventDefault();
          p.order = (p.order || 0) + (e.key === "ArrowUp" ? -1.5 : 1.5);
          recomputeOrder();
          st.sel = p.id;
          persist();
        }
        if (e.key === "Enter") {
          if (!guardWrite()) return;
          e.preventDefault();
          st.editor = p.id; st.focusBack = p.id; render();
        }
      });
    }
    return { render, bind, expandRail, st, recomputeOrder, flushEditor };
  }

  function mountTab(root, hooks) {
    const ctl = createController(Object.assign({ root, standalone: false }, hooks));
    root.classList.add("kb-root");
    ctl.bind(root);
    ctl.render();
    return ctl;
  }

  g.DASH = g.DASH || {};
  g.DASH.kanbanApp = { mountTab, CHANNEL: CHAN };
})(typeof window !== "undefined" ? window : globalThis);
