# What cross-country does today, feature by feature

Research for [issue 8](https://github.com/StefanObie/crossland/issues/8).

## Summary

- Cross-country is one shared system run by one group of admins. It has no Organizations: athletes, clubs, seasons, programs and leagues are all global.
- A league is a race day that runs a **Program**: a reusable list of races, each with a start time and one or more age categories and distances.
- An athlete is identified by a system-issued **Athlete ID**, which is also the default bib and the barcode on their race tag. Clubs attach per season.
- Results are a **finishing order**. An admin types or pastes Athlete IDs in order. Times are optional, uploaded later and matched by position. There is no DNS, DNF or DQ, and results are public once saved.
- Age category is worked out from date of birth when a result is saved, then stored with it. Position in the category decides individual medals and interprovincial selection.
- Team medals (sum of finishing positions) are calculated in the database, but **no screen shows them**.
- Unfinished: bulk athlete upload, athlete merging, bib assignment, team management, licence numbers. Results appeals were removed.
- Crossland already has race-day capture, reconciliation, medals, roles and League visibility. It has no clubs, seasons, programs, multi-race days, registration, athlete pages or team scoring.

## How to read this

Behaviour comes from the old app's code and database migrations as of August 2026, not its docs folder, which is partly out of date. File paths under "Source" are in the private cross-country repo unless they say "crossland". Live data was not looked at, so the actual lists of age categories, distances, programs, regions and league types are **not** in this document. They exist only in the old production database.

"Crossland" below means this repo today, where `Organization` still has its old meaning (the future Association). New hierarchy words are Association → Organization → League.

## Same word, different thing

| Word                          | Cross-country                                                    | Crossland (`CONTEXT.md`)                                                                               |
| ----------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| League                        | A race day running a Program of several races                    | A race day with one session, split into run heats and swim heats                                       |
| League race (`league_race`)   | One race of the Program on that day, with its own results        | The start and closed state of one run heat                                                             |
| Race                          | One start, often mixing several age categories and distances     | A word the glossary avoids for both League and Heat                                                    |
| Season                        | A record with a name, start date, end date and championship date | A year typed on the League; the points table has its own season year                                   |
| Age category / Age group      | "Age category", worked out from date of birth                    | "Age group", set by the Start list entry and never worked out from age. The glossary avoids "category" |
| Not Classified / Unclassified | No category in that race fits the athlete's age and gender       | The age group and gender have no row in the points table                                               |
| Bib                           | An optional number per league, separate from the Athlete ID      | A printed tag carrying the Athlete number. The glossary avoids "bib number"                            |
| Athlete ID / Athlete number   | Issued by the system, unique across everything                   | Given by the Organization (the national number for biathlon), unique within it                         |
| Entry                         | An optional championship entry with a team                       | Every athlete on the Start list, with a heat and age group                                             |
| Team                          | Athletes scoring together (a region, club or province)           | Always staff: League team and Default team                                                             |
| Club                          | What an athlete runs for in a season                             | A word the glossary avoids for Organization. No club record exists                                     |
| Points                        | Sum of finishing positions; the lowest wins                      | A score from run and swim times; the highest wins                                                      |
| Position                      | A stored finishing place an admin can insert into or remove from | A Capture by the Placer that is voided, never edited                                                   |
| Timekeeper                    | Uploads a file of times                                          | Presses the Timer screen once per finisher                                                             |
| Admin                         | Runs the whole system                                            | Runs one Organization                                                                                  |
| Published                     | As soon as a result is saved                                     | When the heat is Closed (swim times as soon as they are recorded and ok)                               |

## Athletes

### Registering an athlete

**What a user can do.** Fill in a public registration form: first name, last name, date of birth, gender and club are required; SA ID number, email and phone are optional. The page is branded for Athletics Gauteng North, shows fixed entry fees, and has two steps: buy a ticket on Webtickets, then complete the form. On success the race tag sheet is emailed (if there is an email address) and the athlete's page opens.

**Rules.**

- SA ID: 13 digits with a valid check digit. When valid, it fills in and locks date of birth and gender. A two-digit year later than the current year is read as 19xx. The four digits after the date decide gender: 5000 and up is male.
- Date of birth: not in the future and at most 100 years ago. Phone: 10 digits starting with 0. Email: must look like an address.
- If the athlete is eligible for more than one age category, they must pick a preferred one.
- Registration also enrols the athlete, with their club, in the season that is open today. Without an open season the athlete can be saved without an enrolment, and the form reports the athlete as partly added.
- A missing club can't be added here. The form tells the user to email support.

**Duplicate checks, in order.**

1. Same first name, last name (ignoring case) and exact date of birth: treated as the same athlete. No new record. The race tag sheet is emailed again to the address on file, and the existing page opens. The tag instructions give this as the way to replace a lost tag.
2. The SA ID is already on file: registration stops with a message to contact support.
3. Similar athletes are listed: same first name, gender and age; or same last name, gender and age; or same first and last name whatever the age and gender. Age here is the current year minus birth year. The user chooses "This is me", which continues with the existing athlete and carries the typed details over, or adds a new athlete anyway.
4. Behind all of this, the database refuses a second athlete with an identical first name, last name and date of birth. That check is sensitive to case, accents and spaces.

**Crossland:** none for self-registration. The closest are the start list import and Late entry, both done by an Official and keyed on Athlete number.

Source: `app/athlete/new/page.tsx`, `app/athlete/athlete.ts`, `lib/util/`, `supabase/migrations/00000000000000_baseline.sql`; crossland `lib/import/`, `lib/leagues/late-entry.ts`.

### What is stored

|                 | Cross-country                                | Crossland                                 |
| --------------- | -------------------------------------------- | ----------------------------------------- |
| Name            | First and last name, separate                | One full name                             |
| Birth           | Full date of birth, required                 | Estimated birth year, optional (ADR 0007) |
| Gender          | M or F                                       | M or F                                    |
| Private details | SA ID, email, phone, all optional            | None                                      |
| Per season      | Club, preferred age category, licence number | None                                      |

SA ID is unique across athletes. The licence number has a field per athlete and season, but no screen reads or writes it.

The old docs say some athletes added in bulk were given 1 January as a **placeholder date of birth**, worked out from their age. An old, now unused import path treated any 1 January date as a placeholder and replaced it when a valid SA ID gave the real one. Such dates may exist in the live data. This was not checked.

Source: baseline migration, `docs/features/athlete/athlete.md`, `lib/service/athlete.ts`; crossland `supabase/schemas/core.sql`.

### Editing an athlete

**What a user can do.** Change the club for the current season, and fill in an SA ID, email or phone that is still empty.

**Rules.** Name, gender, date of birth, and any private detail already on file can't be changed in the app. The page offers a pre-filled email to support instead. A new SA ID must match the stored date of birth and gender and not belong to another athlete. Changing the club updates the season's one enrolment, or creates it. Saving this page also clears the athlete's preferred age category, because the page doesn't send it. That looks like a bug.

**Crossland:** an Official can correct an athlete's age, and an Admin can upload an age file. There is no athlete edit page.

Source: `app/athlete/[athlete_id]/edit/page.tsx`, `app/athlete/athlete.ts`.

### Athlete search

**What a user can do.** Search by Athlete ID, part of a first or last name, gender, age range and part of a club name. Results show ID, name, gender and club and open the athlete's page.

**Rules.** At most 150 results. Club is the athlete's most recent season's club, which may not be this season's.

**Crossland:** none as a page. Capture and reconcile screens have an athlete picker by number or name.

Source: `app/athlete/search/`; crossland `components/capture/athlete-combobox.tsx`.

### Athlete page

**What a user can do.** See the athlete's name, barcode, gender, age, club and current age category, download their race tag sheet, and see their race history: league and race (linked), position in the age category, age category and distance.

**Rules.** The age shown is the current year minus the birth year, so it can differ from the age used for age categories. History covers every season and shows no times, dates or overall positions.

**Crossland:** none. ADR 0002 notes that results aren't linked across Organizations.

Source: `app/athlete/[athlete_id]/page.tsx`, `components/athlete/`.

### Merging duplicates (unfinished)

Only groundwork exists, from the newest migration: a way to compare names ignoring accents, case and extra spaces, and an empty record of merges that would keep a full copy of the removed athlete, a count of what moved, the match score, who did it and when. There is no screen, no search for duplicates and no merge action. The migration says duplicates have already built up in production, partly because names that differ only by an accent count as different.

**Crossland:** none.

Source: `supabase/migrations/20260827120000_athlete_dedup_foundations.sql`.

## Clubs, regions and provinces

**What a user can do.** An admin adds, renames, re-assigns and deletes clubs. Each club has a unique name, one region and one province.

**Rules.**

- A club stores both region and province, because some regions span provinces.
- An athlete has one club per season. Region and province always come from that club, never from the athlete.
- A club with athletes enrolled can't be deleted.
- Results show the club the athlete had in the **league's** season, so a later club change doesn't rewrite older seasons. A change within a season does change every result shown for that season.

**Not in the app.** Regions and provinces have no screens; they are maintained in the database. The docs mention 9 provinces, 17 regions plus "Unknown Region", and generic clubs for unknown cases. A "print race tags" setting on clubs is stored but nothing uses it.

**Crossland:** none. The word "club" is only a term to avoid.

Source: `app/admin/club/page.tsx`, `lib/service/club.ts`, baseline migration, `docs/features/clubs.md`.

## Seasons

**What it does.** A season has a unique name, a start and end date, and the date of the national (ASA) championships. Leagues belong to a season, and athletes enrol in one with a club. The public league list is grouped by season.

**Rules.** The "current" season is the one containing today's date. Registration, age categories, race tags and interprovincial selection all depend on it, so little of that works outside a season. Nothing stops two seasons from overlapping. An athlete can have only one enrolment, so one club, per season.

**Not in the app.** There is no screen to create or edit a season.

**Crossland:** a season year typed on each League, and a points table that takes effect from a date.

Source: baseline migration, `lib/data/season.ts`; crossland `components/leagues/create-league-form.tsx`, `supabase/schemas/core.sql`.

## Age categories

**What it does.** An age category has a name, gender, lowest and highest age (both included) and one or more distances. Each category-and-distance pair can be switched off.

**How an athlete's category is found.**

1. Take the season open **today**, even when working on a league from another season.
2. Work out two ages in full years: at the season's end date, and on the ASA championship date.
3. Each category says, separately for its lowest and its highest age, which of the two ages to compare. The docs say the championship date is meant for masters categories.
4. A category fits when the gender matches and both limits are met.
5. If several fit, use the athlete's preferred category for the season if it is one of them. Otherwise use the one with the lowest highest-age, so the youngest category wins.

**In a race**, only the categories on that race's program are considered, so an athlete who prefers one category gets another if the race doesn't offer the first. If none fits, the result is marked "Not Classified - Age Category": it keeps its overall place but gets no medal and no interprovincial position.

The category is worked out once, when the result is saved, and stored on it. Later changes to a date of birth or preference don't change old results. The docs say an admin can override a category by hand, but no screen does that. The only way is to delete the result and add it again.

**Not in the app.** No screens to manage categories or their distances. The README names one, but it doesn't exist.

**Crossland:** Age groups come from the Start list file, not from age. A fixed list of labels is recognised, and the points table gives each an age range, distances and base times. An age only affects the age bonus.

Source: `lib/service/athlete-age-category.ts`, `lib/service/league-age-category.ts`, baseline migration; crossland `lib/import/age-group.ts`.

## Programs

**What a user can do.** An admin creates a program: a unique name, a description, and numbered races. Each race has a start time and one or more age categories with distances, plus an optional distance that replaces the default for every category in that race. Programs can be viewed as a timetable.

**Rules.**

- Every race needs a start time and at least one category.
- The same category-and-distance pair can't be in two races of one program. The same category with a different distance can.
- Only the last race can be removed while creating a program.
- Leagues point at the program and don't copy it, so changing a program in the database would change the timetable and distances of every league that used it.

**Unfinished.** A program can't be edited or deleted. The replacement distance field accepts decimals, but only whole kilometres can be stored.

**Crossland:** none. A biathlon League's structure comes from the heat numbers in its Start list.

Source: `app/admin/program/`, `lib/data/program.ts`, baseline migration.

## Leagues and races

**What a user can do.** An admin creates a league with a name, date, location, season, program, type and optional ticket link. Its races are created from the program at that moment. Leagues are listed and can be deleted. Each race has its own admin page with Entries, Results, Bulk add results, Times, Medals and Print.

**Rules.**

- League types are a fixed list in the database. The docs name pre-season, interprovincials and unrelated. The type has one effect: only pre-season leagues count towards interprovincial selection.
- A league with results can't be deleted. Deleting one without results also deletes its entries.
- Two leagues can share a date and venue, so separate competitions on one day are separate leagues.
- Every league is public from the moment it is created. There is no draft or private state.

**Unfinished.** A league can't be edited after it is created, so a wrong date, venue or ticket link needs a database change.

**Crossland:** Leagues with a name, date, season year, Organization, pool length, Visibility and results address. No location, type, ticket link or program.

Source: `app/admin/league/`, baseline migration.

## Entries and championship teams

**What a user can do.** An admin opens one race, picks a team or "Individual", and pastes Athlete IDs to enter them. Entries can be listed and removed.

**Rules.**

- Meant for championship leagues, but it works for any race. Ordinary leagues have no entries: athletes register once for the season and just turn up.
- One entry per athlete per race. Athletes already entered are skipped. If any pasted ID doesn't exist, none of that paste is saved.
- An athlete's team is per race and separate from their club.
- An entry isn't needed to get a result.
- On results, the Club column shows the team if the athlete was entered with one, "Individual - region" if entered without one, and otherwise their club.

**Teams.** A team has a unique name and an optional region, and can be reused between leagues. One team per region was created when the feature was added.

**Unfinished.** No screen adds or edits teams, moves an entry to another team, or sets the entry's own bib number, though the data has room for it. Championship teams have no scoring: team medals only use club, region or province. The migration says scoring was left out on purpose.

**Crossland:** the Start list, which is required and holds heat, age group and swim slot, with import and Late entry. No team on an entry.

Source: `app/admin/league/[league_id]/[race_no]/entries/page.tsx`, `lib/service/league-race-entry.ts`, `supabase/migrations/20260618190236_championship_league_entries.sql`.

## Bibs

**Rules.**

- By default an athlete's bib is their Athlete ID, everywhere.
- A league can have its own bib numbers instead. If a league has any, the athlete list on the results page shows only athletes with one. A bib is unique within a league.
- When a typed number matches no known bib, it is taken as an Athlete ID.
- A championship entry can hold a different bib, unique within its race. Result entry ignores it.

**Unfinished.** Nothing in the app assigns bibs. An old offline spreadsheet script did, through an address the app no longer has. Any league bibs in the live data came from that or were added by hand.

**Crossland:** bibs always carry the Athlete number, and there is no separate number per League.

Source: `lib/data/athlete.ts`, `lib/hooks/useAthleteBibs.ts`, baseline migration.

## Results

### Entering the finishing order

**What a user can do.** An admin types a bib and presses Enter, and the next one can be typed while the first saves. They can also find an athlete by typing part of their details, or create one on the spot with name, date of birth, gender and club.

**Rules.**

- One result per athlete per race. An athlete may have results in several races of the same league.
- With no position given, the athlete goes after the last one.
- With a position given: if it is taken, that athlete and everyone below move down one. If it is free, nobody moves, and a gap can be left.
- Deleting a result moves everyone below up one.
- When personal details are typed, a single match among athletes not yet in the race is used. With no match or several, a new athlete is created, without the similar-athlete check used at registration.
- Position is the overall finishing order in the race, across every category and distance in it. **Position in the age category** is the rank within the race and category. It is worked out when shown, never stored.
- There is no status for did not start, did not finish or disqualified, no closing or approval step, and no history of changes.

**Crossland:** capture by scanning (Position screen) and pressing (Timer screen), then Reconciliation, closing and reopening with a reason, statuses, and an audit log. It works offline and is per heat.

Source: `app/admin/league/[league_id]/[race_no]/result/page.tsx`, `lib/service/result.ts`, baseline migration; crossland ADRs 0001, 0006 and 0008.

### Bulk adding results

**What a user can do.** An admin pastes Athlete IDs in finishing order, separated by lines, commas, semicolons or spaces, checks a preview, and adds them.

**Rules.** They are added one by one after the last result. Repeated and non-numeric values are listed and left out. Athletes already in the race are skipped. One failure doesn't stop the rest, and failed IDs stay in the box to retry. It takes Athlete IDs only, never league bibs.

**Crossland:** none for run results.

Source: `app/admin/league/[league_id]/[race_no]/result/bulk/page.tsx`, `lib/service/result-bulk-import.ts`.

### Times

**What a user can do.** An admin or timekeeper uploads a text or CSV file of positions and times for one race, checks a preview, and applies it.

**Rules.**

- Each time goes to the result **at that position**. Positions without a result are reported and skipped. An existing time is replaced.
- The file can be plain "position, time" lines or a timing-system export with a heading row in the first 10 lines. Position columns recognised: place, position, pos, rank, index, finish. Time columns: time, result, result time, finish time, net time, gun time.
- Separators: tab, semicolon, comma or spaces, chosen once for the file.
- Times can be seconds, minutes:seconds or hours:minutes:seconds, with fractions kept to milliseconds.
- Lines that can't be read and repeated positions are listed and skipped.
- Times never change the order, and nothing checks that they increase. If the order is changed afterwards, times move with the athletes, not the positions.
- A time can't be typed in, corrected or cleared one at a time.

**Crossland:** run times come from the Timer screen. The swim import reads a console file, by upload or from a shared folder.

Source: `app/admin/league/[league_id]/[race_no]/times/page.tsx`, `lib/service/result-time-import.ts`.

## Individual medals

**What a user can do.** An admin sees the first three in each age category of one race, with name, club or team, and time.

**Rules.** The three best finishing positions in the category within that race. Categories follow the program's order, then any others with results. "Not Classified" is left out. Times play no part. Medals are per race and can't be marked as presented.

**Crossland:** the Medals screen covers the whole League, ranks by Points, handles ties, shows who is still missing a time and records Medals presented.

Source: `components/result/medals-summary.tsx`; crossland `components/medals/medals-board.tsx`.

## Team medals (calculated, but not shown anywhere)

The database can work out team medals, but no screen or export uses it.

**Rules, for one race.**

- The caller picks the team type (club, region or province), the team size (how many runners count) and whether to separate age categories.
- An athlete's team comes from the club they had in the league's season. Athletes without a club don't count. Championship teams aren't an option.
- For each team in each age category, take its best runners by **overall** finishing position, up to the team size.
- A team with fewer runners than the team size gets nothing.
- Team points are the sum of those overall positions. The lowest wins. Positions are not renumbered to leave out runners who don't score.
- Teams on equal points share a rank and the next rank is skipped. There is no tie-breaker.
- "Not Classified" runners aren't left out: they would form a group of their own.
- One team per club, region or province, so extra runners don't form a second team.
- With age categories combined, the best runners are picked across all categories, but points are still added up per category. A team then only counts if all its best runners are in one category. That looks like a bug.

The team size used in practice isn't recorded; the docs give 3 as an example.

**Crossland:** none.

Source: baseline migration, `docs/technical/functions.md`. A search of the app code finds no use of it.

## Interprovincial team selection

**What a user can do.** An admin sees, per age category and distance, the ranked athletes for the interprovincial team, with each athlete's average and the positions behind it. The list can be exported as CSV.

**Rules.**

- Uses the season open today and only its **pre-season** leagues, every race in them.
- Each result counts by its position among finishers in the same race, category **and distance**. "Not Classified" is excluded.
- An athlete needs results in at least two races for the same category and distance. Only their best two count.
- They are ranked by the average of those two positions, lowest first.
- The first 18 ranks are listed. Equal averages share a rank, so a tie at the end can list more than 18. There is no tie-breaker.
- The same athlete can appear under two categories or distances.
- Everyone who finished counts. Nothing checks club, region, province, licence or availability.
- The club shown is the athlete's most recent.

**Unfinished.** The team size, season and categories can be varied underneath, but the page always uses 18, the current season and all categories. The "best two" is fixed, with a note that it was meant to be set per season. A selection can't be saved, adjusted, or turned into championship entries.

**Crossland:** none.

Source: `app/admin/interprovincial-team/`, `lib/data/interprovincial-team.ts`, baseline migration.

## Race tags

**What a user can do.** Download one athlete's race tag sheet from their page, or receive it by email at registration. An admin can search a club, choose athletes and download one PDF with a tag for each.

**Rules.**

- A tag is 7.0 × 3.5 cm and shows the name in capitals, gender, current age category (or "Not Classified"), the Athlete ID on both sides, and a barcode. Date of birth was removed on purpose.
- The barcode is a one-dimensional Code 128 holding only the Athlete ID, with no prefix. IDs below 10 get a leading zero.
- One tag is meant to last the season and the regional championships. It doesn't change per league.
- Single sheet: A4 with instructions and six copies of the tag.
- Bulk sheet: A4 landscape, 20 tags a page, one per athlete, no instructions. It lists up to 400 athletes whose most recent club is the chosen one. If one tag fails, the whole PDF fails.

**Crossland:** a PDF of bibs for a League's Start list, with name, heats and lane. Its QR code holds the Athlete number with a `BCL-` prefix, so other codes are rejected. The scanner only accepts that format, so existing cross-country tags would not scan.

Source: `lib/service/race-tag-service/`, `app/admin/bulk/race-tags/page.tsx`; crossland `lib/pdf/bib-document.tsx`, `lib/scan/payload.ts`, `lib/scan/decoder.ts`.

## Bulk athlete upload (unfinished)

The admin menu labels this "Not Complete".

**What a user can do.** An admin uploads a spreadsheet, picks a sheet, and sees each row matched to an athlete. Unmatched rows can be linked to a suggested athlete, created one at a time, or created all at once. The IDs can be copied back in the spreadsheet's row order, with blanks for unresolved rows.

**Columns.** First and last name are required. Gender, date of birth and SA ID are optional. Common other headings are recognised. Short SA IDs get their leading zeros back.

**Matching rules.**

1. An invalid SA ID is dropped with a warning and the row continues without it.
2. If a valid SA ID disagrees with the row's date of birth or gender, the row is a conflict.
3. If a valid SA ID is on file, that athlete is the match, whatever the name says.
4. A valid SA ID that is new fills in a missing date of birth or gender. After this step both are required.
5. Candidates are then listed, best first:
   1. first name, last name, date of birth and gender
   2. first name, last name and **birth year**, whatever the gender
   3. first name, date of birth and gender
   4. last name, date of birth and gender
6. No candidate: offer to create. Several: a person must choose. **Exactly one, at any level: linked automatically and labelled "Exact match"**, even when only the last name, date of birth and gender agree. Same-gender twins fit that rule.

Names are compared ignoring case and outer spaces, but not accents. Linking also adds the SA ID to the athlete if theirs is empty.

**Unfinished.** Athletes created here get no club and aren't enrolled in the season. Club, email, phone and age aren't imported. The upload box accepts CSV and old `.xls` files, but the reader only supports `.xlsx`. A date stored as a plain number comes out one day late. Registration and this page use different matching rules, and a code note says registration should move to these.

There is also an older, unused import path with a third set of rules: one similar athlete is taken as the match, and several similar athletes lead to a new one being created with a warning.

**Crossland:** the start list import matches only on Athlete number and lists rows it can't read. The age file import also matches on Athlete number alone, and only warns when the gender or age group disagrees.

Source: `app/admin/bulk/athletes/page.tsx`, `lib/service/bulk-athlete.ts`, `lib/service/excel.ts`, `supabase/migrations/20260617203207_athlete_identity_resolution.sql`, `lib/service/athlete.ts` (unused path).

## Public pages

- **Home:** the next league after today and the most recent one, including today's.
- **Leagues:** every league of a season, newest season first, with a season picker.
- **League:** name, season, date, program and location, and the timetable of races, start times, distances and categories. Each race opens its results.
- **Race results:** overall position, name, club or team, age category and time, each athlete linked to their page. Visitors can filter by one or more age categories, which adds a count from 1 down the filtered list. Position in the category isn't shown as such. "Not Classified" isn't a filter choice. Before any result exists, the page says results aren't published yet.
- **About:** mission, support, mentorship and sponsorship contacts.
- **Documentation:** the docs folder shown as pages. Not in the menu.

Results can take a few minutes to update, and league details a few hours. Pages don't refresh themselves.

**Crossland:** one results page per League at a readable or secret address, by gender and age group with Points, and a Featured league on the home page. No public list of leagues, timetable or season picker. Visibility can be Public, Protected or Private.

Source: `app/page.tsx`, `app/league/`, `components/league/`, `app/about/page.tsx`; crossland `app/results/[slug]/page.tsx`, `lib/results/`.

## Sign-in and roles

**What it does.** Sign-in is by emailed link or 6-digit code, with no password. Accounts are for admins and timekeepers.

| Role       | Can do                           |
| ---------- | -------------------------------- |
| User       | Nothing extra. The default       |
| Timekeeper | Upload times to existing results |
| Admin      | Everything in the admin area     |

**Rules.** Each user has one role, covering every league and season. Admin includes timekeeper. A "Who am I?" page shows the signed-in email and role.

**Unfinished.** There is no screen to invite users or change roles. A timekeeper has no menu entry for the upload page and needs its address.

**Crossland:** Admin per Organization; Official, Timekeeper, Placer and Caller per League team; Invitations, a Default team, and recorded Authors of captures.

Source: `components/login-form.tsx`, `app/auth/`, `components/layout/navbar.tsx`, `supabase/migrations/20260620120000_add_timekeeper_role.sql`; crossland `CONTEXT.md`, `lib/access/`.

## Printing, exports, emails, tickets and appeals

| Feature                      | Cross-country                                                                                                                                                                                     | Crossland                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Printing                     | A print page per race lists **every** classified athlete by age category, with category position, name, club or team and time                                                                     | None for results. Bibs only                                   |
| Exports                      | Interprovincial selection as CSV. No results or start list export; the docs list these as future work                                                                                             | Results as XLSX and XML                                       |
| Emails                       | One: the race tag sheet                                                                                                                                                                           | Invitations and Sign-in OTPs, through the same email provider |
| Ticket links                 | An optional Webtickets link per league. The registration page links to the next league on or after today; league pages don't show it. Fees are fixed text and entry isn't checked against payment | None                                                          |
| Results appeals              | **Removed in April 2026.** It was a pre-filled email from the race page. The README still lists it                                                                                                | None                                                          |
| Information changes          | A pre-filled email to support from the edit page                                                                                                                                                  | None                                                          |
| Live updates and offline use | None                                                                                                                                                                                              | Offline capture and live updates                              |

Source: `app/admin/league/[league_id]/[race_no]/print/page.tsx`, `components/ui/export-csv-button.tsx`, `lib/service/race-tag-service/athlete-barcode.ts`, `lib/data/league.ts`; crossland `lib/export/`, `lib/invitations/`.

## Unfinished or unused, in one place

| Feature                                                               | Evidence                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------- |
| Team medals                                                           | Calculated in the database; no app code uses it         |
| Bulk athlete upload                                                   | Labelled "Not Complete"; no club or season enrolment    |
| Athlete merging                                                       | Groundwork migration only                               |
| Bib assignment                                                        | No screen; the old script's address is gone             |
| Championship team management and scoring                              | No screens; scoring left out on purpose                 |
| Bib number on an entry                                                | Stored, but can't be set and is ignored at result entry |
| Licence number per season                                             | Stored; no app code uses it                             |
| "Print race tags" on clubs                                            | Stored; no app code uses it                             |
| Editing leagues and programs                                          | Create only; programs can't be deleted either           |
| Seasons, regions, provinces, league types, age categories, user roles | No screens                                              |
| Changing an athlete's age category on a result                        | In the docs, not in the app                             |
| Results appeals                                                       | Removed; still in the README                            |
| Older athlete import with bib numbers                                 | Code present, nothing uses it                           |
| A page previewing interface components                                | A developer page                                        |

## Questions this raises

### Who can do what in an Association and in an Organization (#9)

- Today one set of admins manages clubs, programs, seasons and leagues for everyone. Which of these belong to the Association and which to an Organization?
- Can athletes and parents still register themselves without an account? If so, with which Association or Organization?
- Who may change an athlete's club, contact details, name or date of birth, and who may merge athletes?
- Who picks the interprovincial team, given that it uses leagues that several Organizations might run?
- Does uploading a times file stay a Timekeeper's job, or does it become an Official's?
- Does cross-country need Placer and Caller?
- Should cross-country leagues keep being public at once, or use Visibility and Closed like biathlon?

### How a cross-country athlete is identified (#10)

- Is today's Athlete ID the Athlete number in crossland? Tags already printed carry it.
- Are bib numbers per league still needed, given that nothing assigns them now?
- What is the licence number for, and could it ever replace the Athlete ID?
- Age categories need a full date of birth: both limits depend on an exact age on a date. Does crossland store one for cross-country, or can something less work?
- Is the SA ID still needed, given that it is the strongest duplicate check? What about email and phone, which are only used to send the tag and for support?
- Which one set of duplicate rules replaces today's three? Should a single weaker match still link by itself?
- Does the athlete's name stay as first and last name, or become one full name?
- Is a club a record of the Association? Can an Organization also be a club that athletes run for?
- Do clubs keep both a region and a province, when the Association is itself a region?
- What happens to an athlete who moves to another region, and so to another Association?
- Can an athlete change club during a season without changing earlier results?

### One League model for both sports (#11)

- Is a Program a copy taken when the League is created, or a shared template that keeps affecting past leagues?
- What is one cross-country race called, now that "race" is avoided and `league_race` means a heat? Is it a kind of Heat, given that it has no size limit and mixes age groups and distances?
- Can one athlete run twice in a League? Cross-country allows it. Biathlon counts one Run result.
- Is a Start list required? Ordinary cross-country leagues have none.
- Is the age group worked out from date of birth, set on the entry, or either, depending on the sport? Is it fixed on the result, as it is now?
- Should the age group use the League's season instead of the season open today?
- Is a Season a record shared by both sports, with dates and a championship date, or still a year?
- Which word wins, "age group" or "age category"?
- Can cross-country use the Position and Timer screens, Reconciliation and closing? They would add statuses, and results without times would have to be allowed.
- Do league types stay, and who defines them?

### Not yet specified

- **Team medals:** which team types and sizes are really used, whether positions should be renumbered among scoring runners, how ties are broken, whether a second team per club counts, and whether championship teams score.
- **Interprovincial selection:** whether 18 and best two of the pre-season leagues are still right, who is eligible, how ties are broken, and whether a selection should be saved and become championship entries.
- **Individual medals:** whether the biathlon Medals screen and Medals presented apply.
- **Public results and athlete profiles:** whether athlete search, profile pages, ages and race history stay public.
- **Race tags and bibs:** one-dimensional barcode or QR, a prefix per sport, whether old tags must keep scanning, and season tags or a sheet per League.
- **Moving the data:** placeholder dates of birth, known duplicates, athletes without a club, league bibs, and lists that exist only in the production database.
- **Printing and exports:** which result lists officials need on paper or in a file. Cross-country has no results export.
- **Tickets:** whether the ticket link and entry fees belong on the League, the Organization or nowhere.
- **Appeals:** whether they come back.
- **Emails:** whether the race tag email stays, and what replaces the emails to support.
