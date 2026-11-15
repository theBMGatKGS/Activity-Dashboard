/* Activity Dashboard 00.12.000 — Kanban mapping (no DOM). window.DASH.kanban */
(function (g) {
  const R = () => (g.DASH && g.DASH.rules) || {};
  const COLUMNS = [
    { id: "now", label: "Now" },
    { id: "next", label: "Next" },
    { id: "waiting", label: "Waiting on others" },
    { id: "backlog", label: "Backlog" },
    { id: "done", label: "Done" }
  ];
  const COLUMN_IDS = COLUMNS.map(c => c.id);
  const COPY = {
    allDoneToast: "All to-dos on this card are done.  Drag it to Done when you are ready.",
    bannerEmpty: "Today's one thing is not set.  Pick a card to feature today.",
    bannerMissing: "That card is no longer on the board.  Pick a new one thing.",
    firstRun: "No projects on the board yet.  Import Kanban JSON, or show example data.",
    needsClustering: "Needs clustering",
    dropHere: "Drop a card here.",
    exportNotice: "Restricted - Internal Use Only",
    legendDue: "Due status: Overdue, Due soon, Due later, and No date.",
    legendWait: "Waiting age: 0–3 days, 4–7 days, and 8+ days.",
    lockedStrip: "The board is locked.  Unlock to see your cards.",
    lockedEdit: "Locked.  Unlock to edit.",
    unlockFirst: "Unlock first (File → Encryption…).",
    exampleExport: "Export is not available on EXAMPLE DATA.",
    exampleImport: "That file is EXAMPLE DATA and is not imported into a real store.",
    seedCapture: "To Do capture is not live"
  };
  const ACCENT = {
    overdue: { key: "overdue", color: "#E54D2E", label: "Overdue" },
    soon: { key: "soon", color: "#E0A100", label: "Due soon" },
    later: { key: "later", color: "#2AA876", label: "Due later" },
    none: { key: "none", color: "#8A968F", label: "No date" },
    done: { key: "done", color: "#8A968F", label: "Done" }
  };
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  const MONTH_RE = /^\d{4}-\d{2}$/;
  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  // Shipped example plan ids (examples/example-projects.js). Used to refuse a stripped example store.
  const EXAMPLE_PLAN_IDS = ["PLAN-A", "PLAN-B", "PLAN-W2", "PLAN-W6", "PLAN-W10", "PLAN-BL", "PLAN-DN"];
  const EXAMPLE_WAIT_AGES = { "PLAN-W2": 2, "PLAN-W6": 6, "PLAN-W10": 10 };

  function incomingCardIds(raw) {
    if (!raw || typeof raw !== "object") return [];
    if (Array.isArray(raw.cards)) return raw.cards.map(c => c && c.id).filter(Boolean);
    if (Array.isArray(raw.plans)) return raw.plans.map(c => c && c.id).filter(Boolean);
    return [];
  }
  function looksLikeExample(raw) {
    if (!raw || typeof raw !== "object") return false;
    if (raw.example) return true;
    if (typeof raw.notice === "string" && /EXAMPLE DATA/i.test(raw.notice)) return true;
    const ids = incomingCardIds(raw);
    return ids.length > 0 && ids.every(id => EXAMPLE_PLAN_IDS.indexOf(id) >= 0);
  }
  function applyExampleWaitingAges(store, today) {
    if (!store || !Array.isArray(store.plans) || !today) return store;
    store.plans.forEach(p => {
      if (p && EXAMPLE_WAIT_AGES[p.id] != null) p.waiting_since = addDays(today, -EXAMPLE_WAIT_AGES[p.id]);
    });
    return store;
  }
  function cardRef(card, index) {
    const id = card && card.id || "";
    const name = (card && (card.project || card.name)) || "";
    return "card " + (index + 1) + (name ? ' "' + name + '"' : "") + (id ? " (" + id + ")" : "");
  }

  function addDays(ymd, n) {
    const r = R();
    if (r.addDays) return r.addDays(ymd, n);
    const [y, m, d] = ymd.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return dt.toISOString().slice(0, 10);
  }
  function diffDays(a, b) {
    const r = R();
    if (r.diffDays) return r.diffDays(a, b);
    const pa = a.split("-").map(Number), pb = b.split("-").map(Number);
    return Math.round((Date.UTC(pa[0], pa[1] - 1, pa[2]) - Date.UTC(pb[0], pb[1] - 1, pb[2])) / 86400000);
  }
  function defaultColumn(plan) {
    const tasks = (plan && plan.tasks) || [];
    if (tasks.length && tasks.every(t => t.status === "completed")) return "done";
    return "backlog";
  }
  function effectiveColumn(plan) {
    const c = plan && plan.column;
    return COLUMN_IDS.indexOf(c) >= 0 ? c : defaultColumn(plan);
  }
  function bucketName(plan, id) {
    const b = ((plan && plan.buckets) || []).find(x => x.id === id);
    return b ? String(b.name || "") : "";
  }
  function todoStatus(task, plan) {
    if (!task || task.status === "completed") return "done";
    if (/^waiting on$/i.test(bucketName(plan, task.bucketId).trim())) return "waiting";
    return "open";
  }
  function isOverdue(due, today, status) {
    if (status === "completed" || status === "done") return false;
    return !!(due && DAY_RE.test(due) && today && due < today);
  }
  function overdueLabel(todo) {
    if (!todo || !todo.overdue) return "";
    if (todo.due_qualifier === "to confirm" || todo.due_qualifier === "proposed") return "Overdue · " + todo.due_qualifier;
    return "Overdue";
  }
  function normalizeDue(raw) {
    if (raw == null || raw === "") return { due: null, due_qualifier: null };
    const s = String(raw).trim();
    let m = s.match(/^(\d{4}-\d{2}-\d{2})\s*\((to confirm|proposed)\)$/i);
    if (m) return { due: m[1], due_qualifier: m[2].toLowerCase() };
    m = s.match(/^week of\s+(\d{4}-\d{2}-\d{2})$/i);
    if (m) return { due: m[1], due_qualifier: "week of" };
    m = s.match(/^(\d{4}-\d{2})\s*\((to confirm|proposed)\)$/i);
    if (m) return { due: m[1] + "-01", due_qualifier: m[2].toLowerCase() };
    if (DAY_RE.test(s)) return { due: s, due_qualifier: null };
    if (MONTH_RE.test(s)) return { due: s + "-01", due_qualifier: null };
    if (/^to confirm$/i.test(s)) return { due: null, due_qualifier: "to confirm" };
    if (/^proposed$/i.test(s)) return { due: null, due_qualifier: "proposed" };
    return { due: null, due_qualifier: s.slice(0, 40) };
  }
  function planToCard(plan, today) {
    const todos = ((plan && plan.tasks) || []).map(t => {
      const status = todoStatus(t, plan);
      const todo = {
        id: t.id, text: t.title, due: t.due || null, due_qualifier: t.due_qualifier || null,
        status, source: t.source || null, overdue: isOverdue(t.due, today, status)
      };
      todo.overdueLabel = overdueLabel(todo);
      return todo;
    });
    const open = todos.filter(x => x.status !== "done");
    const col = effectiveColumn(plan);
    const card = {
      id: plan.id, project: plan.name, account: plan.account || null, column: col,
      order: plan.order, one_thing_next: plan.one_thing_next || "",
      owner_or_waiting_on: plan.owner_or_waiting_on || "", notes: plan.notes || "",
      sources: plan.sources || [], waiting_since: plan.waiting_since || null,
      pinned: !!plan.pinned, todos, progress: { done: todos.length - open.length, total: todos.length },
      needsClustering: todos.length === 0, overdue: col !== "done" && open.some(x => x.overdue)
    };
    card.accent = accentForCard(card, today);
    return card;
  }
  function cardToPlanPatch(card) {
    return {
      name: card.project, account: card.account || null, column: card.column,
      order: card.order, one_thing_next: card.one_thing_next || "",
      owner_or_waiting_on: card.owner_or_waiting_on || "", notes: card.notes || ""
    };
  }
  function waitingAgeDays(waitingSince, today) {
    if (!waitingSince || !DAY_RE.test(waitingSince) || !today) return 0;
    const d = diffDays(today, waitingSince);
    return d < 0 ? 0 : d;
  }
  function accentForCard(card, today) {
    const col = card && card.column;
    if (col === "done") return ACCENT.done;
    if (col === "waiting") {
      const days = waitingAgeDays(card.waiting_since, today);
      if (days <= 3) return { key: "wait-new", color: "#4EA8FF", label: "Waiting " + days + "d", days };
      if (days <= 7) return { key: "wait-mid", color: "#E0A100", label: "Waiting " + days + "d", days };
      return { key: "wait-long", color: "#E54D2E", label: "Waiting " + days + "d", days };
    }
    const open = ((card && card.todos) || []).filter(t => t.status !== "done");
    if (open.some(t => t.overdue || isOverdue(t.due, today, t.status))) return ACCENT.overdue;
    const soonEnd = today ? addDays(today, 7) : null;
    if (soonEnd && open.some(t => t.due && t.due >= today && t.due <= soonEnd)) return ACCENT.soon;
    if (open.some(t => t.due && today && t.due > soonEnd)) return ACCENT.later;
    return ACCENT.none;
  }
  function movePlanToColumn(plan, column, today, order) {
    if (COLUMN_IDS.indexOf(column) < 0) return plan;
    const from = effectiveColumn(plan);
    plan.column = column;
    if (order != null) plan.order = order;
    if (column === "waiting") {
      if (from !== "waiting" || !plan.waiting_since) plan.waiting_since = today;
    } else if (from === "waiting") {
      delete plan.waiting_since;
    }
    return plan;
  }
  function findTask(plan, id) { return ((plan && plan.tasks) || []).find(t => t.id === id); }
  function tickTodo(plan, id, today) {
    const t = findTask(plan, id); if (!t) return { task: null, allDone: false };
    t.status = "completed"; t.percent = 100; t.completedOn = today;
    return { task: t, allDone: plan.tasks.every(x => x.status === "completed") };
  }
  function untickTodo(plan, id) {
    const t = findTask(plan, id); if (!t) return { task: null };
    t.status = "notStarted"; t.percent = 0; t.completedOn = null;
    return { task: t };
  }
  function ensureBucket(plan, name) {
    const hit = (plan.buckets || []).find(b => b.name && b.name.toLowerCase() === name.toLowerCase());
    if (hit) return hit;
    if (!plan.buckets) plan.buckets = [];
    const id = "B-" + name.replace(/\s+/g, "").slice(0, 20) + "-" + String(plan.buckets.length + 1);
    const b = { id: ID_RE.test(id) ? id : ("B" + (plan.buckets.length + 1)), name };
    plan.buckets.push(b);
    return b;
  }
  function markTodoWaiting(plan, id) {
    const t = findTask(plan, id); if (!t) return { task: null };
    const b = ensureBucket(plan, "Waiting on");
    t.bucketId = b.id;
    if (t.status === "completed") { t.status = "notStarted"; t.percent = 0; t.completedOn = null; }
    else t.status = "notStarted";
    return { task: t };
  }
  function markTodoOpen(plan, id) {
    const t = findTask(plan, id); if (!t) return { task: null };
    let b = (plan.buckets || []).find(x => !/^waiting on$/i.test((x.name || "").trim()));
    if (!b) b = ensureBucket(plan, "To do");
    t.bucketId = b.id;
    if (t.status === "completed") { t.status = "notStarted"; t.percent = 0; t.completedOn = null; }
    return { task: t };
  }
  function guardText(s) {
    const rules = R();
    if (!s) return null;
    if (rules.hasMoney && rules.hasMoney(s)) return "no pricing or dollar figures in projects";
    if (rules.hasEmail && rules.hasEmail(s)) return "no email addresses in projects";
    return null;
  }
  function collectCardTexts(card) {
    const out = [card.project, card.account, card.one_thing_next, card.owner_or_waiting_on, card.notes];
    (card.todos || []).forEach(t => {
      out.push(t.text, t.due, t.due_qualifier, t.source);
      (t.assignees || []).forEach(a => out.push(a));
    });
    (card.sources || []).forEach(s => out.push(s));
    if (card.today_reason) out.push(card.today_reason);
    return out.filter(Boolean);
  }
  function uid(prefix, n) { return (prefix + "-" + (n + 1)).slice(0, 64); }

  function cardToPlan(card, today, idx) {
    const todos = card.todos || [];
    const needWait = todos.some(t => t.status === "waiting");
    const buckets = [{ id: "B-TODO", name: "To do" }];
    if (needWait) buckets.push({ id: "B-WAIT", name: "Waiting on" });
    const tasks = todos.map((td, i) => {
      const dueN = td.due && !DAY_RE.test(td.due) ? normalizeDue(td.due) : { due: td.due || null, due_qualifier: td.due_qualifier || null };
      const status = td.status === "done" || td.status === "completed" ? "completed" : "notStarted";
      const waiting = td.status === "waiting";
      return {
        id: (td.id && ID_RE.test(td.id)) ? td.id : uid("T", i),
        title: String(td.text || td.title || "").trim(),
        bucketId: waiting && needWait ? "B-WAIT" : "B-TODO",
        assignees: td.assignees || [],
        status, percent: status === "completed" ? 100 : 0,
        start: null, due: dueN.due, due_qualifier: dueN.due_qualifier,
        priority: "medium", labels: [], notes: "", account: card.account || null,
        source: td.source || null, checklist: [],
        completedOn: status === "completed" ? (td.completedOn || today) : null
      };
    });
    const col = COLUMN_IDS.indexOf(card.column) >= 0 ? card.column : defaultColumn({ tasks });
    const p = {
      id: card.id, name: card.project || card.name, account: card.account || null, column: col,
      order: card.order == null ? idx : card.order, one_thing_next: card.one_thing_next || "",
      owner_or_waiting_on: card.owner_or_waiting_on || "", notes: card.notes || "",
      sources: Array.isArray(card.sources) ? card.sources.slice() : [],
      pinned: !!card.pinned, buckets, tasks
    };
    if (col === "waiting") p.waiting_since = (card.waiting_since && DAY_RE.test(card.waiting_since)) ? card.waiting_since : today;
    return p;
  }

  function mergeTodos(plan, incoming, { dropUnmentioned }) {
    const byId = new Map(plan.tasks.map(t => [t.id, t]));
    const byTitle = new Map();
    plan.tasks.forEach(t => { const k = (t.title || "").trim().toLowerCase(); if (k && !byTitle.has(k)) byTitle.set(k, t); });
    const seen = new Set();
    incoming.forEach((td, i) => {
      const title = String(td.text || td.title || "").trim();
      let t = (td.id && byId.get(td.id)) || (title && byTitle.get(title.toLowerCase()));
      const dueN = td.due && !DAY_RE.test(String(td.due)) ? normalizeDue(td.due) : { due: td.due || null, due_qualifier: td.due_qualifier || null };
      const status = td.status === "done" || td.status === "completed" ? "completed" : "notStarted";
      const waiting = td.status === "waiting";
      if (waiting) ensureBucket(plan, "Waiting on");
      const bucketId = waiting ? ensureBucket(plan, "Waiting on").id : (t && t.bucketId) || ensureBucket(plan, "To do").id;
      if (!t) {
        t = {
          id: (td.id && ID_RE.test(td.id)) ? td.id : uid("T" + plan.id.slice(0, 20), plan.tasks.length + i),
          title, bucketId, assignees: [], status, percent: status === "completed" ? 100 : 0,
          start: null, due: dueN.due, due_qualifier: dueN.due_qualifier, priority: "medium",
          labels: [], notes: "", account: plan.account || null, source: td.source || null,
          checklist: [], completedOn: status === "completed" ? (td.completedOn || null) : null
        };
        plan.tasks.push(t);
      } else {
        t.title = title || t.title;
        t.due = dueN.due;
        if (dueN.due_qualifier) t.due_qualifier = dueN.due_qualifier;
        if (waiting) t.bucketId = bucketId;
        if (status === "completed") { t.status = "completed"; t.percent = 100; t.completedOn = t.completedOn || td.completedOn || null; }
        else if (td.status === "open" || td.status === "waiting") {
          if (t.status === "completed") { t.status = "notStarted"; t.percent = 0; t.completedOn = null; }
        }
        if (td.source) t.source = td.source;
      }
      seen.add(t.id);
    });
    const dropped = plan.tasks.filter(t => !seen.has(t.id));
    if (dropUnmentioned) plan.tasks = plan.tasks.filter(t => seen.has(t.id));
    return dropped;
  }

  function applyCardFields(plan, card, today, idx) {
    plan.name = card.project || card.name || plan.name;
    if (card.account != null) plan.account = card.account;
    if (card.one_thing_next != null) plan.one_thing_next = card.one_thing_next;
    if (card.owner_or_waiting_on != null) plan.owner_or_waiting_on = card.owner_or_waiting_on;
    if (card.notes != null) plan.notes = card.notes;
    if (Array.isArray(card.sources)) plan.sources = card.sources.slice();
    const col = COLUMN_IDS.indexOf(card.column) >= 0 ? card.column : effectiveColumn(plan);
    movePlanToColumn(plan, col, today, card.order == null ? idx : card.order);
    if (col === "waiting" && card.waiting_since && DAY_RE.test(card.waiting_since)) plan.waiting_since = card.waiting_since;
  }

  function readIncomingToday(raw, today) {
    if (!raw || typeof raw !== "object") return null;
    const fromObj = obj => {
      if (!obj || typeof obj !== "object" || !obj.card_id || !ID_RE.test(obj.card_id)) return null;
      return { card_id: obj.card_id, reason: String(obj.reason || "").slice(0, 200), set_on: (obj.set_on && DAY_RE.test(obj.set_on)) ? obj.set_on : today };
    };
    const direct = fromObj(raw.today_one_thing);
    if (direct) return direct;
    const def = fromObj(raw.today_one_thing_default);
    if (def) {
      if (!def.reason && typeof raw.today_one_thing_note === "string") def.reason = raw.today_one_thing_note.slice(0, 200);
      return def;
    }
    const id = raw.today_one_thing_card_id || raw.today_one_thing_card;
    const note = typeof raw.today_one_thing_note === "string" ? raw.today_one_thing_note.slice(0, 200) : "";
    if (id && ID_RE.test(id)) return { card_id: id, reason: note, set_on: today };
    if (note) return { card_id: null, reason: note, set_on: today, needsPick: true };
    return null;
  }
  function isPreviousTodayDefault(existing, incoming) {
    if (!existing || !existing.card_id) return true;
    if (!incoming || !incoming.card_id) return false;
    return existing.card_id === incoming.card_id && String(existing.reason || "") === String(incoming.reason || "");
  }
  function importFieldProblems(store, cards) {
    const drops = [];
    if (!store || !Array.isArray(store.plans)) return drops;
    const rules = R();
    const list = Array.isArray(cards) && cards.length ? cards : store.plans.map((p, i) => ({ id: p.id, project: p.name, _idx: i }));
    list.forEach((c, i) => {
      const p = store.plans.find(x => x.id === c.id);
      if (!p) return;
      const at = cardRef(c, c._idx != null ? c._idx : i);
      if (typeof p.account === "string" && p.account.trim() && p.account.length > 80) drops.push(at + ": account is too long (80 max)");
      if (typeof p.one_thing_next === "string" && p.one_thing_next.length > 200) drops.push(at + ": next action is too long (200 max)");
      if (typeof p.notes === "string" && p.notes.length > 2000) drops.push(at + ": notes are too long (2000 max)");
      if (typeof p.owner_or_waiting_on === "string" && p.owner_or_waiting_on.length > 200) drops.push(at + ": owner / waiting on is too long (200 max)");
      const bIds = new Set((p.buckets || []).map(b => b.id));
      (p.tasks || []).forEach((task, j) => {
        if (rules.taskProblem) {
          const e = rules.taskProblem(task, bIds);
          if (e) drops.push(at + " task " + (j + 1) + ": " + e);
        }
      });
    });
    return drops;
  }
  function relabelStoreRejects(rejects, store, cards) {
    return (rejects || []).map(msg => {
      const m = /^(plan )(\d+)( task \d+)?: (.*)$/.exec(msg);
      if (!m || !store || !Array.isArray(store.plans)) return msg;
      const p = store.plans[Number(m[2]) - 1];
      if (!p) return msg;
      const idx = (cards || []).findIndex(c => c && c.id === p.id);
      if (idx < 0) return msg;
      return cardRef(cards[idx], idx) + (m[3] || "") + ": " + m[4];
    });
  }
  function importKanbanJson(raw, store, nowIso, today, opts) {
    opts = opts || {};
    const confirmPlanIds = new Set(opts.confirmPlanIds || []);
    const skipPlanIds = new Set(opts.skipPlanIds || []);
    if (!raw || typeof raw !== "object") return { store: null, rejects: ["Kanban JSON is not an object"] };
    if (looksLikeExample(raw)) return { store: null, rejects: [COPY.exampleImport] };
    const rejects = [];
    let cards = [];
    let incomingToday = null;
    if (Array.isArray(raw.cards)) {
      cards = raw.cards;
      incomingToday = readIncomingToday(raw, today);
    } else if (Array.isArray(raw.plans)) {
      cards = raw.plans.map(p => ({
        id: p.id, project: p.name, account: p.account, column: p.column, order: p.order,
        one_thing_next: p.one_thing_next, owner_or_waiting_on: p.owner_or_waiting_on, notes: p.notes,
        sources: p.sources, waiting_since: p.waiting_since,
        todos: (p.tasks || []).map(t => ({ id: t.id, text: t.title, due: t.due, due_qualifier: t.due_qualifier, status: t.status === "completed" ? "done" : (t.status || "open"), source: t.source, completedOn: t.completedOn, assignees: t.assignees }))
      }));
      incomingToday = readIncomingToday(raw, today);
    } else {
      return { store: null, rejects: ["Kanban JSON needs a cards array or a plans array"] };
    }
    cards.forEach((c, i) => {
      if (!c || !ID_RE.test(c.id || "")) { rejects.push("card " + (i + 1) + ": id missing or invalid"); return; }
      const name = c.project || c.name;
      const np = R().namedProblem ? R().namedProblem(name, "plan") : (!name ? "plan name is required" : null);
      if (np) rejects.push("card " + (i + 1) + ": " + np);
      collectCardTexts(c).forEach(s => {
        const e = guardText(s);
        if (e) rejects.push("card " + (i + 1) + ": " + e);
      });
    });
    if (incomingToday) {
      const e = guardText(incomingToday.reason);
      if (e) rejects.push("today's one thing: " + e);
    }
    if (rejects.length) return { store: null, rejects, needsConfirm: null };
    let out = store ? JSON.parse(JSON.stringify({ schema_version: 1, updated_at: store.updated_at, plans: store.plans, today_one_thing: store.today_one_thing })) : { schema_version: 1, updated_at: nowIso, plans: [] };
    const needsConfirm = [];
    cards.forEach((c, idx) => {
      if (skipPlanIds.has(c.id)) return;
      let p = out.plans.find(x => x.id === c.id);
      if (!p) {
        p = cardToPlan(c, today, idx);
        if (!p.buckets || !p.buckets.length) p.buckets = [{ id: "B-TODO", name: "To do" }];
        out.plans.push(p);
        return;
      }
      const incomingIds = new Set((c.todos || []).map(td => td.id).filter(Boolean));
      const incomingTitles = new Set((c.todos || []).map(td => String(td.text || td.title || "").trim().toLowerCase()).filter(Boolean));
      const wouldDrop = p.tasks.filter(t => !incomingIds.has(t.id) && !incomingTitles.has((t.title || "").trim().toLowerCase()));
      if (wouldDrop.length && !confirmPlanIds.has(c.id)) {
        needsConfirm.push({ planId: c.id, name: p.name, droppedTaskIds: wouldDrop.map(t => t.id) });
        return;
      }
      applyCardFields(p, c, today, idx);
      mergeTodos(p, c.todos || [], { dropUnmentioned: confirmPlanIds.has(c.id) });
    });
    if (needsConfirm.length) return { store: null, rejects: [], needsConfirm };
    if (incomingToday && incomingToday.card_id && isPreviousTodayDefault(out.today_one_thing, incomingToday)) {
      const exists = out.plans.some(p => p.id === incomingToday.card_id);
      if (exists) out.today_one_thing = { card_id: incomingToday.card_id, reason: String(incomingToday.reason || "").slice(0, 200), set_on: incomingToday.set_on || today };
    }
    out.updated_at = nowIso;
    if (raw.generated) {
      out.kanban_seed_generated = raw.generated;
      out.kanban_seed_imported_at = nowIso;
    }
    const fieldErrs = importFieldProblems(out, cards);
    if (fieldErrs.length) return { store: null, rejects: fieldErrs, needsConfirm: null };
    const rules = R();
    if (rules.readStore) {
      try {
        const checked = rules.readStore(Object.assign({ schema_version: 1 }, out));
        if (checked.rejects && checked.rejects.length) return { store: null, rejects: relabelStoreRejects(checked.rejects, checked, cards), needsConfirm: null };
        if (out.today_one_thing) checked.today_one_thing = out.today_one_thing;
        if (out.kanban_seed_generated) checked.kanban_seed_generated = out.kanban_seed_generated;
        if (out.kanban_seed_imported_at) checked.kanban_seed_imported_at = out.kanban_seed_imported_at;
        out = checked;
      } catch (e) {
        return { store: null, rejects: [e.message || String(e)], needsConfirm: null };
      }
    }
    const bannerEmpty = !out.today_one_thing || !out.today_one_thing.card_id;
    return { store: out, rejects: [], needsConfirm: null, added: cards.length, needsOneThing: (incomingToday && incomingToday.needsPick && bannerEmpty) ? incomingToday : null };
  }

  function exportKanbanJson(store, today) {
    const plans = (store && store.plans) || [];
    const out = {
      notice: COPY.exportNotice,
      generated: store && store.updated_at,
      today_one_thing: store && store.today_one_thing || null,
      cards: plans.map(p => {
        const card = planToCard(p, today || (store && store.updated_at && String(store.updated_at).slice(0, 10)));
        return {
          id: card.id, project: card.project, account: card.account, column: card.column, order: card.order,
          one_thing_next: card.one_thing_next, owner_or_waiting_on: card.owner_or_waiting_on, notes: card.notes,
          sources: card.sources, waiting_since: card.waiting_since || undefined,
          todos: card.todos.map(td => ({ id: td.id, text: td.text, due: td.due, due_qualifier: td.due_qualifier, status: td.status, source: td.source || undefined }))
        };
      })
    };
    if (store && store.example === true) out.example = true;
    return out;
  }

  function wordingOk(s) {
    if (!s || !/\./.test(s)) return true;
    return !/\.[^\s]/.test(s) && !/\. [A-Z]/.test(s.replace(/\.  /g, "··"));
  }

  g.DASH = g.DASH || {};
  g.DASH.kanban = {
    COLUMNS, COLUMN_IDS, COPY, ACCENT,
    defaultColumn, effectiveColumn, planToCard, cardToPlanPatch, cardToPlan,
    todoStatus, isOverdue, overdueLabel, normalizeDue,
    accentForCard, waitingAgeDays, movePlanToColumn,
    tickTodo, untickTodo, markTodoWaiting, markTodoOpen,
    importKanbanJson, exportKanbanJson, wordingOk, addDays, diffDays,
    readIncomingToday, importFieldProblems, isPreviousTodayDefault,
    looksLikeExample, applyExampleWaitingAges, cardRef, EXAMPLE_PLAN_IDS
  };
})(typeof window !== "undefined" ? window : globalThis);
