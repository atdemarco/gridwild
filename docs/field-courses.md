# Duo Classroom Field Guide

Open Identify Unknowns → Duo Classroom → Field Guide. Each module reuses a comparison from `js/gw-genus-comparisons.js`, its named species accounts and their artwork. A completed run counts even at 0/3. The review list shows missed traits from a best run until the player gets 3/3 once. Seasonal notes use saved observations of the genus across years on this device.

## Coverage and curation

See the [field guide audit](field-guide-audit.md) for corrections, source checks, outstanding review questions and mobile test steps.

All 250 illustrated genera have practice. The 145 three-question modules include 87 lookalike pairs and 58 beginner contrasts. A beginner contrast teaches a conspicuous distinction, while a lookalike lesson focuses on separating similar examples. These labels reflect editorial judgment and do not measure misidentification rates.

The first 75 modules covered 132 genera. The next 70 introduce the remaining 118 genera, sometimes bringing back a familiar partner to make a clearer comparison. Lesson IDs and the original question order stay stable. Players with existing progress keep their mastered lessons and see 145 as the new total. Finishing a lesson counts both genera as studied, even if the player needs review. Each genus counts only once toward that total.

The snapshot for this selection is `gridwild_us_inat_hybrid_20261209_v001`. Run `scripts/rank-genus-accounts.sql` from the repo root in DuckDB to reproduce `docs/genus-reference-coverage.csv` against the local canonical parquet files. The original flag identifies the first 25 examples. We kept the first 100 accounts and added 120 by national frequency plus 30 teaching selections. Pieris has conflicting taxonomic uses. Fish, terrestrial isopods and lichens still lack a suitable guided lane.

The original 100 genera represent 12,411,697 of 50,634,031 observations with a known genus. The expanded 250 represent 20,253,133 of those records. This measures genus coverage before map rollups. It does not imply that the particular example species on the cards account for those observations.

Each example carries a guide link and an iNaturalist observation and photo ID. Cards check the taxon, license and attribution when opened. Public observations can change or disappear. The diagrams and clues remain available independently of photos. Use the linked species sources to review the writing and illustrations. No independent expert sign-off is implied.

## Learning in the field

Here → Discover nearby suggests lessons with at least one mapped genus in the selection. Unfound goals come first, followed by lessons with both genera present, seasonal evidence, unfinished mastery and record counts. Local counts cover all species in each genus. Practice also opens from genus cards and comparisons.

The course list, lesson results and saved goals read the full [Personal Atlas](personal-atlas.md) on this device. The overview counts unique course genera and shows how many mastered lessons have sightings of both genera. The same genus can contribute to several pairs. Sightings never change a lesson score.

After mastery, save an optional goal for either unseen genus. Goals are independent of quests and rewards. A goal stays in Field Guide until removed. Found status follows saved observations anywhere, including past observations, and can differ between devices. Goal edits sync privately with lesson scores. The server accepts additions only for mastered lessons and keeps one goal per genus. Different devices can edit different goals without overwriting the entire list. For conflicting edits to one genus the last change received wins.

## Me → My Knowledge

The private collection combines the 250 illustrated genera with a separate list of other genera from the current player's saved iNaturalist history. A finished lesson marks both genera studied, including a run with mistakes. Reading a card earns no credit. Each perfect lesson counts once overall and appears under both genera and each applicable group.

Gaps compares the selected map area, or the default Here area, with sightings anywhere on this device. Map filters and Here preview limits apply. Each month counts distinct genera across years. Two or more local records in that month can suggest a seasonal gap, even for a genus seen in another month. Undated sightings count only toward overall coverage. Missing records can reflect incomplete device history. The collection adds no public stats or new sync records.

## Progress and privacy

- Guest practice stays in the original browser record. There is no reliable owner for older browser data, so signing in starts a separate record for each GridWild player.
- The five original tracks and Field Guide sync completed lesson bests. Accuracy, badges, practice counts, Wildpoints and personal sighting notes stay outside this sync. A partial run does not earn completion.
- The browser queues the best completed run per lesson for a signed-in player. It retries on connection recovery, Classroom open or manual Sync. An empty queue still lets the player fetch results from another device.
- The Netlify function verifies the account session and grades the submitted choice IDs using the shared catalog. The private database stores the best score, question count, missed question positions and timestamp. Ties and lower scores leave the existing record unchanged.
- Keep lesson IDs and question order stable. Issue a new ID if changing a module's meaning or question count. The quiz is for practice and the answer key ships to the browser.
- There is no public profile data flow. Any future profile feature should derive opt-in summary counts on the server and keep individual lesson records private.

## Release and checks

Apply `supabase/migrations/20261220000000_classroom_progress.sql` before deploying the matching Netlify function and web client together. Until the backend is available the browser retains queued runs.

Run `node scripts/test-classroom.js` for course grading and progress tests. Run `node scripts/test-classroom-db.js` with `@electric-sql/pglite` on the Node module path to test the migration twice against an isolated in-memory database. If using the local party tools installation in PowerShell, set `$env:NODE_PATH=(Resolve-Path .netlify/party-tools/node_modules).Path` first. No production credentials are required.

To verify a release, finish a module with a mistake and open Review in a second browser signed into the same account. Earn 3/3, then sync on the first browser. Check that a later imperfect attempt leaves the module mastered. Switch accounts and confirm that the first player's progress is absent.
