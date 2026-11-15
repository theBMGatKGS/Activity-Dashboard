// node tests/kanban.test.js — unit tests for js/kanban.js and readStore/normTask extensions (fictional data only)
const assert = require("assert");
const fs = require("fs");
const path = require("path");
require(path.join(__dirname, "../js/rules.js"));
require(path.join(__dirname, "../js/kanban.js"));
const R = globalThis.DASH.rules;
const K = globalThis.DASH.kanban;
const clone = o => JSON.parse(JSON.stringify(o));
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name, "-", e.message); } }

const TODAY = "2026-11-13";
const NOW = "2026-11-13T09:00:00-06:00";
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/example-kanban-seed.json"), "utf8"));
const GF = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/example-guard-fixtures.json"), "utf8"));


function emptyStore() {
  return { schema_version: 1, updated_at: NOW, plans: [] };
}
function plan(p) {
  const tasks = (p.tasks || []).map(t => Object.assign({
    id: t.id, title: t.title, bucketId: t.bucketId || "B1", assignees: t.assignees || [],
    status: t.status || "notStarted", percent: t.percent == null ? (t.status === "completed" ? 100 : 0) : t.percent,
    start: null, due: t.due || null, priority: "medium", labels: [], notes: "", account: p.account || null,
    checklist: t.checklist || [], completedOn: t.completedOn || null, due_qualifier: t.due_qualifier || null, source: t.source || null
  }, t));
  const buckets = p.buckets || [{ id: "B1", name: "To do" }, { id: "B2", name: "Waiting on" }];
  return Object.assign({
    id: p.id, name: p.name, buckets, tasks, pinned: false
  }, p, { tasks, buckets });
}

t("K1 default column: omitted column is backlog, or done when every task is completed", () => {
  assert.strictEqual(K.defaultColumn(plan({ id: "P1", name: "Open", tasks: [{ id: "T1", title: "A", status: "notStarted" }] })), "backlog");
  assert.strictEqual(K.defaultColumn(plan({ id: "P2", name: "Empty", tasks: [] })), "backlog");
  assert.strictEqual(K.defaultColumn(plan({ id: "P3", name: "All done", tasks: [{ id: "T1", title: "A", status: "completed", percent: 100, completedOn: TODAY }] })), "done");
  assert.strictEqual(K.effectiveColumn(plan({ id: "P4", name: "Set", column: "next", tasks: [] })), "next");
});

t("K2 plan ↔ card and task ↔ to-do round-trip", () => {
  const p = plan({
    id: "PLAN-A", name: "Riser markup", account: "Acme Fab", column: "now", order: 0,
    one_thing_next: "Send the marked-up risers to the team.", owner_or_waiting_on: "Jordan P.",
    notes: "Confirm riser count before sending.", sources: ["example-capture.md"],
    tasks: [
      { id: "PT-1", title: "Mark up sheet 3", status: "inProgress", percent: 50, due: TODAY, due_qualifier: null, source: "example-capture.md",
        checklist: [{ id: "PT-1-C1", title: "Pull drawings", done: true }] }
    ]
  });
  const card = K.planToCard(p, TODAY);
  assert.strictEqual(card.id, "PLAN-A");
  assert.strictEqual(card.project, "Riser markup");
  assert.strictEqual(card.account, "Acme Fab");
  assert.strictEqual(card.column, "now");
  assert.strictEqual(card.todos[0].text, "Mark up sheet 3");
  assert.strictEqual(card.todos[0].status, "open");
  assert.strictEqual(card.todos[0].due, TODAY);
  const back = K.cardToPlanPatch(card);
  assert.strictEqual(back.name, p.name);
  assert.strictEqual(back.column, "now");
  assert.strictEqual(back.one_thing_next, p.one_thing_next);
});

t("K3 status mapping: completed ↔ done; Waiting on bucket ↔ waiting; column unchanged when only a bucket changes", () => {
  const p = plan({
    id: "P1", name: "Hold", column: "now",
    tasks: [
      { id: "T1", title: "Open item", status: "notStarted", bucketId: "B1" },
      { id: "T2", title: "Waiting item", status: "notStarted", bucketId: "B2" },
      { id: "T3", title: "Done item", status: "completed", percent: 100, completedOn: TODAY, bucketId: "B1" }
    ]
  });
  const c = K.planToCard(p, TODAY);
  assert.deepStrictEqual(c.todos.map(x => x.status), ["open", "waiting", "done"]);
  const ticked = K.tickTodo(p, "T1", TODAY);
  assert.strictEqual(ticked.task.status, "completed");
  assert.strictEqual(ticked.task.percent, 100);
  assert.strictEqual(ticked.task.completedOn, TODAY);
  assert.strictEqual(ticked.task.checklist ? ticked.task.checklist.length : 0, 0);
  assert.strictEqual(p.column, "now");
  const waiting = K.markTodoWaiting(p, "T1");
  assert.strictEqual(p.column, "now", "board column is unchanged when only a task bucket changes");
  assert.ok(/waiting on/i.test((p.buckets.find(b => b.id === waiting.task.bucketId) || {}).name));
  assert.strictEqual(waiting.task.status, "notStarted");
  K.untickTodo(p, "T3");
  assert.strictEqual(p.tasks.find(x => x.id === "T3").status, "notStarted");
  assert.strictEqual(p.tasks.find(x => x.id === "T3").percent, 0);
  assert.strictEqual(p.tasks.find(x => x.id === "T3").completedOn, null);
});

t("K4 nested checklists are preserved when a card to-do is ticked", () => {
  const p = plan({
    id: "P1", name: "Nested", column: "now",
    tasks: [{ id: "T1", title: "Parent", status: "inProgress", percent: 50,
      checklist: [{ id: "C1", title: "Inner one", done: false }, { id: "C2", title: "Inner two", done: true }] }]
  });
  K.tickTodo(p, "T1", TODAY);
  const tsk = p.tasks[0];
  assert.strictEqual(tsk.status, "completed");
  assert.deepStrictEqual(tsk.checklist.map(c => c.done), [false, true]);
  assert.strictEqual(tsk.checklist[0].title, "Inner one");
});

t("K5 all-done does not change column", () => {
  const p = plan({ id: "P1", name: "Almost", column: "now", tasks: [{ id: "T1", title: "Last", status: "notStarted" }] });
  const r = K.tickTodo(p, "T1", TODAY);
  assert.ok(r.allDone);
  assert.strictEqual(p.column, "now");
  assert.strictEqual(K.COPY.allDoneToast, "All to-dos on this card are done.  Drag it to Done when you are ready.");
});

t("K6 due-string normalisation and overdue (Chicago date, even if the zone is passed in)", () => {
  assert.deepStrictEqual(K.normalizeDue("2026-11-16 (to confirm)"), { due: "2026-11-16", due_qualifier: "to confirm" });
  assert.deepStrictEqual(K.normalizeDue("2026-11-16 (proposed)"), { due: "2026-11-16", due_qualifier: "proposed" });
  assert.deepStrictEqual(K.normalizeDue("to confirm"), { due: null, due_qualifier: "to confirm" });
  assert.deepStrictEqual(K.normalizeDue("week of 2026-12-14"), { due: "2026-12-14", due_qualifier: "week of" });
  assert.deepStrictEqual(K.normalizeDue("2027-01 (to confirm)"), { due: "2027-01-01", due_qualifier: "to confirm" });
  assert.deepStrictEqual(K.normalizeDue("2026-11-13"), { due: "2026-11-13", due_qualifier: null });
  assert.ok(K.isOverdue("2026-11-12", TODAY));
  assert.ok(!K.isOverdue("2026-11-13", TODAY));
  assert.ok(!K.isOverdue(null, TODAY));
  const p = plan({ id: "P1", name: "Late", column: "now", tasks: [{ id: "T1", title: "Confirm it", due: "2026-11-10", due_qualifier: "to confirm", status: "notStarted" }] });
  const c = K.planToCard(p, TODAY);
  assert.ok(c.overdue);
  assert.ok(c.todos[0].overdue);
  assert.strictEqual(c.todos[0].overdueLabel, "Overdue · to confirm");
  const done = plan({ id: "P2", name: "Finished late", column: "done", tasks: [{ id: "T1", title: "Old", due: "2026-11-01", status: "completed", percent: 100, completedOn: "2026-11-02" }] });
  assert.ok(!K.planToCard(done, TODAY).overdue, "completed tasks never flag overdue");
});

t("K7 money and email are refused all-or-nothing on Kanban JSON import", () => {
  const money = clone(SEED); money.cards[0].project = GF.money[0];
  const r1 = K.importKanbanJson(money, emptyStore(), NOW, TODAY);
  assert.ok(!r1.store); assert.ok(r1.rejects.some(x => /pricing|dollar|money/i.test(x)));
  const email = clone(SEED); email.cards[0].todos[0].text = "Ping jordan@contoso.example";
  const r2 = K.importKanbanJson(email, emptyStore(), NOW, TODAY);
  assert.ok(!r2.store); assert.ok(r2.rejects.some(x => /email/i.test(x)));
  assert.strictEqual(emptyStore().plans.length, 0);
});

t("K8 seed import add-or-update by id does not delete an unmatched existing plan; first import can set today_one_thing when empty", () => {
  const existing = { schema_version: 1, updated_at: NOW, plans: [plan({ id: "PLAN-KEEP", name: "Existing Example", tasks: [{ id: "TX", title: "Stay", status: "notStarted" }] })] };
  const r = K.importKanbanJson(clone(SEED), existing, NOW, TODAY);
  assert.ok(r.store);
  assert.ok(r.store.plans.some(p => p.id === "PLAN-KEEP"), "unmatched existing plan stays");
  assert.ok(r.store.plans.some(p => p.id === "PLAN-NW3"));
  assert.strictEqual(r.store.today_one_thing.card_id, "PLAN-NW3");
  assert.strictEqual(r.store.today_one_thing.reason, "Send the riser markup today.");
  const again = { schema_version: 1, updated_at: NOW, today_one_thing: { card_id: "PLAN-KEEP", reason: "Already picked.", set_on: "2026-11-12" }, plans: r.store.plans };
  const r2 = K.importKanbanJson(clone(SEED), again, NOW, TODAY);
  assert.strictEqual(r2.store.today_one_thing.card_id, "PLAN-KEEP", "a later import leaves a user-set banner alone");
});

t("K9 import update that would drop unmentioned tasks asks for confirm", () => {
  const st = K.importKanbanJson(clone(SEED), emptyStore(), NOW, TODAY).store;
  const slim = clone(SEED);
  slim.cards = [Object.assign({}, slim.cards[0], { todos: [{ id: "T-NW-1", text: "Mark up sheet 3", due: "2026-11-13", status: "open" }] })];
  const ask = K.importKanbanJson(slim, st, NOW, TODAY);
  assert.ok(ask.needsConfirm && ask.needsConfirm.some(x => x.planId === "PLAN-NW3"));
  assert.ok(!ask.store);
  const skipped = K.importKanbanJson(slim, st, NOW, TODAY, { skipPlanIds: ["PLAN-NW3"] });
  assert.ok(skipped.store);
  assert.strictEqual(skipped.store.plans.find(p => p.id === "PLAN-NW3").tasks.length, 2, "skip leaves the plan's tasks alone");
  const ok = K.importKanbanJson(slim, st, NOW, TODAY, { confirmPlanIds: ["PLAN-NW3"] });
  assert.ok(ok.store);
  assert.strictEqual(ok.store.plans.find(p => p.id === "PLAN-NW3").tasks.filter(t => t.status !== "completed").length, 1);
});

t("K10 export Kanban JSON is labelled Restricted and round-trips through the mapper", () => {
  const st = K.importKanbanJson(clone(SEED), emptyStore(), NOW, TODAY).store;
  const out = K.exportKanbanJson(st, TODAY);
  assert.ok(/Restricted - Internal Use Only/.test(out.notice));
  assert.ok(Array.isArray(out.cards));
  const back = K.importKanbanJson(out, emptyStore(), NOW, TODAY);
  assert.ok(back.store.plans.some(p => p.id === "PLAN-NW3" && p.column === "now"));
  assert.strictEqual(back.store.plans.find(p => p.id === "PLAN-HOLD").waiting_since, "2026-11-07");
});

t("K11 copy uses two spaces after sentences and the Oxford comma", () => {
  const two = s => /\.  [A-Z]/.test(s) || !/\. [A-Z]/.test(s);
  assert.strictEqual(K.COPY.allDoneToast, "All to-dos on this card are done.  Drag it to Done when you are ready.");
  assert.ok(two(K.COPY.allDoneToast));
  assert.ok(two(K.COPY.bannerEmpty));
  assert.ok(two(K.COPY.firstRun));
  assert.strictEqual(K.COPY.needsClustering, "Needs clustering");
  assert.ok(/, and /.test(K.COPY.firstRun) || /, and /.test(K.COPY.legendDue), "Oxford comma in a series");
});

t("K12 card accent: due status in every column except Waiting; waiting age in Waiting on others", () => {
  const due = (col, dueDate, extra) => K.accentForCard(K.planToCard(plan(Object.assign({ id: "P", name: "X", column: col, tasks: dueDate === false ? [] : [{ id: "T1", title: "A", due: dueDate, status: "notStarted" }] }, extra)), TODAY), TODAY);
  assert.strictEqual(due("now", "2026-11-10").key, "overdue");
  assert.strictEqual(due("now", "2026-11-10").color, "#E54D2E");
  assert.strictEqual(due("now", "2026-11-10").label, "Overdue");
  assert.strictEqual(due("next", "2026-11-13").key, "soon");
  assert.strictEqual(due("next", "2026-11-20").key, "soon"); // within 7 days of Nov 13 is through Nov 20
  assert.strictEqual(due("next", "2026-11-20").color, "#E0A100");
  assert.strictEqual(due("backlog", "2026-12-15").key, "later");
  assert.strictEqual(due("backlog", "2026-12-15").color, "#2AA876");
  assert.strictEqual(due("now", null).key, "none");
  assert.strictEqual(due("now", null).color, "#8A968F");
  assert.strictEqual(due("done", false).key, "done");
  assert.strictEqual(due("done", false).color, "#8A968F");
  assert.strictEqual(due("done", false).label, "Done");
  const doneLate = due("done", "2026-11-01");
  assert.strictEqual(doneLate.key, "done");
  assert.notStrictEqual(doneLate.label, "Overdue");
  const doneCard = K.planToCard(plan({ id: "PD", name: "Finished", column: "done", tasks: [{ id: "T1", title: "A", due: "2026-11-01", status: "notStarted" }] }), TODAY);
  assert.strictEqual(doneCard.overdue, false, "Done cards have no overdue flag");
  // overdue wins over a later open to-do
  const mixed = K.accentForCard(K.planToCard(plan({ id: "P", name: "X", column: "now", tasks: [
    { id: "T1", title: "Late", due: "2026-11-01", status: "notStarted" },
    { id: "T2", title: "Future", due: "2026-12-15", status: "notStarted" }
  ] }), TODAY), TODAY);
  assert.strictEqual(mixed.key, "overdue");
  const w = (since) => K.accentForCard(K.planToCard(plan({ id: "P", name: "W", column: "waiting", waiting_since: since, tasks: [{ id: "T1", title: "A", due: "2026-11-01", status: "notStarted" }] }), TODAY), TODAY);
  assert.strictEqual(w("2026-11-13").key, "wait-new"); // 0 days
  assert.strictEqual(w("2026-11-13").color, "#4EA8FF");
  assert.ok(/^Waiting 0d$/.test(w("2026-11-13").label));
  assert.strictEqual(w("2026-11-10").key, "wait-new"); // 3 days
  assert.strictEqual(w("2026-11-09").key, "wait-mid"); // 4 days
  assert.strictEqual(w("2026-11-06").key, "wait-mid"); // 7 days
  assert.strictEqual(w("2026-11-06").color, "#E0A100");
  assert.strictEqual(w("2026-11-05").key, "wait-long"); // 8 days
  assert.strictEqual(w("2026-11-05").color, "#E54D2E");
  assert.ok(/^Waiting 8d$/.test(w("2026-11-05").label));
  // waiting age is used even if the to-do is overdue
  assert.notStrictEqual(w("2026-11-13").key, "overdue");
});

t("K13 moving a card into Waiting sets waiting_since; leaving clears it; reorder keeps it", () => {
  const p = plan({ id: "P1", name: "Move me", column: "now", tasks: [{ id: "T1", title: "A", status: "notStarted" }] });
  K.movePlanToColumn(p, "waiting", TODAY, 0);
  assert.strictEqual(p.column, "waiting");
  assert.strictEqual(p.waiting_since, TODAY);
  K.movePlanToColumn(p, "waiting", "2026-11-20", 1);
  assert.strictEqual(p.waiting_since, TODAY, "reorder or stay in Waiting keeps waiting_since");
  K.movePlanToColumn(p, "next", TODAY, 0);
  assert.strictEqual(p.column, "next");
  assert.ok(!p.waiting_since, "leaving Waiting clears waiting_since");
});

t("K14 readStore / normTask preserve column, order, today_one_thing, due_qualifier, source, and waiting_since", () => {
  const raw = {
    schema_version: 1, updated_at: NOW,
    today_one_thing: { card_id: "PLAN-A", reason: "Send the riser markup today.", set_on: TODAY },
    plans: [plan({
      id: "PLAN-A", name: "Riser markup", account: "Acme Fab", column: "waiting", order: 2,
      one_thing_next: "Wait for the pack.", owner_or_waiting_on: "Alex R.", notes: "A short note.",
      sources: ["example-capture.md"], waiting_since: "2026-11-07",
      tasks: [{ id: "PT-1", title: "Mark up sheet 3", status: "notStarted", due: TODAY, due_qualifier: "to confirm", source: "example-capture.md",
        checklist: [{ id: "C1", title: "Inner", done: false }] }]
    })]
  };
  const s = R.readStore(raw);
  assert.deepStrictEqual(s.rejects, []);
  assert.strictEqual(s.today_one_thing.card_id, "PLAN-A");
  const p = s.plans[0];
  assert.strictEqual(p.column, "waiting");
  assert.strictEqual(p.order, 2);
  assert.strictEqual(p.account, "Acme Fab");
  assert.strictEqual(p.one_thing_next, "Wait for the pack.");
  assert.strictEqual(p.waiting_since, "2026-11-07");
  assert.deepStrictEqual(p.sources, ["example-capture.md"]);
  assert.strictEqual(p.tasks[0].due_qualifier, "to confirm");
  assert.strictEqual(p.tasks[0].source, "example-capture.md");
  const nt = R.normTask(p.tasks[0]);
  assert.strictEqual(nt.due_qualifier, "to confirm");
  assert.strictEqual(nt.source, "example-capture.md");
  assert.strictEqual(nt.checklist[0].title, "Inner");
  // A simulated 00.11.002 readStore (today's field list only) would drop these fields — document this; 00.12 must not.
  const oldShape = { id: p.id, name: p.name, buckets: p.buckets, tasks: p.tasks.map(t => ({ id: t.id, title: t.title, bucketId: t.bucketId, assignees: t.assignees, status: t.status, percent: t.percent, start: t.start, due: t.due, priority: t.priority, labels: t.labels, notes: t.notes, account: t.account, checklist: t.checklist, completedOn: t.completedOn })), pinned: p.pinned };
  assert.strictEqual(oldShape.column, undefined);
  assert.ok(p.column, "00.12 readStore kept column");
});

t("K15 import project JSON does not strip column or waiting_since on a plan that already has them", () => {
  const st = R.readStore({
    schema_version: 1, updated_at: NOW,
    plans: [plan({ id: "PLAN-A", name: "Riser markup", column: "next", order: 1, waiting_since: null, tasks: [{ id: "PT-1", title: "Keep me", status: "notStarted", due: TODAY }] })]
  });
  // clear undefined waiting
  delete st.plans[0].waiting_since;
  const incoming = { schema_version: 1, plans: [{ id: "PLAN-A", name: "Riser markup", pinned: false, buckets: [{ id: "B1", name: "To do" }], tasks: [{ id: "PT-2", title: "New item", bucketId: "B1", status: "notStarted", percent: 0, due: null, priority: "medium", assignees: [], labels: [], notes: "", account: null, checklist: [], completedOn: null }] }] };
  const r = R.importProjectFile(incoming, st, NOW);
  assert.ok(r.store);
  const p = r.store.plans.find(x => x.id === "PLAN-A");
  assert.strictEqual(p.column, "next");
  assert.ok(p.tasks.some(t => t.id === "PT-1"));
  assert.ok(p.tasks.some(t => t.id === "PT-2"));
});

t("K16 schema_version stays 1; a v2 file is still refused", () => {
  assert.throws(() => R.readStore({ schema_version: 2, updated_at: NOW, plans: [] }), /schema_version/);
  const s = R.readStore({ schema_version: 1, updated_at: NOW, plans: [] });
  assert.strictEqual(s.schema_version, 1);
});

t("K17 columns display names include Waiting on others, never a bare Waiting label helper", () => {
  assert.strictEqual(K.COLUMNS.find(c => c.id === "waiting").label, "Waiting on others");
  assert.deepStrictEqual(K.COLUMNS.map(c => c.id), ["now", "next", "waiting", "backlog", "done"]);
});

t("K18 import refuses over-length fields, empty or long to-dos, and email assignees, all or nothing (M2)", () => {
  const base = () => ({
    notice: "Restricted - Internal Use Only",
    cards: [{
      id: "PLAN-OK", project: "Valid plan", account: "Acme Fab", column: "now", order: 0,
      todos: [{ id: "T1", text: "A short to-do", status: "open" }]
    }]
  });
  const good = K.importKanbanJson(base(), emptyStore(), NOW, TODAY);
  assert.ok(good.store);
  assert.strictEqual(good.store.plans.length, 1);
  const longAcct = base(); longAcct.cards[0].account = "A".repeat(81);
  const r1 = K.importKanbanJson(longAcct, emptyStore(), NOW, TODAY);
  assert.ok(!r1.store);
  assert.ok(r1.rejects.some(x => /account is too long/.test(x)));
  const longTodo = base(); longTodo.cards[0].todos[0].text = "A".repeat(256);
  const r2 = K.importKanbanJson(longTodo, emptyStore(), NOW, TODAY);
  assert.ok(!r2.store);
  assert.ok(r2.rejects.length);
  const emptyTodo = base(); emptyTodo.cards[0].todos[0].text = "";
  const r3 = K.importKanbanJson(emptyTodo, emptyStore(), NOW, TODAY);
  assert.ok(!r3.store);
  const mail = base(); mail.cards[0].todos[0].assignees = ["someone@contoso.example"];
  const r4 = K.importKanbanJson(mail, emptyStore(), NOW, TODAY);
  assert.ok(!r4.store);
  assert.ok(r4.rejects.some(x => /email/i.test(x)));
});

t("K19 example:true files are refused on import, and an example export is stamped so a real store will not take it (M3)", () => {
  const raw = { example: true, plans: [plan({ id: "PLAN-A", name: "Accounts", column: "now", tasks: [{ id: "T1", title: "A", status: "notStarted" }] })] };
  const r = K.importKanbanJson(raw, emptyStore(), NOW, TODAY);
  assert.ok(!r.store);
  assert.ok(r.rejects.some(x => /EXAMPLE DATA/.test(x)));
  const st = R.readStore(Object.assign({ schema_version: 1, updated_at: NOW, example: true }, { plans: raw.plans }));
  const out = K.exportKanbanJson(Object.assign(st, { example: true }), TODAY);
  assert.strictEqual(out.example, true);
  const back = K.importKanbanJson(out, emptyStore(), NOW, TODAY);
  assert.ok(!back.store);
});

t("K20 seed import sets Today's one thing from the payload, never from hardcoded repo text (M4)", () => {
  const card = { id: "PLAN-NW3", project: "Northwind Plant 3", account: "Northwind Example", column: "now", todos: [{ id: "T1", text: "Mark up sheet 3", status: "open" }] };
  const direct = K.importKanbanJson({ cards: [card], today_one_thing: { card_id: "PLAN-NW3", reason: "Send the riser markup today.", set_on: TODAY } }, emptyStore(), NOW, TODAY);
  assert.ok(direct.store);
  assert.strictEqual(direct.store.today_one_thing.card_id, "PLAN-NW3");
  assert.strictEqual(direct.store.today_one_thing.reason, "Send the riser markup today.");
  const def = K.importKanbanJson({ cards: [card], today_one_thing_default: { card_id: "PLAN-NW3", reason: "Feature this card today." } }, emptyStore(), NOW, TODAY);
  assert.strictEqual(def.store.today_one_thing.card_id, "PLAN-NW3");
  assert.strictEqual(def.store.today_one_thing.reason, "Feature this card today.");
  const noteId = K.importKanbanJson({ cards: [card], today_one_thing_card_id: "PLAN-NW3", today_one_thing_note: "A note from the file." }, emptyStore(), NOW, TODAY);
  assert.strictEqual(noteId.store.today_one_thing.card_id, "PLAN-NW3");
  assert.strictEqual(noteId.store.today_one_thing.reason, "A note from the file.");
  const noteOnly = K.importKanbanJson({ cards: [card], today_one_thing_note: "Pick a card for today." }, emptyStore(), NOW, TODAY);
  assert.ok(noteOnly.store);
  assert.ok(!noteOnly.store.today_one_thing || !noteOnly.store.today_one_thing.card_id);
  assert.ok(noteOnly.needsOneThing && noteOnly.needsOneThing.needsPick);
  assert.strictEqual(noteOnly.needsOneThing.reason, "Pick a card for today.");
  const custom = { card_id: "PLAN-OTHER", reason: "Already chosen.", set_on: TODAY };
  const st = R.readStore({ schema_version: 1, updated_at: NOW, today_one_thing: custom, plans: [plan({ id: "PLAN-OTHER", name: "Other", column: "now", tasks: [{ id: "T9", title: "Keep", status: "notStarted" }] }), plan({ id: "PLAN-NW3", name: "Northwind Plant 3", column: "now", tasks: [{ id: "T1", title: "A", status: "notStarted" }] })] });
  const keep = K.importKanbanJson({ cards: [card], today_one_thing: { card_id: "PLAN-NW3", reason: "Send the riser markup today." } }, st, NOW, TODAY);
  assert.strictEqual(keep.store.today_one_thing.card_id, "PLAN-OTHER", "a user-chosen one thing is not overwritten");
});

t("K21 new locked / example / seed copy uses two spaces after sentences", () => {
  assert.ok(K.wordingOk(K.COPY.lockedStrip) && K.wordingOk(K.COPY.lockedEdit) && K.wordingOk(K.COPY.unlockFirst));
  assert.ok(K.wordingOk(K.COPY.exampleExport) && K.wordingOk(K.COPY.exampleImport));
  assert.strictEqual(K.COPY.unlockFirst, "Unlock first (File → Encryption…).");
  assert.ok(/Unlock to see your cards/.test(K.COPY.lockedStrip));
});

t("K22 readStore keeps kanban_seed_imported_at, and import records seed dates (L2)", () => {
  const r = K.importKanbanJson({ generated: "2026-11-10T12:00:00-06:00", cards: [{ id: "PLAN-NW3", project: "Northwind Plant 3", column: "now", todos: [{ id: "T1", text: "Mark up sheet 3", status: "open" }] }] }, emptyStore(), NOW, TODAY);
  assert.strictEqual(r.store.kanban_seed_generated, "2026-11-10T12:00:00-06:00");
  assert.strictEqual(r.store.kanban_seed_imported_at, NOW);
  const s = R.readStore(r.store);
  assert.strictEqual(s.kanban_seed_generated, "2026-11-10T12:00:00-06:00");
  assert.strictEqual(s.kanban_seed_imported_at, NOW);
});

t("K23 import reject messages name the file card by id, title, and position, not store order (N4)", () => {
  const existing = emptyStore();
  existing.plans = [plan({ id: "PLAN-KEEP", name: "Already here", column: "now", tasks: [{ id: "TK", title: "Keep me", status: "notStarted" }] })];
  const raw = {
    cards: [
      { id: "PLAN-NEW", project: "Incoming card", account: "A".repeat(81), column: "now", todos: [{ id: "T1", text: "A short to-do", status: "open" }] }
    ]
  };
  const r = K.importKanbanJson(raw, existing, NOW, TODAY);
  assert.ok(!r.store);
  assert.ok(r.rejects.some(x => /card 1 "Incoming card" \(PLAN-NEW\): account is too long/.test(x)), r.rejects.join(" | "));
  assert.ok(!r.rejects.some(x => /^plan 2:/.test(x)), "must not number by merged store position");
});

t("K24 any truthy example stamp, an EXAMPLE DATA notice, or shipped example ids are refused even when the stamp is stripped (M3)", () => {
  const card = { id: "PLAN-A", project: "Accounts", column: "now", todos: [{ id: "T1", text: "A short to-do", status: "open" }] };
  const stringStamp = K.importKanbanJson({ example: "true", cards: [card] }, emptyStore(), NOW, TODAY);
  assert.ok(!stringStamp.store);
  const notice = K.importKanbanJson({ notice: "EXAMPLE DATA — fictional only", cards: [card] }, emptyStore(), NOW, TODAY);
  assert.ok(!notice.store);
  const stripped = { cards: [
    { id: "PLAN-A", project: "Accounts", column: "now", todos: [{ id: "T1", text: "A short to-do", status: "open" }] },
    { id: "PLAN-B", project: "Example Retrofit", column: "next", todos: [{ id: "T2", text: "Another to-do", status: "open" }] }
  ] };
  const r = K.importKanbanJson(stripped, emptyStore(), NOW, TODAY);
  assert.ok(!r.store, "stripped example ids must be refused");
  assert.ok(r.rejects.some(x => /EXAMPLE DATA/.test(x)));
  assert.strictEqual(K.looksLikeExample({ example: "true", cards: [card] }), true);
  assert.strictEqual(K.looksLikeExample({ example: false, cards: [{ id: "PLAN-REAL", project: "Real plan", todos: [] }] }), false);
});

t("K25 note-only seed does not prompt when Today's one thing is already set (N5)", () => {
  const card = { id: "PLAN-NW3", project: "Northwind Plant 3", column: "now", todos: [{ id: "T1", text: "Mark up sheet 3", status: "open" }] };
  const st = R.readStore({ schema_version: 1, updated_at: NOW, today_one_thing: { card_id: "PLAN-OTHER", reason: "Already chosen.", set_on: TODAY }, plans: [plan({ id: "PLAN-OTHER", name: "Other", column: "now", tasks: [{ id: "T9", title: "Keep", status: "notStarted" }] })] });
  const r = K.importKanbanJson({ cards: [card], today_one_thing_note: "Pick a card for today." }, st, NOW, TODAY);
  assert.ok(r.store);
  assert.ok(!r.needsOneThing, "do not prompt when the banner is already set");
  assert.strictEqual(r.store.today_one_thing.card_id, "PLAN-OTHER");
  const empty = K.importKanbanJson({ cards: [card], today_one_thing_note: "Pick a card for today." }, emptyStore(), NOW, TODAY);
  assert.ok(empty.needsOneThing && empty.needsOneThing.needsPick);
});

t("K26 example Waiting ages are computed from today so 2, 6, and 10 days stay visible (L8)", () => {
  const st = { schema_version: 1, updated_at: NOW, plans: [
    plan({ id: "PLAN-W2", name: "Waiting two-day pack", column: "waiting", waiting_since: "2026-10-17", tasks: [{ id: "T1", title: "A", status: "notStarted" }] }),
    plan({ id: "PLAN-W6", name: "Waiting six-day pack", column: "waiting", waiting_since: "2026-10-13", tasks: [{ id: "T1", title: "A", status: "notStarted" }] }),
    plan({ id: "PLAN-W10", name: "Waiting ten-day pack", column: "waiting", waiting_since: "2026-10-09", tasks: [{ id: "T1", title: "A", status: "notStarted" }] })
  ] };
  K.applyExampleWaitingAges(st, "2026-11-13");
  assert.strictEqual(st.plans[0].waiting_since, "2026-11-11");
  assert.strictEqual(st.plans[1].waiting_since, "2026-11-07");
  assert.strictEqual(st.plans[2].waiting_since, "2026-11-03");
  const acc = p => K.accentForCard(K.planToCard(p, "2026-11-13"), "2026-11-13");
  assert.strictEqual(acc(st.plans[0]).key, "wait-new");
  assert.strictEqual(acc(st.plans[1]).key, "wait-mid");
  assert.strictEqual(acc(st.plans[2]).key, "wait-long");
});

console.log(fail ? `FAILED ${fail}/${n}` : `ALL ${n} PASSED`);
process.exit(fail ? 1 : 0);
