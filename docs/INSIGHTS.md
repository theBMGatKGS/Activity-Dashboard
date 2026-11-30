# Insights wall (00.14.000)

The **Insights** tab (after Kanban) and the standalone **insights.html** show one wall: a 3D "second brain" sphere of accounts, contacts, projects, trips and health nodes, plus eleven cards.  Both surfaces run the same code (`js/insights*.js`, `insights.css`) and share the same unlock and encryption.  `insights.html` redirects to `index.html?view=insights&standalone=1`, so the Data folder, IndexedDB cache and unlock are shared even from `file://`.

## What feeds it
| Card | Source | Notes |
| --- | --- | --- |
| Sphere | Inbox snapshot accounts, contacts, plan tasks, trips | up to 8 accounts (Tier 1 first), 12 contacts, 8 projects, 32 trips; health nodes only when data exists |
| Meetings (in Comms and the header) | calendar feed + snapshot events | all-day, private-hold and travel-calendar events are not counted |
| Comms | touches in the snapshot, time entries fill gaps | calls, emails, meetings per day |
| Travel | trips feed | days away, flights, transit hours; time zones only from `segments[].tz` |
| Top insights | derived from the cards above | one line per finding, changed lines are outlined |
| Sleep, HRV + resting HR, Meetings x Sleep | Health Auto Export import | muted until the first import |
| Energy + Focus, Sleep -> Focus, Travel -> Energy, Post-trip recovery, Best focus days | none yet | muted with a message; they light up when a source exists |

Days are Central Time (the dashboard's day).  The windows are Day, Week, Month and Year (up to 380 days of history).  **Dynamic** auto-cycles the windows and spins the sphere; **Calm** holds the window you choose and stops motion.  The choice is stored in this browser (`dash-insights-calm-v1`).  `prefers-reduced-motion` forces Calm.  `?calm=1`, `?range=week` and `?cycle=<seconds>` (0 = off) are available for testing.

## Health import (encrypted only)
1. In Health Auto Export (iPhone) export **JSON, version 2** with steps, resting heart rate, heart rate variability and sleep analysis.
2. In the dashboard: **File -> Import health export (Health Auto Export JSON)...**, or **Import health...** on the wall.
3. Only those four metrics are kept, as one row per day: steps, resting HR, HRV, sleep hours, deep / REM / awake hours and a sleep-quality score.  Source names, locations, workouts and every other metric are dropped before anything is stored.
4. The store is `health-store.json.enc` in the encrypted Data folder (AES-256-GCM, purpose `health`) and the encrypted IndexedDB cache `healthStore`.  It is never exported, never in git and cleared when you lock.  Lock in any dashboard tab also locks every other open tab and wall page of the same browser (a BroadcastChannel signal, with a `storage` event as the fallback); the signal carries no data.  A malformed file is skipped with a notice, and rows whose date is not a real calendar day (including `__proto__`, `constructor` and `prototype`) are dropped before anything is stored.  Each machine merges the others' days (newest day wins) so a second computer picks it up after sync.
5. An import is refused, with nothing written, when the folder is not encrypted, is locked, or the wall is showing EXAMPLE DATA.  A newer import for the same day replaces the older one.  Notices show counts only.

`*.enc`, `health-*.json`, `health-export*` and `HealthAutoExport*` are in `.gitignore`.  The only health file in git is the fictional `tests/fixtures/example-health-export.json`.

## Time zones (Travel must send `segments[].tz`)
Zones crossed come only from each trip segment's `tz` (an IANA name) compared with the trip's `homeTz`.  Until Travel always sends `segments[].tz`, the Travel card and Top insights say **"no tz data"** instead of guessing.

## Focus stub
`DASH.idata.focusMinutesFromTime(entries)` in `js/insights-data.js` returns `null` today.  It is the place to add focus minutes from time-log `work` entries; once it returns numbers the Energy + Focus, Sleep -> Focus and Best focus days cards need only an energy source to go live.

## Colors and thresholds
Five statuses, best to worst, blend along a red -> orange -> yellow -> lime -> green -> bright-green path (OKLCH hue path).  Blue is never a status.

| Step | Status | Color | Cue |
| --- | --- | --- | --- |
| 1 | ideal | bright green `#72ff8f` | star |
| 2 | on track | green `#2fcf68` | circle |
| 3 | slipping | yellow `#ffe03a` | square |
| 4 | less than favorable | orange `#ff9a1f` | triangle |
| 5 | serious jeopardy | red `#ff3b3b` | diamond |

Blue and cyan are chrome and **ungraded** series only (calls, emails, trip counts, neutral nodes).  No pink or magenta anywhere; violet appears only in the lockup (the portrait circle and wordmark).  Every status also has a shape cue, so color is never the only signal.  `tests/insights_colorcheck.py` enforces this on the source, the palette scale, the rendered DOM and screenshots.

The scale starts from these **default thresholds** (the sandbox defaults, shipped as is).  **Recalibrate after about one week of real data**: edit `SPEC` in `js/insights-palette.js` (the stop tables) and re-run `tests/insights.test.js`.

| Metric | Rule |
| --- | --- |
| Sleep (hours) | >= 7.5 ideal; 7 to 7.4 on track; 6.6 to 6.9 slipping; 6.1 to 6.4 less than favorable; < 6 serious jeopardy |
| Sleep quality (0-100) | >= 90 ideal; 74 to 86 on track; 66 to 71 slipping; 58 to 64 less than favorable; < 50 serious jeopardy |
| Energy (0-100, no source yet) | >= 82 ideal; 56 to 74 on track; 50 to 52 slipping; 42 to 46 less than favorable; < 36 serious jeopardy |
| HRV vs your 90-day baseline | >= +12% ideal; -6% to +6% on track; -16% to -10% slipping; -27% to -20% less than favorable; < -32% serious jeopardy |
| Resting heart rate vs baseline (lower is better) | <= -6% ideal; -2% to +5% on track; +8% to +10% slipping; +13% to +20% less than favorable; > +28% serious jeopardy (lower is better) |
| Steps (goal 8,000) | >= 10,000 (125%) ideal; 95% to 115% on track; 82% to 88% slipping; 65% to 75% less than favorable; < 55% serious jeopardy |
| Meetings per day | <= 2.5 ideal; 3.5 to 6 on track; 7 slipping; 8 to 9 less than favorable; >= 10.5 serious jeopardy |
| Meeting hours per day | <= 2 ideal; 3 to 4.2 on track; 4.6 to 4.9 slipping; 5.3 to 5.8 less than favorable; >= 6.4 serious jeopardy |
| Calls per day | ungraded (no target): blue |
| Emails per day | ungraded (no target): blue |
| Days away per month | <= 3 ideal; 5 to 9 on track; 10 slipping; 11 to 18 less than favorable; >= 21 serious jeopardy |
| Time zones crossed | 0 ideal; 1 to 3 on track; 3.5 to 3.8 slipping; 4 to 5 less than favorable; >= 6.5 serious jeopardy |
| Transit hours per day | <= 1 ideal; 2 to 7 on track; 7.5 to 7.8 slipping; 8 to 11 less than favorable; >= 14 serious jeopardy |
| Post-trip recovery (days) | <= 1 ideal; 2 to 3 on track; 4 slipping; 5 to 6 less than favorable; >= 7 serious jeopardy |
| Post-trip energy vs baseline (points) | >= -1 ideal (fully recovered); -4 to -2 on track; -5 to -4.5 slipping; -9 to -6 less than favorable; < -11 serious jeopardy |
| Energy cost of a trip (points) | >= 0 ideal; -4 to -17 on track; -19 to -20.5 slipping; -22 to -24 less than favorable; <= -30 serious jeopardy |
| Account touch vs cadence | 40% or more ahead of cadence ideal; 20% ahead to 30% overdue on track; 50% to 60% overdue slipping; 80% to 105% overdue less than favorable; > 115% overdue serious jeopardy |
| Contact | ungraded: nothing pending, neutral tint |
| Contact waiting (days) | waiting <= 14 d on track; 17 to 21 d slipping; 24 to 38 d less than favorable; >= 45 d serious jeopardy |
| Project due date | due > 40 d ideal; due in 8 to 28 d on track; due within 6 d slipping; overdue 1 to 5 d less than favorable; overdue > 6 d serious jeopardy |

## Names are text, never markup
Account, contact, project and trip names come from feeds that outside senders can shape.  Every such string is passed through `DASH.iutil.escapeHtml` (`js/insights-util.js`) before it is put into the sphere tooltip or a card.  `tests/insights.test.js` checks the helper and that each HTML-building line calls it; T46 injects HTML-bearing fictional names and checks nothing is injected.

## Files
`insights.html` and `js/insights-boot.js` (redirect), `js/insights-util.js` (shared escape helper), `insights.css` (all rules scoped under `#view-insights`; classes that would collide with `app.css` carry an `iw-` prefix), `js/insights-palette.js` (status scale), `js/insights-health.js` (import adapter and store), `js/insights-data.js` (feeds -> model), `js/insights-sphere.js` (canvas sphere), `js/insights.js` (cards and controls), `examples/example-insights.js` (fictional wall for EXAMPLE DATA), `assets/the-bmg-wordmark-blocks-wwbd.svg` and `assets/portrait-circle-navyteal-dark.svg` (lockup; both pure vector, no raster, no links; the portrait is titled "Illustrated portrait").  Fonts are the existing Space Grotesk and IBM Plex Mono.

## Queued follow-ups (not in 00.14.000)
- Restyle Kanban and Daily Focus to the same five-step palette.
- Recalibrate the thresholds after a week of real data.
- Travel always sends `segments[].tz`.
- Focus minutes from time-log work entries.

## What the name denylist does and does not cover
The private denylist (see `docs/release-checks.md`) guards what is committed and published.  It does not scrub anything at run time: after you unlock, the wall and the dashboard's own exports and print sheets show your real data, by design.  Insights itself has no export, print or network path; a cold load of the wall shows only the unlock dialog.

