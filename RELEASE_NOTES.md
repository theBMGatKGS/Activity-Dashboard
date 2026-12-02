# Release notes — Activity Dashboard

## 00.18.004_261202 (Dec 2 2026)
- **No more file picker for Industry info.**  When the Strategy Hub is set to write its pack into your Data folder, a normal sync (with the folder unlocked) imports the newest pack, encrypts it, deletes the plain file, and shows how many items came in.
- The newest pack is picked by the time written inside it, not by its file name.  A pack with no usable time, or one dated in the future, is refused and left in the folder.
- **Import Hub pack snapshot…** still works the same way.
- If `ci-rules.json` is missing, the banner says so, and the pack file waits in the folder until the rules are there.

## 00.18.003_261202 (Dec 2 2026)
- Fixed a stray red banner on the Industry info tab, "Snapshot not loaded: generated_at is missing…".  It was harmless (your data was kept) but wrong; it no longer appears.
- If you pick a Strategy Hub file with **File → Open snapshot…**, the app now says to use **Import Hub pack snapshot…** instead, and keeps your data.
- A missing `ci-rules.json` now shows a banner that says where the file goes.
- New Help section: **Industry info (Strategy Hub pack)**.

## 00.14.001_261130 (Nov 30 2026)
- **File → Repair clock stamps…** no longer stays blocked after a computer's clock was fast for a while.  When Repair is refused, a dialog shows which computer is ahead, which stamp or file, and by how much.
- The override runs only when this computer's clock is shown to be right.  With GitHub sync on, GitHub's clock is checked.  Without it, the computer that looks ahead must have saved its main time file since with a correct clock, after all its other edits (conflict copies included): open the dashboard there, let OneDrive finish syncing, and make any change, then try again.
- Click **My clocks are correct, repair anyway** to apply.  Enter and Space don't apply it, and Escape closes the dialog.  Your time file is backed up first.  The stale future-dated changes are re-stamped to now or earlier, in their original order, and the dialog first tells you how many entries will then show a newer edit.
- **File → Undo last clock override…** takes it back on every computer.
- In an encrypted folder, another computer's plaintext time file is now encrypted with its own save time and its override records intact.  A file this computer re-saved never counts as the other computer's proof.

## 00.14.000_261129 (Nov 29 2026)
- New **Insights** tab (after Kanban) and a standalone `insights.html` wall: a sphere of your accounts, contacts, projects, trips and health, with Day, Week, Month and Year windows and Dynamic or Calm motion.
- **File → Import health export…** reads a Health Auto Export JSON file (steps, resting heart rate, HRV, sleep).  It is saved encrypted only, and the import is refused while the folder is locked or unencrypted.  Until you import, the health cards are muted.
- Time zones show "no tz data" until trips include them.  Energy and focus cards stay muted until they have a source.
- Colors are a first set of defaults; they'll be tuned after about a week of real data.

## 00.13.004_261127 (Nov 27 2026)
- If the browser never answers its folder permission check, the dashboard still finishes loading, and ⚠ Reconnect Data folder opens the folder picker instead of doing nothing.  Pick `Dashboard/Data` and allow edit access.


## 00.13.003_261127 (Nov 27 2026)
- Housekeeping only: an unused plaintext-window helper is gone, and the revenue module comment now states that the feed is read from `revenue-potential.js.enc` after unlock, never from a plaintext file.


## 00.13.002_261126 (Nov 26 2026)
- The revenue feed is loaded only from the decrypted `revenue-potential.js.enc` after unlock.  A plaintext file beside the app is never read, even with no Data folder or when folder permission has lapsed.
- If you copy a plaintext `.js` into a cloud-synced Data folder so the dashboard can encrypt it, that copy can appear in OneDrive history or the recycle bin before Sync encrypts and deletes it.


## 00.13.001_261126 (Nov 26 2026)
- The revenue feed is now an encrypted Data file (`revenue-potential.js.enc`).  Drop the generated `.js` into an unlocked Data folder and Sync: the dashboard encrypts it and deletes the plaintext.  Lock hides the strip and chips until you unlock.
- Clean Word, Excel, and Graph JSON exports are no longer refused.  If an export is blocked, a message appears on screen.


## 00.13.000_261126 (Nov 26 2026)
- **Revenue potential.**  When a local revenue feed is in the Data folder, Totals shows a full-width estimate strip with three tier ranges, the as-of date, and accounts that have no plan yet.  Every figure is labelled "Estimate (public data)."
- Accounts shows a Revenue tier column with outlined Tier 1, Tier 2, and Tier 3 chips.  The same chips appear on Going Cold and overdue lists.  Chips show the tier only, never an amount.
- Without the feed, the strip, the column, and the chips stay off, and the rest of the dashboard is unchanged.
- Copy for manager, SAM bullets, Word, and Planner exports stay free of the feed.


## 00.12.000_261115 (Nov 15 2026)
- **Kanban board.**  A new Kanban tab sits after Projects, and File → Open Kanban board… opens a wider standalone board (`kanban.html`) for a second screen.  Both are a second view of the same encrypted Projects store.  One card is one plan; each task is a to-do on that card.  The Projects tab stays, and an edit in either view shows in the other.
- Standalone layout: three wide columns (Now, Next, and Waiting on others) plus slim Backlog and Done rails you can expand.  Cards use large Distance-scale type, the Hardline dark look, and full open checklists.
- Cards have a left color stripe and a small matching tag: due status (Overdue, Due soon, Due later, or No date) in every column except Waiting on others, where the color is how long the card has been waiting (0–3 days, 4–7 days, or 8+ days).  A short legend sits above the board.
- File → Import / Export Kanban JSON writes a labelled Restricted - Internal Use Only file.  Import adds or updates by plan id and does not wipe unmatched plans.  It needs an encrypted, unlocked Data folder, not EXAMPLE DATA.
- **Upgrade every computer** that shares this Data folder or hub before you rely on board columns.  A computer still on 00.11.002 that saves the store can strip the new Kanban fields.
- The Projects tab is not retired in this revision.  That is a later step, only after this board is a suitable go-to, it aligns with Planner, and you say so.


## 00.11.002_261103 (Nov 3 2026)
- **SAM bullets** open in a side drawer, straight from the notebook.  Copy one account or Copy all once Notebook marks the month final; a Draft month shows the bullets with Copy turned off.  Until the 19th it opens last month, from the 20th this month.
- **Notebook access** (File menu): add a notebook-only token once per computer.  It's stored encrypted, cleared when you Lock, and never exported.
- **Notebook Outbox**: when you clear a to-do or update a project, a short line waits in the Outbox (unchecked), and any note you type goes in checked.  You pick what to send.  Sending adds them to that day's inbox file on the dashboard/inbox branch, which Notebook merges.  Notes you don't send stay until you send or discard them.
- **Opened snapshots sync**: File → Open snapshot… now saves the snapshot encrypted, so your other computers get it.  The newer snapshot always wins.
- Saves that wait for the next sync (Projects, Accounts, Events, Links) now hold a reload instead of being dropped, and say so in the sync chip.

## 00.11.001_261102 (Nov 2 2026)
- Saves run on their own.  Time entries and Log Touch save to the Data folder automatically, with no manual sync step.
- A failed save stays queued on this computer (encrypted, never plaintext), retries with backoff (5 s up to 5 min), and survives a reload or an update.
- Reload and updates park any unsaved work first, so nothing is thrown away.  One failure is counted once, not two or three times.
- The sync chip only shows the status ("retrying save").
- With GitHub sync and no Data folder, Projects, Accounts, Events and Links saves were refused by GitHub (a temporary file name it doesn't allow).  They now save, and a Projects copy kept on this computer is sent again on its own.
- If the browser closes its local storage connection (after sleep, for example), the dashboard reopens it on its own and retries at once.

## 00.11.000_261101 (Nov 1 2026)
**Time tracking**: a timer bar under the header.
- Pick a group, a type, and an account, then press Start, and Stop when you're done.  Add past covers time you forgot to time.  Time texted to the assistant arrives with the morning snapshot.
- Time is saved only when the Data folder is encrypted and unlocked, and it syncs to your other computers.
- Totals has a week and month time report, and File → Export time log (CSV)… saves it.

**Agenda** tab, after Calendar: meetings, events, and trips by week, day, or month, in Central Time.

**Log touch** replaces Log call, for calls, in-person meetings, emails, and Teams or text messages.

**Quick Launch**: seven buttons on Daily Focus and the Manager view.

**Manager report**: import the monthly sam-activity file, tick the bullets you want, and copy them as plain text, Markdown, or a Word file.

- Smaller fixes: the usage ring's colour matches the percent shown, and times in the repeated autumn hour say CDT or CST.

## 00.10.001_261101 (Nov 1 2026)
**Grok Bot usage on Daily Focus**: a fifth square, right of Going cold.
- A glowing ring fills to the weekly percent used, with the percent in the middle.  It's green up to 80%, amber above 80%, and red at 100% or when on-demand is Maxed.
- A slim line under today's meetings shows the on-demand percent of the limit (or "Maxed"), when each resets, and when the numbers are from, all in Central Time.  It says "stale" when the numbers are over 3 days old.  No dollar amounts are shown.
- Click the square, or press Enter on it, to open the usage details in a new tab.
- Links: a warning about a computer whose clock is ahead now says it clears once that clock is fixed.

## 00.10.000_261030 (Oct 30 2026)
**Events**: tradeshows and events in their own tab, after Accounts.
- Dates, times and location come from Outlook's "Tradeshows & Events" calendar (in the snapshot).  Details come from the notebook's events.md: File → Import events (events.md)….  It's read-only here and kept encrypted.
- A 120-day month strip sits above the list.  The list has Needs action, Upcoming, Undated, On hold, Details only and Past.  Past events stay under Past with the accounts you met there.
- Times are shown as Outlook shows them, with the zone label (for example ET or CT).
- Red flags: registration or room-block deadline within 7 days, travel not booked within 14 days, and a trip overlap once trip data has cities and dates.  Until then the tab says "Trip data not available".
- Daily Focus shows a 🎪 Events count of red-flag events only.  Each account in the Accounts tab lists its upcoming events and where you met them.
- When Outlook cuts off a long title, the tab asks once whether to link it to the matching notebook row.
- **Calendar** tab, after Accounts: your events at a glance.  It shows counts, the next 3 events, deadlines in the next 14 days, and four months with a red dot on days that need action.  Tap a day or card to open it in the Events list.  Meetings stay on Totals.
- File → Links… stores the Obsidian vault name and the notebook repo address, encrypted, and syncs them to your other computers and the iPad.  The newest change to each link wins.  File → SAM bullets… opens last month's `reports/sam-activity/YYYY-MM.md` (from the 20th, this month to date) or its sources file, in Obsidian or on GitHub.

## 00.09.001_261030 (Oct 30 2026)
- New snapshots aren't missed in an encrypted Data folder.  When the folder is unlocked, a plain `inbox-snapshot.js` or `.json` (dated names too, such as `inbox-snapshot-261030.js`) that is newer than the encrypted copy is encrypted, checked, loaded and then deleted, and a notice says so.  This happens at start-up and on every sync.
- When the folder is locked, the header says "New snapshot waiting · Unlock to import" instead of Stale.  Clicking the sync chip opens Unlock.  When the browser needs permission again, it says to reconnect the Data folder.
- "This computer's clock is ahead" warnings now expire after 24 hours, so a fixed clock stops being flagged.

## 00.09.000_261029 (Oct 29 2026)
**Accounts**: your strategic account plans, read-only, in six sections.
- File → Import account plans (Markdown)… brings in the plans from the notebook.  Each plan's open loops go into Projects (plan "Accounts – <account>") automatically, never twice.
- If a loop was reworded, or comes back with a later date after its task was completed, the Accounts tab asks first: Same task or New task.  Daily Focus shows how many questions are waiting.
- File → Import contacts (CSV)… adds titles and last touches to the stakeholder map.  Email and phone show only on screen behind "contact" and are never printed.
- Both imports need an encrypted, unlocked Data folder and are saved only encrypted.

## 00.08.001_261028 (Oct 28 2026)
- Your GitHub profile picture now shows in the upper-left corner (on screen only, not on printed sheets).

## 00.08.000_261028 (Oct 28 2026)
**Front and center**: pin a plan and keep its open tasks in view.
- On the Projects tab, pick a plan and press **📌 Pin to Front and center**. Its open tasks show at the top of Daily Focus and Projects, overdue first, until every task is completed. Unpin any time.
- **File → Import project JSON…** brings in a whole plan: buckets, tasks, notes and named checklist items, and whether it is pinned. The usual rules apply (no pricing or dollar figures, no email addresses); if anything fails, nothing is imported and the problems are listed. Import needs an encrypted, unlocked Data folder. Delete the file you picked afterwards: it is not encrypted.

## 00.07.000_261027 (Oct 27 2026)
**Projects tab**: plan your projects in the dashboard and hand them to Planner as files.
- Make plans, buckets and tasks, with checklists, owners (pick from the list or type a name), status, progress, priority, start and due dates, labels and notes.
- Squares count open, overdue, due today, in progress and unassigned tasks. Filter by plan and owner; tick Show completed for finished tasks.
- **Export** Planner-ready **CSV**, **Excel (xlsx)** (one sheet per plan) and **Graph JSON** (plan, buckets, tasks and task details). Planner itself can't import CSV or xlsx: those files match the layout of Planner's "Export plan to Excel", for Excel or an import tool. The Graph JSON is for a Graph-based import. Nothing is sent to Planner or Microsoft Graph.
- No pricing or dollar figures: a task, checklist item, plan or bucket containing an amount isn't saved.
- Saved encrypted: in the browser, and in the Data folder as `projects-store.json.enc` once the folder is encrypted. Exports ask first because they are plain files.
- Optional: File → Import Planner export into Projects copies an encrypted Planner export (`projects.json.enc`).
- Prints in the print colors.

## 00.06.000_261024 (Oct 24 2026)
**Today strip** on Daily Focus, under the squares.
- Today's meetings on a timeline from 07:00 to 19:00, wider when something starts earlier or ends later, in your computer's time zone. Client meetings are gold, internal blue, private holds grey. Meetings at the same time sit side by side in their own lanes and are hatched.
- Travel that affects today shows as an amber band (drive, flight), with a **leave by** time (flight − drive − 90 minutes) and tonight's hotel with its cancel-by time.
- To Do markers: ▼ red for overdue, ▼ green for due today. A green line marks now.
- Click a meeting (or press Enter on it) for its details: time, place, Teams link, attendee domains and count, the account, linked To Do items, open loops and today's itinerary. Esc closes it.
- "Calendar as of …" shows how fresh the calendar is: amber after 6 hours, red after 24.
- The calendar and trips come from new **encrypted** feeds written by the calendar and travel assistants. Until those are set up, meetings come from the Inbox snapshot as before and the chip says "No calendar feed".
- Prints in the print colors (outlined meetings, navy travel).

## 00.05.003_261024 (Oct 24 2026)
- **Today's Clear:** a thin progress bar under the four squares on Daily Focus shows how much of today's load you've cleared, for example "5 of 11 · 45%".
- It counts what's due today plus what's overdue (not Waiting on), starting from the first snapshot you see today. Ticking a task off in To Do or with ✓ Done here fills it; Undo empties it again.
- A snoozed item shows as a grey hatched piece and never counts as cleared. Overdue items still open show as red ticks under the bar. New items that turn up during the day add to the total ("+1 added today").
- Printed Daily Focus shows the bar as a flat navy fill with the counts written out.
- Screen readers announce it as a progress bar ("5 of 11 cleared, 1 snoozed, 2 overdue still open"). Reduced-motion settings turn off the fill animation.

## 00.05.002_261023 (Oct 23 2026)
- Fixed: if a computer was unlocked after the dashboard had started (for example after "Not now", reconnecting the Data folder, or resetting the passphrase with the recovery key), GitHub sync didn't start. It showed "Synced" but no ☁, kept showing EXAMPLE DATA and sent nothing. It now connects as soon as you unlock.
- If GitHub sync is set up but can't start (for example it was set up with a different passphrase setup), the top bar now says "⚠ GitHub not connected"; click it to set it up again.
- Lock now also disconnects GitHub sync until you unlock again.

## 00.05.001_261023 (Oct 23 2026)
- The dashboard now uses your computer's time zone, so it stays right when you travel. There's nothing to set: on a computer in Central time everything works as before.
- Today, Due Today, Overdue, the 8:00 return of Snooze, meeting times and the "As of" stamp all follow the zone. When the computer's zone changes, the dashboard notices within a minute (or as soon as you come back to the window) and updates without reloading.
- The current zone is shown next to the machine name in the top bar (for example "CT · America/Chicago").

## 00.05.000_261023 (Oct 23 2026)
**Daily Focus** is the new home screen.
- Four squares: **Due Today** (with ▲/▼ compared with the previous business day's snapshot), **Overdue**, **Waiting past due** and **Going cold** (your ★ key accounts with no touch in 14 days). Click one to jump to its section.
- Today's next meetings beside the squares, then sections: Due Today, Overdue, Owed to outside, Waiting past check-back, Going cold, Travel within 7 days, and Later this week (folded). About 12 rows; **+n more** opens the rest.
- On each row: **✓ Done** (with Undo), **Snooze** (Later today, Tomorrow, Next Monday, Pick date) and **Log touch**. Done hides the row until To Do catches up; the header counts what's "done here, not yet in To Do". The dashboard still never changes To Do.
- ★ key accounts: the first time, it offers to star your T1 accounts and you confirm. Change them with ☆/★ or File → Key accounts & internal people…, which also holds your internal-people list for "Owed to outside".
- Stars, Done and Snooze sync between your computers and the iPad inside your encrypted time file.
- File → Print Daily Focus…: one landscape page in the print colors.
- Keyboard: j/k move, d Done, s Snooze, t Log touch. Reduced-motion settings are honored. The fonts ship with the app, so it still works offline.
- The old Dashboard tab is now **Totals**; everything else is where it was.
- **Update every computer the same day:** a computer still on 00.04 ignores stars, Done and Snooze (it keeps all your time).

## 00.04.001_261023 (Oct 23 2026)
- Fixed: with GitHub sync on, an older snapshot from GitHub could replace a newer one in your Data folder. Now the newer valid copy always wins, and the one replaced is kept as a `.prev.enc` file.
- A snapshot the dashboard rejects is never uploaded and never replaces a good one; if GitHub holds a bad copy, the good local one replaces it.
- Renamed backup files in the Data folder are left alone and never uploaded.

## 00.04.000_261021 (Oct 21 2026)
Sync through your own private GitHub repo, so the work PC, the Mac and the iPad share the same data.
- File → GitHub sync…: enter the private repo and paste this computer's own access token. The dialog shows how to make the token (only the data repo, Contents read and write, one year).
- Only encrypted files and the locked keyring are ever sent. Your passphrase, data key and readable data stay on your devices. The token is saved encrypted in this browser.
- Computers with a Data folder keep it as the backup (e.g. `D:\!!Dashboard\Data` or OneDrive). The iPad uses GitHub directly in Safari, with no folder.
- The installed app is called Activity Dashboard. The page won't run inside another website's frame.

## 00.03.003_261021 (Oct 21 2026)
- Stricter security: the page runs only its own code and talks only to its own address.
- Deleting the older version's copy is more reliable when another tab has it open.

## 00.03.002_261021 (Oct 21 2026)
- When your data from the older version has been moved in and checked, the app offers to delete the older version's unencrypted copy in this browser. It only deletes it if you click OK.
- "Remember on this computer" is ticked by default.

## 00.03.001_261021 (Oct 21 2026)
- The copy each browser keeps is now encrypted too, with the same key. Nothing readable stays on the computer once the folder is encrypted, and nothing is cached while locked.
- The recovery key screen recommends a password manager plus a printed copy, and has a Print button.
- Exports stay plain and ask first.

## 00.03.000_261021 (Oct 21 2026)
Your data folder can now be encrypted, and the app can be installed.
- File → Encryption… encrypts every data file in the connected Data folder in the browser (AES-256-GCM). Pick a passphrase; save the recovery key it shows once. Other computers unlock with the same passphrase (or the recovery key, then set a new passphrase).
- Existing plaintext files are encrypted, checked and removed. Nothing readable stays in the synced folder.
- Opened from its https address in Edge or Chrome, it installs as an app (own window, works offline). Opening `index.html` from disk still works.

## 00.02.000_261019 (Oct 19 2026)
Two-machine time sync through a cloud-synced folder (e.g. OneDrive). Open the same `Dashboard/index.html` on two computers in Chrome or Edge, name each machine once, and connect the `Dashboard/Data` folder. Each machine writes only its own `Data/time-<machine>.json`, an append-only event log; all files (including sync-conflict copies) are merged deterministically, last writer wins per entry.

- Hybrid logical clock with UTC stamps; ⚠ Clock ahead warning for stamps more than 5 min in the future; stamps more than `holdHours` (default 24 h) ahead are held until real time catches up.
- File → Repair clock stamps re-stamps this machine's future-dated events at max(last correct stamp, the event's floor), capped at now; refused while this clock looks behind another machine. Repaired events supersede their originals (same machine only).
- One-time migration of 00.01 local time entries: automatic fills stamped at the meeting start, real adjustments at start + 1 ms, removals at start + 2 ms (removal wins). Malformed 00.01 data is skipped with a warning.
- Fallback without folder access: File → Save my time file… / Open time files….
- Tests: `sync.test.js` and `t20_sync.py` (two simulated machines, offline edits, conflict copies, migration).

**Install:** copy the app files to `<synced folder>/Dashboard/`. Real data lives in `Dashboard/Data/` (never shipped, git-ignored).

## 00.01.000_261019 (Oct 19 2026)
First build: local-file app (no server, no sign-in, no network calls). Status totals with week-over-week trends, calendar strip with conflicts, grouped To Do list, Going Cold (14 days without activity), time logging, notebook-log import, audience/subject guesses, workload view, landscape print sheet and a sanitized Manager sheet (withheld items never appear on it). Hardened CSV export against injection; snapshot validation is atomic.

Not in v1: By-account view, account-based Going Cold, the "My next three things" ranking; the Proposed tray is hidden.
