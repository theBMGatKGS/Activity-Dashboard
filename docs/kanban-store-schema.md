# Kanban board fields on the Projects store (00.12.000)

The Kanban tab and `kanban.html` are a second view of the same encrypted source of truth, `projects-store.json.enc` (purpose `projstore`, IndexedDB SECRET key `projectsStore`).  `schema_version` stays **1**.  New fields are optional.  A file written by 00.11.002 still loads.  `readStore` and `normTask` in 00.12.000 keep the fields below when they are present.

This note is the board-field contract.  The plan, bucket, and task rules in `docs/projects-feed-schema.md` still apply (names only, no pricing or dollar figures, no email addresses).

## Store-level

| Field | Shape |
|---|---|
| `today_one_thing` | `{ card_id, reason, set_on }` or omitted.  `card_id` is a plan id.  `set_on` is `YYYY-MM-DD`.  The banner shows this plan as Today's one thing. |
| `kanban_seed_generated` | Optional ISO timestamp from a Kanban JSON import's `generated` field.  Not a live feed time. |
| `example` | `true` on EXAMPLE DATA only.  Never written to the Data folder. |

## Plan-level (one card = one plan)

| Field | Shape |
|---|---|
| `column` | `now` \| `next` \| `waiting` \| `backlog` \| `done`, or omitted.  Omitted means Backlog, or Done when every task is completed (empty plans go to Backlog).  The on-screen label for `waiting` is **Waiting on others**. |
| `order` | Number.  Sort key within a column, lower first. |
| `account` | Account name, optional. |
| `one_thing_next` | Short next-action line on the card. |
| `owner_or_waiting_on` | Name only.  Waiting cards may show "Waiting on \<name\>." |
| `notes` | Plan notes (board editor).  Same length and pricing / email guards as task notes. |
| `sources` | Optional string array. |
| `waiting_since` | `YYYY-MM-DD`, optional.  Set to today's America/Chicago date when a card **enters** Waiting on others.  Kept if the card is reordered in that column.  Cleared when it leaves.  On import, a waiting card with no date gets the import / today date.  Waiting-age color uses this field, not the due date. |
| `pinned` | Existing Front and center flag.  Unchanged. |

## Task-level (one to-do = one task)

Existing task fields are unchanged.  Optional additions that `normTask` now keeps:

| Field | Shape |
|---|---|
| `due_qualifier` | `to confirm` or `proposed` (and the due-string forms in the mapper: `YYYY-MM-DD (to confirm\|proposed)`, bare `to confirm`, `week of YYYY-MM-DD`, `YYYY-MM (to confirm)` → first of month). |
| `source` | Optional short source tag. |

A "Waiting on" bucket still marks a to-do as waiting.  Ticking a to-do sets `status` to `completed`, `percent` to 100, and `completedOn` to today.  Completing every to-do does **not** move the card; the board asks you to drag it to Done.

## Card colors

Cards use a left accent stripe and a matching tag, driven by the CSS hook `--kanban-accent`.  Color is not the only cue: the tag has text.

- Every column except Waiting on others uses **due status** of open or waiting to-dos: Overdue `#E54D2E`, Due soon (today through today+7 inclusive) `#E0A100`, Due later `#2AA876`, No date `#8A968F`.
- In Waiting on others the color is **waiting age** from `waiting_since`: 0–3 days `#4EA8FF`, 4–7 days `#E0A100`, 8+ days `#E54D2E`.

Those hues are color-blind-safe on the Hardline dark theme.

## Import / export

File → Import / Export Kanban JSON (and the same actions on `kanban.html`) write a projection, not a second store.  Exports are labelled **Restricted - Internal Use Only**.  Import adds or updates by plan id and does not wipe unmatched plans.  A dollar figure or an email address refuses the file all or nothing.  Import needs an encrypted, unlocked Data folder, not EXAMPLE DATA.

## Mixed-version risk

A computer still on 00.11.002 that saves this store can strip the new board fields.  Upgrade every computer that shares the Data folder or hub before relying on columns, order, Today's one thing, or waiting age.

The Projects tab is **not** retired in 00.12.000.  Both views stay in sync through the same `saveStore` path and `BroadcastChannel("dash-kanban-v1")`.
