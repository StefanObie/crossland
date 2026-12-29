# Crossland: race-day results for biathlon and cross-country

Captures finishing order and times live at a League, reconciles them per Race, and publishes the results. In biathlon it also merges them with swim times for export.

Some of these terms are decided but not built yet: see [Spec: cross-country and biathlon in one app](https://github.com/StefanObie/crossland/issues/51).

## Language

### Associations, Organizations and people

**Sport**:
Biathlon or cross-country. An Association runs exactly one, chosen when it is created and never changed. Rules that hold for a whole Sport belong to the Sport and not to an Association: its Age categories, its points table and its usual season dates.

**Association**:
A body that keeps its own list of athletes in one Sport, whether provincial or national. It has one or more Organizations, and they all use its athletes.
_Avoid_: Federation, union, tenant, account

**Organization**:
A school, club or committee inside an Association that hosts Leagues. Every League belongs to exactly one Organization, and every Organization to exactly one Association.
_Avoid_: Club (what an athlete runs for), team, tenant, account

**Member**:
A user who belongs to an Organization. A user can be a Member of several Organizations. Every Member sees the name, date, venue and host of each League in the Association, and nothing more without a Role.
_Avoid_: User (when you mean someone inside an Organization), staff

**Invitation**:
An Organization Admin's offer by email for someone to become a Member of an Organization, optionally also naming a Role on the Default team or on one League's team. An Association Admin adds an Organization by inviting its first Organization Admin, or with their own email becomes that at once without an Invitation. Until someone is its Admin, they can send that Invitation again, also to another email, and it replaces the one before. They can also invite someone to be an Association Admin, which makes them a Member of nothing. A user who signs up without an Invitation creates their own Association, with one Organization of the same name, and becomes Admin of both. An Invitation names at most one Role, lasts 7 days, and an Admin can cancel it. An email has at most one open Invitation per Organization, and one to be Association Admin per Association: sending again replaces it, and an email that already is what it would be invited to be can't be invited.
_Avoid_: Invite code (the old shared signup code, which Organizations replace)

**Invitation link**:
The link in an Invitation email. Following it confirms the invitee's email, signs them in and accepts the Invitation in one step, with no Sign-in OTP. That one step is only for an account that has never signed in: an invitee who has signed in before signs in with a Sign-in OTP first, and then the link accepts the Invitation. It works once, and only for someone who isn't already signed in as a different user.
_Avoid_: Magic link, invite code

**Sign-in OTP**:
The one-time 6-digit code emailed to a user so they can sign in. Signing up and signing in send the same email.
_Avoid_: Login code, invite code, magic link

**Role**:
What a user may do. Roles form a hierarchy: Association Admin covers Organization Admin, Organization Admin covers Official, and Official covers Timekeeper, Placer and Caller. A Member can hold more than one Role.

**Association Admin**:
A user who looks after an Association: corrects, merges and removes its athletes, reads their private details, and adds Organizations. The Role covers everything in every Organization of the Association, without being a Member there. An Association always has at least one.
_Avoid_: Super admin, owner

**Organization Admin**:
A Member who runs an Organization: creates its Leagues, invites Members and manages its teams. The Role is held on the Organization and covers every one of its Leagues. "Admin" alone means either kind of Admin.

**Official**:
A Member who reconciles, closes and reopens Races, imports start lists, adds athletes and exports results for a League. An Official can also use both capture screens. They can fill in an athlete's empty details, but a change to a stored one is a Suggestion.

**Timekeeper**:
A Member who uses a League's Timer screen, or uploads a file of times. A Timekeeper can never change the finishing order or the athletes.

**Placer**:
A Member who uses a League's Position screen, scanning each finisher's Race tag in finishing order.
_Avoid_: Marshal, scanner, recorder

**Caller**:
A Member who uses a League's Call room screen, checking in the athletes of each run heat and swim heat before it starts. Biathlon only.
_Avoid_: Marshal, steward, call room judge

**League team**:
The Members assigned to a League and the Roles each one holds there. A Member has no access to a League unless they are on its team.
_Avoid_: Crew, staff, volunteers

**Default team**:
An Organization's standard League team, copied onto a League when it is created. Later changes to the Default team do not reach existing Leagues.

**Visibility**:
Who can see a League and its published results without signing in: Public (anyone), Protected (anyone holding the Results link) or Private (no one). Only a Public League is on its Association's public list of Leagues and counts towards an Athlete page. It never grants access to operational data. While the maintainer has hidden an Association's results, no one can see the published results of any of its Leagues, whatever their Visibility.
_Avoid_: Privacy, sharing

**Results slug**:
The part of a League's results address that identifies it. Public Leagues have a readable slug an Admin can change, which starts as the Organization and League names and the League's full date, hyphenated. Protected Leagues have a random slug, which is the Results link. Private Leagues have none. No two Leagues ever share a slug, and a League can't share one with an Association's public page.
_Avoid_: Permalink, handle

**Address name**:
What an Association, Organization or League is called in an address. It is made from the name, for a League with its full date, when the Association, Organization or League is created, and renaming it later doesn't change it. An Admin can change it, except for a League's date, and the old address then forwards to the new one. Unique for an Association in the whole app, for an Organization within its Association and for a League within its Organization. Not the Results slug, which only identifies a League's results.
_Avoid_: Slug, handle, URL name

**Results link**:
The unguessable link that shows a Protected League's results. An Admin can regenerate it, and the old link then stops working.
_Avoid_: Share link, secret URL

**Featured league**:
The Public League with the latest date on or before today, across the Associations the maintainer has picked and whose results aren't hidden, shown on the home page with a link to its results. So the League hosted today is featured when there is one, labelled "Today"; otherwise the most recent one is, labelled "Latest results". When no League qualifies, nothing is featured.
_Avoid_: Current league, latest league

### Athletes

**Athlete number**:
The number that identifies an athlete. It is unique in the whole Sport and is never reused. For biathlon it is the national number. For cross-country the app gives out the next free one. An athlete has one main number and may keep older ones from a merge, which still find them.
_Avoid_: Athlete ID, bib number, licence number

**Full name**:
An athlete's first name, a space and their last name. The first and last names are stored, and the Full name is always worked out from them. A name that arrives in one piece, as in a start list file, is split like this: the last name starts at the first of these words, in any mix of capitals, that comes after the first word: van, von, de, du, da, dos, le, la, janse, jansen. Without one, the last word is the last name. A name of one word is a first name without a last name, and the Full name is then that word.

**Estimated birth year**:
A birth year worked out from an age, used only while the athlete's date of birth isn't known.

**Club**:
Who an athlete runs for during one Season. It has one Region, and each Association keeps one list of Clubs. A Club is not an Organization, and most never host a League.
_Avoid_: Team, school (when you mean who the athlete runs for)

**Region**:
The area a Club belongs to, such as Gauteng North. A Region is in exactly one Province.
_Avoid_: Province (Athletics South Africa calls its Regions provinces)

**Province**:
One of South Africa's nine provinces.

**Individual (no club)**:
An athlete's explicit choice to run without a Club for a Season. They still have a Region, so they count for Region and Province teams.
_Avoid_: Unattached, unknown club

**Suggestion**:
A proposed change to a stored athlete, made by someone who may not make it directly. An Association Admin accepts or rejects it.
_Avoid_: Correction (when it hasn't been accepted), request

**Possible duplicate**:
Two athletes whose details are alike but don't prove that they are the same person. A person always decides, and the app never links them by itself.

**Athlete page**:
The public page of one athlete, with their race history from published results. An athlete without a public result has none.
_Avoid_: Profile

**Hidden name**:
An athlete whose name is replaced by "Name hidden" on all public results of the Association, past and future. Their Athlete page disappears. Officials still see the name.
_Avoid_: Anonymous, private athlete

**Removed athlete**:
What is left of an athlete who was removed after having results: the finishing position, without any personal details.

**Race tag**:
The printed tag an athlete hands in at the finish, with their name, Athlete number and a barcode of the Sport's prefix and that number.
_Avoid_: Bib, bib tag, ticket

**Bib number**:
The number handed out for one League, usually the big one on the chest. It is not built yet, and it never replaces the Athlete number.

### Race structure

**Season**:
A named period with a start and end date that an Association's Leagues fall in. A League's Season follows from its date. Seasons of an Association never overlap or leave gaps.
_Avoid_: Year

**League**:
One race day at one venue, hosted by one Organization and made up of one or more Races. In biathlon it is one session, split into run heats and swim heats. Two competitions on one day are two Leagues.
_Avoid_: Meet, event, race

**Race**:
One start with one finishing order, which is captured, reconciled and closed as a unit. A biathlon run heat is a Race that the screens call a Heat. An athlete appears at most once in a Race. In cross-country they can run several Races of a League, and each counts separately.
_Avoid_: Event, wave

**Program**:
One League's timetable of Races, each with a start time, its Age categories and one distance for each. A new League can start from a copy of an earlier League's Program, and later changes never reach another League.
_Avoid_: Template, schedule

**Heat**:
In biathlon, a group of at most 20 athletes who run together, identified by its run heat number within a League. A run heat is a Race. A swim heat is not: it has no Reconciliation and is never Closed. Without a qualifier, "heat" always means a run heat.
_Avoid_: Wave

**Start list**:
The athletes entered in a League. In biathlon it is required, and gives each athlete a run heat, an Age category and, when known, a swim slot. In cross-country it is optional, and gives each athlete a Race and whether they run for a team or as an Individual entry. It is first filled from an imported file and can grow by Late entries.
_Avoid_: Entry list, roster (when you mean the whole League)

**Individual entry**:
A championship entry that never scores for a team, whatever the athlete's Club.
_Avoid_: Individual (no club), which is about the athlete's Club for the Season

**Age category**:
The band of ages and the gender an athlete competes in, such as Masters 80+ Men. It decides which group they are ranked and given Medal places in. In biathlon it is set by their Start list entry, not worked out from their age, and it also decides which row of the points table scores them. In cross-country it is worked out from the date of birth and the League's Season, and is fixed on the result when the Race is saved.
_Avoid_: Age group, category (on its own), division, class

**Preferred age category**:
The Age category an athlete who qualifies for more than one chose for the Season.

**Late entry**:
An athlete added to a League's Start list after it was imported, whether they are new to the Association or have raced for it before. Their Age category is one for their stored gender. Their swim slot may stay unknown. One who is already on the Start list is never moved to another heat by adding them again. An Official may give their age or date of birth, which fills in an empty one and never overwrites one.
_Avoid_: Walk-up, new athlete

**Heat roster**:
The athletes entered to run in a given heat: one heat's share of the Start list.
_Avoid_: Start list (that's the whole League, not one heat)

**Off-roster run**:
In biathlon, a Run result in a heat whose Heat roster the athlete isn't on. It counts like any other Run result. The athlete's Start list entry keeps the heat they were entered in: the Start list is the plan, and Run results are what happened. When an athlete has Run results in more than one Closed heat, an ok Run result beats one that isn't ok (DNS, DNF, DQ). Between equals, the one in their roster heat counts, otherwise the one in the lowest-numbered heat. The public results, the Medals screen and the export all use that same Run result.
_Avoid_: Stray run, wrong heat

**Closed**:
The state a Race enters when an Official saves its Reconciliation. A Closed Race accepts no new captures, and its results are official and published. Its Reconciliation can't be changed until an Official reopens the Race, giving a reason. The one exception is cross-country, where missing times can be added while the Race stays Closed. A swim time has no Closed state and is published as soon as it is recorded and ok.
_Avoid_: Published, finalised, reconciled, locked

**Reconciliation**:
A Race's table of finishers in order, as an Official last saved it. Each row has an athlete (or none), a time (or none) and a status, and the Captures it came from (none for a row the Official added). Once saved, it is the record of the Race's result. The Captures stay as the evidence of what was originally scanned and pressed.
_Avoid_: Reconcile table, working rows (when you mean what was saved)

**Run result**:
One athlete's saved position, time and status for a Race, taken from its Reconciliation. A Race's Run results are exactly the athletes in its saved Reconciliation, and they are what is published once the Race is Closed. In cross-country the position decides the result, and the time is optional.
_Avoid_: Run time (when you mean the saved, official result), score

**Finisher**:
An athlete who crossed the finish line in a Race, whether or not they have been identified yet.

**Call room**:
The holding area where a heat's athletes gather before they run or swim. It is used for run heats and swim heats.
_Avoid_: Marshalling area, holding pen

**Check in**:
To record that an athlete has reported to the Call room for a heat. An athlete is Checked in or Not checked in, and a Caller can undo a check-in. An athlete is checked in to at most one run heat and at most one swim heat per League, so checking them in at another heat of the same kind moves the check-in. A check-in never sets or refuses a result: an athlete who was Not checked in is captured and scored as usual. A run check-in is advice for Reconciliation and is shown on the Capture screens; a swim check-in is information only, and nothing reads it. Checking in at another heat never changes the heat roster or the swim slot.
_Avoid_: Present, absent, called, missing (as a state)

**Race day screens**:
The screens used while a League is running: Position, Call room, Timer, Reconcile and Medals. They are the League's home.
_Avoid_: Capture screens (which exclude Call room and Reconcile)

**League settings**:
The screens that configure a League before, during and after the race, kept apart from the Race day screens: Start list, League team and Visibility before the race, and Swim import and Export after it.
_Avoid_: Setup (sounds like pre-race only), admin

### Swim

**Pool length**:
The length of the pool a League's swim session is held in: 25 m or 50 m. Every League has one, chosen when the League is created, and an Official can change it later.
_Avoid_: Course, pool size

**Short course adjustment**:
SA Biathlon's correction to swim Points when the swim was held in a 25 m pool. It adds a fixed time for each turn the swim takes beyond what it would take in a 50 m pool. The time is set in the scoring rules for the season (0.8 s for 2027), and the swim rate converts it to points. The swim time shown is always the recorded time. Only the Points are adjusted.
_Avoid_: Pool correction, turn penalty

**Swim results file**:
The Time Drops export for a League's swim session. It grows as the session runs, a swim heat can appear in it more than once, and the later block for a heat wins.
_Avoid_: Session file, console export, times file

**Swim folder**:
The Google Drive folder an Association shares with the app, holding one League folder per League.
_Avoid_: Drive, share

**League folder**:
One League's folder inside the Swim folder, holding its Swim results file. It is named after the League's name and date, and an Official can pick a different one when the name doesn't match.

### Capture

**Capture**:
One immutable record from a capture screen or a file of times: a time or a position scan. Captures are voided, never edited or deleted.
_Avoid_: Entry, record

**Timer screen**:
The finish-line screen where the Timekeeper starts the Race clock and presses once per finisher.
_Avoid_: Time capture page, stopwatch

**Position screen**:
The results-table screen where the Placer scans each finisher's Race tag in finishing order, ten places at a time like a page of the Tag book.
_Avoid_: Scanner, scan page, table capture

**Call room screen**:
The screen where the Caller checks in a run heat's or a swim heat's athletes by scanning their Race tags or entering Athlete numbers. Check-ins are not Captures, and it is not a Capture screen. A swim heat's check-ins are never locked, since swim heats are not Closed.
_Avoid_: Check-in page, roll call

**Capture screens**:
The Timer screen and the Position screen together. They do not include reconciliation or the Call room screen.

**Tag book**:
The book in which the Race tags are pasted in finishing order, ten to a page, and scanned after the Race. A finisher without a tag gets an open place with their name written in. Its order and number of finishers are trusted over the times.
_Avoid_: Results book, sheet

**Time source**:
Where a list of finish times comes from: the camera system or a Timekeeper. A big cross-country Race has two, which are compared with each other and never mixed into one list.
_Avoid_: Time stream, backup times

**Lone finish**:
A finish that only one of two Time sources saw. The Official decides whether it is real.
_Avoid_: Unmatched time, ghost

### Scoring and medals

**Points**:
In biathlon, an athlete's score from a run and a swim: 1000 at the Age category's base time, plus or minus a rate for every second faster or slower, per gender and Age category. The run and swim components are shown separately and the total adds whichever exist. Swim Points include the Short course adjustment. An athlete with both times also gets an age bonus, shown as its own value and added once to the total: points for each year they are above the bottom of the age band on their League entry at the end of the season year, using their date of birth or, without one, an Estimated birth year, which an Association Admin sets from the age file, an Official can give on a Late entry with no birth year, and an Official can correct by entering the athlete's age until Suggestions are built. Run and swim Points never include it. Points use the hundredths of a time as recorded, even though a run time pressed by hand is only accurate to about 0.2 seconds, so athletes tie only on equal Points. Points are not official SA Biathlon points.
_Avoid_: Score (when you mean one component), team total (when you mean a Team result)

**Provisional rank**:
The rank of an athlete who has only a run time or only a swim time, among the others in their group who also have one time, by the Points they have so far. It is shown below the ranked athletes with an asterisk (`*1`, `*2`, …) so it isn't read as a position, and it is never a Medal place.
_Avoid_: Partial rank, interim rank

**Medal place**:
Gold, Silver or Bronze. In biathlon they are given in each Age category to the athletes with both a run and a swim time, by Points. Ties don't skip places, so ranks 1, 2, 2, 4 are Gold, Silver, Silver, Bronze and all three medals are always given. The results page keeps its 1, 2, 2, 4 ranks. In cross-country they go to the first three finishers of each Age category in a Closed Race. Unclassified athletes and athletes with a Provisional rank never get one.
_Avoid_: Podium position, rank (when you mean the medal)

**Team result**:
In cross-country, the place of a Club, Region or Province in one Age category of a Race: the sum of its best runners' positions within that Age category, where the lowest wins. A tie goes to the team whose last scoring runner finished higher.
_Avoid_: Team (on its own, which means staff here), team points

**Team size**:
How many runners count for a Team result: 4 or 6, the same for the whole League.

**Interprovincial ranking**:
An Association's list of athletes by the average of their best two positions, in the same Age category and distance, at Leagues that count towards it. It informs the selectors and never selects anyone. Only Association Admins see it.
_Avoid_: Selection, interprovincial team

**Medals presented**:
An Official's mark that a group's medals have been handed out, saved with each Medal place at that moment. Team results have a mark of their own. When the podium later differs (a Race was reopened, a swim time corrected or added, an age bonus changed the order, an athlete's Club was corrected), the Medals screen says the podium has changed until an Official marks it again or clears the mark. It is never shown on the public results.
_Avoid_: Awarded, ceremony done

**Medals screen**:
The Race day screen where an Official sees each group's current podium, in biathlon how many of its athletes are still missing a time and which have no age in an Age category with a bonus, in cross-country the Team results, and whether its Medals are presented. An athlete with neither time stops counting as missing one once the run heat on their Start list entry is Closed. A missing age only warns: the athlete is still ranked and can still get a Medal place. It doesn't update live; the Official refreshes it.
_Avoid_: Podium page, awards

**Unclassified**:
An athlete on a League's results without a usable Age category. In biathlon their Age category and gender have no row in the points table, so they show their times but no Points and no rank. In cross-country no Age category of the Race fits them, so they keep their overall position but get no Medal place and don't count for a Team result.
_Avoid_: Not classified

**Missed finish**:
A placeholder time capture recorded when the timekeeper knows they failed to press for a finisher. It marks a finisher with no usable time.
_Avoid_: Missed one, placeholder press

**Skip**:
A position capture with no athlete, recorded when a finisher's Race tag can't be scanned in order. It marks a finisher whose identity is not yet known.
_Avoid_: Gap (a gap is a row an official adds to a Reconciliation)

**Fill**:
Giving a Skip its athlete afterwards on the Position screen, once the Placer can identify them. The Skip is voided and the athlete is captured at the same position, so the positions after it stay as they are. Undoing a Fill turns the position back into a Skip.
_Avoid_: Backfill, edit skip, replace

**Finished count**:
The number of finishers accounted for on a capture screen, shown against the Heat roster size when there is a Start list (e.g. 12 / 20). It includes Missed finishes and Skips, and it may exceed the roster size.

**Author**:
The Member whose session made a Capture or Operator note. A Capture is accepted if its Author held the Role when they made it, even if it syncs after they've left the League team; the reconcile screen flags it.
_Avoid_: Operator (when you mean who made one particular Capture), owner

**Operator note**:
A free-text note an operator adds during capture. It is tied to the latest capture on its screen when it was written (or to the start of the Race, before the first finisher), and it is kept to help Reconciliation correct errors.
_Avoid_: Comment, annotation
