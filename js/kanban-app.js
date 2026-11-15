/* Activity Dashboard 00.12.000 — shared Kanban board renderer (tab + standalone). */
(function (g) {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CHAN = "dash-kanban-v1";
  const OPEN0 = ["now", "next", "waiting"];

  function fmtUpdated(iso) {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      const opt = { timeZone: "America/Chicago" };
      const hm = new Intl.DateTimeFormat("en-US", Object.assign({ hour: "numeric", minute: "2-digit" }, opt)).format(d);
      const part = new Intl.DateTimeFormat("en-US", Object.assign({ timeZoneName: "short" }, opt)).formatToParts(d).find(x => x.type === "timeZoneName");
      const tz = part && /^(CT|CST|CDT)$/.test(part.value) ? part.value : "CT";
      return "Updated " + hm + " " + tz;
    } catch (e) { return "Updated"; }
  }
  function dueWord(todo, today) {
    if (!todo.due) return "No date";
    if (todo.overdue) return todo.overdueLabel || "Overdue";
    if (todo.due === today) return "Today";
    return todo.due.slice(5);
  }

  function createController(hooks) {
    const K = g.DASH.kanban, R = g.DASH.rules;
    const st = { open: OPEN0.slice(), sel: "", editor: null, textT: null };
    function today() { return hooks.today(); }
    function store() { return hooks.getStore(); }
    function cards() {
      const s = store(); if (!s) return [];
      return (s.plans || []).map(p => K.planToCard(p, today())).sort((a, b) => (a.order != null && b.order != null ? a.order - b.order : 0) || a.id.localeCompare(b.id));
    }
    function toast(m) { if (hooks.toast) hooks.toast(m); }
    async function persist() { if (hooks.saveStore) await hooks.saveStore(); render(); }
    function planById(id) { const s = store(); return s && (s.plans || []).find(p => p.id === id); }
    function recomputeOrder() {
      const s = store(); if (!s) return;
      K.COLUMNS.forEach(col => {
        s.plans.filter(p => K.effectiveColumn(p) === col.id).sort((a, b) => (a.order != null && b.order != null ? a.order - b.order : 0) || a.id.localeCompare(b.id))
          .forEach((p, i) => { p.order = i; });
      });
    }
    function expandRail(id) {
      if (st.open.indexOf(id) >= 0) return;
      const next = st.open.slice();
      next[next.length - 1] = id;
      // keep unique, fill from default if needed
      const seen = [];
      next.forEach(c => { if (seen.indexOf(c) < 0) seen.push(c); });
      const rest = K.COLUMN_IDS.filter(c => seen.indexOf(c) < 0);
      while (seen.length < 3 && rest.length) seen.push(rest.shift());
      st.open = seen.slice(0, 3);
      render();
    }
    function bannerHtml(s) {
      const tot = s && s.today_one_thing;
      if (!tot || !tot.card_id) return `<div class="kb-banner"><div class="kb-one">${esc(K.COPY.bannerEmpty)}</div><button type="button" class="kb-menu" data-kb="pick-one">Pick</button></div>`;
      const p = planById(tot.card_id);
      if (!p) return `<div class="kb-banner"><div class="kb-one">${esc(K.COPY.bannerMissing)}</div><button type="button" class="kb-menu" data-kb="pick-one">Pick</button></div>`;
      const card = K.planToCard(p, today());
      const flag = card.overdue ? ` <span class="kb-flag">Overdue</span>` : "";
      return `<div class="kb-banner"><div class="kb-one">Today's one thing: <button type="button" data-kb="jump" data-id="${esc(p.id)}">${esc(p.name)}</button>${flag}</div><div class="kb-reason">${esc(tot.reason || "")}</div><button type="button" class="kb-menu" data-kb="pick-one">Change</button><button type="button" class="kb-menu" data-kb="clear-one">Clear</button></div>`;
    }
    function legendHtml() {
      const item = (color, label) => `<span><i class="kb-swatch" style="--kanban-accent:${color}"></i>${esc(label)}</span>`;
      return `<div class="kb-legend" aria-label="Card color legend">${item("#E54D2E","Overdue")}${item("#E0A100","Due soon")}${item("#2AA876","Due later")}${item("#8A968F","No date")}${item("#4EA8FF","Waiting 0–3d")}${item("#E0A100","Waiting 4–7d")}${item("#E54D2E","Waiting 8+d")}</div>`;
    }
    function cardHtml(card) {
      const acc = card.accent || K.accentForCard(card, today());
      const hidden = hooks.locked && hooks.locked();
      const todos = (card.todos || []).filter(t => t.status !== "done");
      const doneN = (card.todos || []).length - todos.length;
      const list = todos.map(t => `<label class="kb-todo"><input type="checkbox" data-kb="tick" data-id="${esc(card.id)}" data-tid="${esc(t.id)}"><span>${esc(t.text)}</span><span class="kb-due${t.overdue ? " over" : ""}">${esc(dueWord(t, today()))}</span></label>`).join("");
      const more = "";
      const cluster = card.needsClustering ? `<div class="kb-cluster">${esc(K.COPY.needsClustering)}</div>` : "";
      const wait = card.column === "waiting" && card.owner_or_waiting_on ? `<div class="kb-waiton">Waiting on ${esc(card.owner_or_waiting_on)}.</div>` : "";
      const pin = card.pinned ? `<span class="kb-pin" title="Front and center">📌</span>` : "";
      return `<article class="kb-card" draggable="${hidden ? "false" : "true"}" tabindex="0" data-id="${esc(card.id)}" data-col="${esc(card.column)}" style="--kanban-accent:${esc(acc.color)}" aria-label="${esc(card.project)}">
        <div class="kb-card-top"><div class="kb-card-acct">${esc(card.account || "")}${pin}</div><span class="kb-card-tag">${esc(acc.label)}</span></div>
        <div class="kb-card-title">${esc(hidden ? "••••" : card.project)}</div>
        ${card.one_thing_next ? `<p class="kb-next">${esc(card.one_thing_next)}</p>` : ""}
        ${cluster}${wait}
        ${card.todos.length ? `<div class="kb-prog">${card.progress.done} / ${card.progress.total}</div>` : ""}
        ${hidden ? "" : list}
        ${doneN ? `<div class="kb-waiton">${doneN} done</div>` : ""}
        ${more}
      </article>`;
    }
    function colHtml(colId, list) {
      const meta = K.COLUMNS.find(c => c.id === colId);
      const doneCls = colId === "done" ? " kb-done" : "";
      const body = list.map(cardHtml).join("") + `<div class="kb-drop" data-col="${esc(colId)}">${list.length ? "" : esc(K.COPY.dropHere)}</div>`;
      return `<section class="kb-col${doneCls}" data-col="${esc(colId)}"><div class="kb-col-h"><h2>${esc(meta.label)}</h2><span class="kb-count">${list.length}</span></div><div class="kb-col-body" data-col="${esc(colId)}">${body}</div></section>`;
    }
    function railHtml(colId, n) {
      const meta = K.COLUMNS.find(c => c.id === colId);
      return `<button type="button" class="kb-rail${colId === "done" ? " kb-done" : ""}" data-kb="rail" data-col="${esc(colId)}" id="expand-${esc(colId)}" aria-label="Open ${esc(meta.label)}"><span class="kb-count">${n}</span><span class="kb-rail-name">${esc(meta.label)}</span><span aria-hidden="true">‹</span></button>`;
    }
    function firstRunHtml() {
      return `<div class="kb-banner"><div class="kb-one">${esc(K.COPY.firstRun)}</div><button type="button" class="kb-add" data-kb="import">Import Kanban JSON…</button> <button type="button" class="kb-add" data-kb="example">Show example data</button></div>`;
    }
    function render() {
      const root = hooks.root; if (!root) return;
      const s = store();
      const locked = hooks.locked && hooks.locked();
      const all = s ? cards() : [];
      const byCol = {};
      K.COLUMN_IDS.forEach(c => { byCol[c] = all.filter(x => x.column === c); });
      const updated = s ? fmtUpdated(s.updated_at, R) : "";
      const ex = hooks.example && hooks.example() ? `<span class="chip example">EXAMPLE DATA</span>` : "";
      const open = st.open.filter((c, i, a) => a.indexOf(c) === i).slice(0, 3);
      const rails = K.COLUMN_IDS.filter(c => open.indexOf(c) < 0);
      const board = open.map(c => colHtml(c, byCol[c])).join("") + rails.map(c => railHtml(c, byCol[c].length)).join("");
      const add = locked ? "" : `<button type="button" class="kb-add" data-kb="add">+ Card</button>`;
      let headExtra = "";
      if (hooks.standalone) {
        headExtra = `<div class="kb-head"><span class="kb-ad">AD</span><span class="appname">Activity Dashboard</span><span class="kb-title">Kanban</span>${ex}<span class="kb-updated">${esc(updated)}</span>
          <button type="button" class="kb-menu" data-kb="import">Import</button><button type="button" class="kb-menu" data-kb="export">Export</button>
          <button type="button" class="kb-menu" data-kb="unlock">Unlock</button><button type="button" class="kb-menu" data-kb="focus">Open Daily Focus</button></div>`;
      } else {
        headExtra = `<div class="kb-updated" style="padding:4px 0 0">${esc(updated)}${ex ? " " + ex : ""}${add ? " " : ""}</div>`;
      }
      const empty = !s || !s.plans || !s.plans.length;
      root.classList.toggle("kb-locked", !!locked);
      root.innerHTML = `${headExtra}${empty && !hooks.standalone ? firstRunHtml() : (empty ? firstRunHtml() : bannerHtml(s) + legendHtml())}
        <div class="kb-board">${board}</div>${hooks.standalone ? "" : `<div style="padding:0 16px 12px">${add}</div>`}
        <div id="kb-editor-slot"></div>`;
      if (hooks.standalone && empty === false && !document.querySelector(".kb-banner + .kb-legend, .kb-legend")) { /* ok */ }
      if (!hooks.standalone && !empty) {
        const u = root.querySelector(".kb-updated");
        if (u && add) u.insertAdjacentHTML("beforeend", " " + add);
      }
      if (st.sel) { const el = root.querySelector(`.kb-card[data-id="${CSS.escape(st.sel)}"]`); if (el) { el.focus(); el.scrollIntoView({ block: "nearest" }); } }
      if (st.editor) paintEditor();
    }
    function paintEditor() {
      const p = planById(st.editor); if (!p) { st.editor = null; return; }
      const slot = $("#kb-editor-slot", hooks.root); if (!slot) return;
      const todos = (p.tasks || []).map(t => `<div class="kb-todo"><input type="checkbox" data-kb="etick" data-tid="${esc(t.id)}"${t.status === "completed" ? " checked" : ""}><input data-kb="etitle" data-tid="${esc(t.id)}" value="${esc(t.title)}"><input type="date" data-kb="edue" data-tid="${esc(t.id)}" value="${esc(t.due || "")}"></div>`).join("");
      slot.innerHTML = `<div class="kb-editor" id="kbeditor"><div class="kb-dlg" role="dialog" aria-label="Edit card">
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
    }
    async function saveEditor() {
      const p = planById(st.editor); if (!p) return;
      const name = $("#kb-name").value;
      const err = R.namedProblem(name, "plan");
      if (err) { $("#kb-err").textContent = err; return; }
      const acct = $("#kb-acct").value.trim();
      const next = $("#kb-next").value;
      const own = $("#kb-own").value;
      const notes = $("#kb-notes").value;
      for (const s of [acct, next, own, notes]) {
        if (R.hasMoney && R.hasMoney(s)) { $("#kb-err").textContent = "no pricing or dollar figures in projects"; return; }
        if (R.hasEmail && R.hasEmail(s)) { $("#kb-err").textContent = "no email addresses in projects"; return; }
      }
      p.name = name.trim(); p.account = acct || null; p.one_thing_next = next; p.owner_or_waiting_on = own; p.notes = notes;
      K.movePlanToColumn(p, $("#kb-col").value, today(), p.order);
      $$("[data-kb=etitle]").forEach(inp => { const t = p.tasks.find(x => x.id === inp.dataset.tid); if (t) t.title = inp.value.trim() || t.title; });
      $$("[data-kb=edue]").forEach(inp => { const t = p.tasks.find(x => x.id === inp.dataset.tid); if (t) t.due = inp.value || null; });
      await persist();
    }
    function uid(pre) { return pre + "-" + Math.random().toString(36).slice(2, 8); }
    async function addCard(col) {
      const s = store(); if (!s) return;
      const name = hooks.prompt ? hooks.prompt("New card name") : window.prompt("New card name");
      if (!name) return;
      const e = R.namedProblem(name, "plan"); if (e) { toast(e); return; }
      const id = uid("PLAN");
      const p = { id, name: name.trim(), buckets: [{ id: uid("B"), name: "To do" }], tasks: [], column: col || "now", order: 0, pinned: false };
      s.plans.push(p); recomputeOrder(); await persist(); st.editor = id; render();
    }
    async function onTick(planId, tid, on) {
      const p = planById(planId); if (!p) return;
      const r = on ? K.tickTodo(p, tid, today()) : K.untickTodo(p, tid);
      if (r && r.allDone) toast(K.COPY.allDoneToast);
      if (on && hooks.queueOutbox) hooks.queueOutbox(p, r && r.task);
      await persist();
    }
    function bind(root) {
      root.addEventListener("click", e => {
        const t = e.target.closest("[data-kb]"); if (!t) {
          const card = e.target.closest(".kb-card");
          if (card && !e.target.closest("input")) { st.editor = card.dataset.id; render(); }
          return;
        }
        const act = t.dataset.kb;
        if (act === "rail") expandRail(t.dataset.col);
        if (act === "add") addCard(t.dataset.col || "now");
        if (act === "jump") { st.sel = t.dataset.id; render(); }
        if (act === "pick-one") {
          const id = hooks.prompt ? hooks.prompt("Plan id or name for Today's one thing") : window.prompt("Plan id or name for Today's one thing");
          if (!id) return;
          const s = store(); const p = s.plans.find(x => x.id === id || x.name.toLowerCase() === id.toLowerCase());
          if (!p) { toast("No such plan."); return; }
          s.today_one_thing = { card_id: p.id, reason: (s.today_one_thing && s.today_one_thing.reason) || "", set_on: today() }; persist();
        }
        if (act === "clear-one") { const s = store(); s.today_one_thing = { card_id: null, reason: "", set_on: today() }; persist(); }
        if (act === "import") hooks.importJson && hooks.importJson();
        if (act === "export") hooks.exportJson && hooks.exportJson();
        if (act === "example") hooks.showExample && hooks.showExample();
        if (act === "unlock") hooks.unlock && hooks.unlock();
        if (act === "focus") { window.open("index.html?view=focus"); }
        if (act === "editcancel") { st.editor = null; render(); }
        if (act === "editsave") saveEditor();
        if (act === "openproj") { hooks.openProjects && hooks.openProjects(st.editor); }
        if (act === "delplan") {
          if (!window.confirm("Delete this plan and its to-dos?")) return;
          const s = store(); s.plans = s.plans.filter(p => p.id !== st.editor); st.editor = null; persist();
        }
        if (act === "addtodo") {
          const p = planById(st.editor), title = ($("#kb-newtodo") || {}).value; if (!p || !title) return;
          if (R.namedProblem) { const e = R.namedProblem(title, "task"); if (e) { $("#kb-err").textContent = e; return; } }
          if (R.hasMoney && R.hasMoney(title)) { $("#kb-err").textContent = "no pricing or dollar figures in projects"; return; }
          if (R.hasEmail && R.hasEmail(title)) { $("#kb-err").textContent = "no email addresses in projects"; return; }
          p.tasks.push({ id: uid("T"), title: title.trim(), bucketId: (p.buckets[0] || {}).id || null, assignees: [], status: "notStarted", percent: 0, start: null, due: null, priority: "medium", labels: [], notes: "", account: p.account || null, checklist: [], completedOn: null });
          $("#kb-newtodo").value = ""; persist();
        }
      });
      root.addEventListener("change", e => {
        const tick = e.target.closest("[data-kb=tick]");
        if (tick) { onTick(tick.dataset.id, tick.dataset.tid, tick.checked); e.stopPropagation(); }
        const et = e.target.closest("[data-kb=etick]");
        if (et) { onTick(st.editor, et.dataset.tid, et.checked); }
      });
      let dragId = null;
      root.addEventListener("dragstart", e => { const c = e.target.closest(".kb-card"); if (!c) return; dragId = c.dataset.id; e.dataTransfer.setData("text/plain", dragId); e.dataTransfer.effectAllowed = "move"; });
      root.addEventListener("dragover", e => { const col = e.target.closest("[data-col]"); if (!col) return; e.preventDefault(); col.closest(".kb-col") && col.closest(".kb-col").classList.add("drag"); });
      root.addEventListener("dragleave", e => { const col = e.target.closest(".kb-col"); if (col) col.classList.remove("drag"); });
      root.addEventListener("drop", e => {
        const col = e.target.closest("[data-col]"); if (!col) return; e.preventDefault();
        $$(".kb-col", root).forEach(x => x.classList.remove("drag"));
        const p = planById(dragId || e.dataTransfer.getData("text/plain")); if (!p) return;
        const over = e.target.closest(".kb-card");
        K.movePlanToColumn(p, col.dataset.col, today(), p.order);
        if (over && over.dataset.id !== p.id) {
          const sib = planById(over.dataset.id);
          if (sib) p.order = (sib.order != null ? sib.order : 0) - 0.5;
        }
        recomputeOrder(); persist();
      });
      root.addEventListener("keydown", e => {
        const card = e.target.closest && e.target.closest(".kb-card"); if (!card) return;
        const p = planById(card.dataset.id); if (!p) return;
        const idx = K.COLUMN_IDS.indexOf(K.effectiveColumn(p));
        if (e.key === "[" && idx > 0) { e.preventDefault(); K.movePlanToColumn(p, K.COLUMN_IDS[idx - 1], today(), p.order); recomputeOrder(); persist(); }
        if (e.key === "]" && idx < K.COLUMN_IDS.length - 1) { e.preventDefault(); K.movePlanToColumn(p, K.COLUMN_IDS[idx + 1], today(), p.order); recomputeOrder(); persist(); }
        if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault(); p.order = (p.order || 0) + (e.key === "ArrowUp" ? -1.5 : 1.5); recomputeOrder(); persist();
        }
        if (e.key === "Enter") { st.editor = p.id; render(); }
      });
    }
    return { render, bind, expandRail, st, recomputeOrder };
  }

  function mountTab(root, hooks) {
    const ctl = createController(Object.assign({ root, standalone: false }, hooks));
    root.classList.add("kb-root");
    ctl.bind(root);
    ctl.render();
    listen(hooks, ctl);
    return ctl;
  }

  function listen(hooks, ctl) {
    try {
      const ch = new BroadcastChannel(CHAN);
      ch.onmessage = ev => {
        const at = ev && ev.data && ev.data.updated_at;
        const s = hooks.getStore && hooks.getStore();
        if (at && s && Date.parse(at) > Date.parse(s.updated_at || 0) && hooks.reloadStore) hooks.reloadStore().then(() => ctl.render());
        else if (hooks.reloadStore && ev && ev.data) hooks.reloadStore().then(() => ctl.render());
      };
    } catch (e) { /* BroadcastChannel optional */ }
  }

  async function mountStandalone(root) {
    const R = g.DASH.rules, K = g.DASH.kanban, DB = g.DASH.db, V = g.DASH.vault;
    const S = { store: null, example: false, locked: false, today: (g.DASH_NOW && String(g.DASH_NOW).slice(0, 10)) || (R.ymd && R.ymd(new Date())) || new Date().toISOString().slice(0, 10) };
    // ?now= hook, same as the main app
    const q = new URLSearchParams(location.search);
    if (q.get("now")) { try { S.today = q.get("now").slice(0, 10); } catch (e) {} }
    async function loadStore() {
      try {
        const st = await DB.get("projectsStore");
        if (st && st.schema_version) S.store = R.readStore(st);
      } catch (e) { /* ignore */ }
    }
    async function tryUnlock() {
      try {
        const rem = await DB.get("vaultKey");
        if (rem && rem.key) { DB.setCipher && DB.setCipher(rem.key); S.locked = false; return true; }
      } catch (e) {}
      return false;
    }
    function broadcast(at) {
      try { const ch = new BroadcastChannel(CHAN); ch.postMessage({ type: "store-saved", updated_at: at }); } catch (e) {}
    }
    const hooks = {
      root, standalone: true,
      today: () => S.today,
      getStore: () => S.store,
      example: () => S.example,
      locked: () => S.locked,
      toast: m => { let el = $("#kb-toast"); if (!el) { el = document.createElement("div"); el.id = "kb-toast"; el.style.cssText = "position:fixed;bottom:16px;left:16px;background:#121715;border:1px solid #C8A25A;padding:8px 12px;z-index:30"; document.body.appendChild(el); } el.textContent = m; },
      async saveStore() {
        if (!S.store || S.example) { return; }
        if (S.locked) return;
        S.store.updated_at = new Date().toISOString();
        const body = { schema_version: 1, updated_at: S.store.updated_at, plans: S.store.plans };
        if (S.store.today_one_thing) body.today_one_thing = S.store.today_one_thing;
        if (S.store.kanban_seed_generated) body.kanban_seed_generated = S.store.kanban_seed_generated;
        await DB.set("projectsStore", body);
        broadcast(S.store.updated_at);
      },
      async reloadStore() { if (!S.example) await loadStore(); },
      importJson() {
        if (S.example) { hooks.toast("Import needs an encrypted, unlocked Data folder (not EXAMPLE DATA)."); return; }
        const i = document.createElement("input"); i.type = "file"; i.accept = "application/json,.json";
        i.onchange = async () => {
          const f = i.files[0]; if (!f) return;
          let raw; try { raw = JSON.parse(await f.text()); } catch (e) { hooks.toast("That file is not JSON."); return; }
          const r = K.importKanbanJson(raw, S.store, new Date().toISOString(), S.today);
          if (r.rejects && r.rejects.length) { hooks.toast(r.rejects[0]); return; }
          if (r.needsConfirm && r.needsConfirm.length) {
            const ok = window.confirm("Update this plan and drop to-dos the file does not mention?  OK updates, Cancel skips it.");
            const ids = r.needsConfirm.map(x => x.planId);
            const r2 = K.importKanbanJson(raw, S.store, new Date().toISOString(), S.today, ok ? { confirmPlanIds: ids } : { skipPlanIds: ids });
            if (!r2.store) { hooks.toast((r2.rejects && r2.rejects[0]) || "Import skipped."); return; }
            S.store = r2.store; await hooks.saveStore(); ctl.render(); return;
          }
          if (!r.store) { hooks.toast("Import refused."); return; }
          S.store = r.store; await hooks.saveStore(); ctl.render();
        };
        i.click();
      },
      exportJson() {
        if (S.locked) return;
        const out = K.exportKanbanJson(S.store, S.today);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));
        a.download = "dash-kanban-" + S.today + ".json"; a.click();
        hooks.toast("Plain file in your Downloads.  Restricted - Internal Use Only.  Keep it private.");
      },
      async showExample() {
        S.example = true;
        if (await loadScript("examples/example-projects.js") && g.DASH_EXAMPLE_PROJECTS) {
          try { S.store = R.readStore(g.DASH_EXAMPLE_PROJECTS); } catch (e) { S.store = null; }
        }
        ctl.render();
      },
      unlock() { hooks.toast("Unlock from the main app (File → Encryption…), then refresh this board."); }
    };
    function loadScript(src) {
      return new Promise(res => { const s = document.createElement("script"); s.src = src; s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s); });
    }
    await tryUnlock();
    await loadStore();
    if (q.get("example") === "1" && !S.store) {
      S.example = true;
      if (await loadScript("examples/example-projects.js") && g.DASH_EXAMPLE_PROJECTS) {
        try { S.store = R.readStore(g.DASH_EXAMPLE_PROJECTS); } catch (e) { S.store = null; }
      }
    }
    const ctl = createController(hooks);
    root.classList.add("kb-root");
    ctl.bind(root);
    ctl.render();
    listen(hooks, ctl);
    g.DASH.kanbanApp = { state: S, render: ctl.render, hooks };
    return ctl;
  }

  g.DASH = g.DASH || {};
  g.DASH.kanbanApp = { mountTab, mountStandalone, CHANNEL: CHAN };
})(typeof window !== "undefined" ? window : globalThis);
