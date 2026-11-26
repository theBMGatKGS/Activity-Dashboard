# Revenue potential feed (00.13.002)

The dashboard reads this feed only as `revenue-potential.js.enc` (envelope `purpose` `revenue`, AES-256-GCM with the Data folder's keyring).  On the GitHub hub it travels as an opaque `blob-<32 hex>.enc` like every other data file.  Never commit the plaintext or the `.enc` file.

## Load rules

- Encrypted, unlocked Data folder: decrypt `revenue-potential.js.enc` and load it.
- Encrypted, locked: the in-memory feed is cleared and the strip and chips stay off.
- A plaintext `revenue-potential.js` dropped into an *encrypted, unlocked* folder is validated, encrypted in place (newer `generated_at` wins), and deleted, the same way snapshots are handled.
- A plaintext copy in an *unencrypted* folder is not read and is reported.
- There is no folder-less path.  A plaintext `revenue-potential.js` beside the app is never loaded, including over `file://`, over http, and when a stored folder's permission has lapsed.  Tests inject a fixture in memory (`DASH.revenue.load`) or read the encrypted folder.

## Installing the feed

1. Generate the JavaScript file outside the repo:

       python3 tools/make_revenue_js.py accounts.csv projects.csv /path/outside/repo/revenue-potential.js

   The converter refuses to write a path inside the repo that git does not ignore.

2. On a computer where the dashboard is already encrypted and unlocked (the data passphrase lives there, never on the box), copy that `.js` file into the Data folder and Sync (or wait for the next automatic sync).  The app writes `revenue-potential.js.enc` and deletes the plaintext.  If GitHub sync is on, the next sync uploads the `.enc` file to the private data hub.

   Caution: if the Data folder is cloud-synced (for example OneDrive), the plaintext copy can reach OneDrive version history or the recycle bin before the app encrypts it and deletes the working file.  Deletion is an ordinary remove, not a secure wipe.  Encrypting first with `tools/encrypt_file.js` on that same computer avoids leaving a plaintext file in the Data folder.

   Alternatively, on that same computer only, you can encrypt before copying:

       DASH_PASSPHRASE=… node tools/encrypt_file.js Data/keyring.json revenue revenue-potential.js Data/revenue-potential.js.enc

   The passphrase is read from the environment, never from an argument.  Then delete the plaintext `.js`.  Do not run this on the box.

3. Other computers and an iPad receive the `.enc` file from the hub after unlock.

## Shape

The plaintext (and the decrypted envelope) is `window.DASH_REVENUE_POTENTIAL = { … };` with `generated_at`, `accounts`, and `projects`.  Account integer fields include `capturable_low_usd`, `capturable_high_usd`, and `capturable_mid_usd`.  `revenue_tier` must be exactly `Tier 1`, `Tier 2`, or `Tier 3`.  Text fields are checked with `js/rules.js` `hasMoney`.  Numeric `*_usd` values are integers and are not run through that text guard.

Every on-screen figure is labelled "Estimate (public data)."  Exports (Copy for manager, SAM bullets, Word, Planner CSV / xlsx / Graph JSON, projects CSV) must not contain the feed.
