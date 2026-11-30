# Release checks

`bash tests/run_all.sh` runs every test.  For a release use `DASH_RELEASE=1 bash tests/run_all.sh`.

## Private denylist (names)
`tests/check_no_real_data.py` (T15) also checks every tracked text file (`.svg` and `.webmanifest` included) against a **private denylist of hashes**.  The list, and any plaintext list of names, are kept **outside the repo, on the box only**, in files readable by the owner only.  They are never committed, and the repo never contains a real account, project or person name.

- `DASH_DENYLIST` names the hash file.  If it is unset, `run_all.sh` uses `/workspace/private/denylist/dashboard-denylist.txt` when it exists (override the default with `DASH_DENYLIST_DEFAULT`).
- With `DASH_RELEASE=1` a missing or empty list fails the run.  Without it, the run prints a loud warning that names were not checked.
- Matches are reported as short hash ids, never as the words.
- T15 scans what could be committed: tracked files plus untracked files git does not ignore (so local scratch under an ignored folder is out of scope, and a force-added ignored file is still scanned).
- There is no allow list in this repo.  A word that is ordinary text in the last published tree cannot be guarded and is left out of the list (see below); nothing else is exempt.
- A release run also checks the list itself: it must have at least 5000 entries (`DASH_DENYLIST_MIN_ENTRIES`), be no older than 14 days (`DASH_DENYLIST_MAX_AGE_DAYS`), and be newer than every source file it was built from (the header records each source's sha256).  Otherwise the run fails with "stale or too small"; regenerate the list on the box.

### How text is compared
`tests/denylist_match.py` normalises both the text and the list: Unicode NFKC (fullwidth letters), zero-width and bidi characters removed, HTML entities decoded (twice), look-alike Cyrillic and Greek letters mapped to Latin, diacritics folded, apostrophes dropped, camelCase split and case folded.  JavaScript-style escapes (`\u0061`, `\u{61}`, `\x61`) and URL percent-encoding (also double-encoded) are decoded first, and a second reading maps leetspeak (0 o, 1 i or l, 3 e, 4 a, 5 s, 7 t, 8 b, @ a, $ s) inside words that mix letters and digits.  A second pass strips HTML tags first.  Only letters count: digits, underscores, hyphens and periods separate words, runs of single letters ("t e r m", "T.e.r.m") are joined, and two- and three-word names match spaced, hyphenated or run together.  Longer names (7+ letters) are also found inside longer words ("name" + "corp"), and 5-6 letter names at the start or end of a word.  `tests/test_denylist_match.py` covers each case with fictional terms.

### Regenerating the list
The generator is a box-only script (not in the repo).  It rebuilds the hashes from the current accounts, projects, contacts (last names, full names, companies, email domains) and the revenue feed's account, project and location names (names only; no amounts are read or written; the feed is a plain file on the box, so no passphrase is involved).  Regenerate it whenever those change, and before each release; a release run fails if the list is older than its sources.

Which words count as ordinary comes from the **last published tree (`origin/main`), never from the tree being released**:
- A form that already occurs in the published tree is ordinary text there, and is left out of the list.
- A form that occurs only in new content is **not** dropped silently.  The generator writes it to a box-only review file and fails until a human has reviewed it and listed its short id in the box-only approved-ids file.  A multi-word form in new content can never be approved.
- The generator prints counts and ids only; the review file (plaintext, mode 600) is for QA.
