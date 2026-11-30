# Release checks

`bash tests/run_all.sh` runs every test.  For a release use `DASH_RELEASE=1 bash tests/run_all.sh`.

## Private denylist (names)
`tests/check_no_real_data.py` (T15) also checks every tracked text file (`.svg` and `.webmanifest` included) against a **private denylist of hashes**.  The list, and any plaintext list of names, are kept **outside the repo, on the box only**, in files readable by the owner only.  They are never committed, and the repo never contains a real account, project or person name.

- `DASH_DENYLIST` names the hash file.  If it is unset, `run_all.sh` uses `/workspace/private/denylist/dashboard-denylist.txt` when it exists (override the default with `DASH_DENYLIST_DEFAULT`).
- With `DASH_RELEASE=1` a missing or empty list fails the run.  Without it, the run prints a loud warning that names were not checked.
- Matches are reported as short hash ids, never as the words.
- Approved (public) vendor or product names are accepted only through QA's own approved-terms file; there is no allow list in this repo.

### How text is compared
`tests/denylist_match.py` normalises both the text and the list: Unicode NFKC (fullwidth letters), zero-width and bidi characters removed, HTML entities decoded (twice), look-alike Cyrillic and Greek letters mapped to Latin, diacritics folded, apostrophes dropped, camelCase split and case folded.  A second pass strips HTML tags first.  Only letters count: digits, underscores, hyphens and periods separate words, runs of single letters ("t e r m", "T.e.r.m") are joined, and two- and three-word names match spaced, hyphenated or run together.  Longer names (7+ letters) are also found inside longer words ("name" + "corp"), and 5-6 letter names at the start or end of a word.  `tests/test_denylist_match.py` covers each case with fictional terms.

### Regenerating the list
The generator is a box-only script (not in the repo).  It rebuilds the hashes from the current accounts, projects and contacts (last names, companies, email domains), leaves out any form that is already ordinary text in the repo, and prunes anything that matches the current tree.  Regenerate it whenever the accounts, projects or contacts change materially, and before each release.
