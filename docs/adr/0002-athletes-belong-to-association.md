# Athletes belong to an Association, not to the whole system

Athletes are identified by an **Athlete number**, which for biathlon is the national number, so a single system-wide athlete table would look natural. We chose instead to have each Association own its athletes, shared by all its Organizations. Anyone can create an Association. A shared table would let one Association's import overwrite another's names or genders, and would let its Officials read athletes they have nothing to do with. The cost is that someone who is on two Associations' lists is stored twice, and the two records can drift apart.

Owning athletes used to be the Organization's job. When the Association level was added above it ([Who can do what in an Association and in an Organization](https://github.com/StefanObie/crossland/issues/9)), ownership moved up with it, so that Organizations in one Association don't each keep their own copy.

## Consequences

- **Only an Association Admin changes, merges or removes a stored athlete.** Officials add athletes and fill in empty details. Any other change, from a person or an import, is a Suggestion. Until Suggestions are built, a start list import leaves stored athletes as they are and lists where the file differs.
- **An Athlete number is unique in a Sport**, across Associations, and is never reused. Someone on two Associations' lists has the same number on both. That keeps one shared list per Sport possible later. The app must never reveal whose number it is to someone outside their Association, except through public results.
- **Results point at a permanent internal athlete record**, not at the Athlete number, so numbers can change and lists can be linked later without rewriting results. Entries, position scans, Run results and swim results hold it next to the Athlete number. The database looks it up when a row is written and ignores what the writer sends, so a phone that was offline only needs the Athlete number. Call room check-ins and saved Reconciliation rows still hold only the Athlete number, and the database still refuses to change the number of an athlete who has any of these rows.
- After a merge an athlete keeps the other record's number as an older one. It still finds them, and results are saved under the main number.
- An athlete has one public Athlete page per Association. Results are not linked across Associations. That would need an explicit matching step.
