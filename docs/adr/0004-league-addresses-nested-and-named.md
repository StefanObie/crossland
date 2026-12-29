# League addresses are nested under their Association and Organization, and use names

Every League belongs to exactly one Organization, and every Organization to one Association. The address shows where a League sits, so the header's switchers read their context straight from the route:

`/fictional-north/org/fictional-high/leagues/league-1-2027-03-06`

We first used numeric ids, because names needed a schema change. We now use names, because people share and read these addresses. A League's part always includes its full date, since League names repeat from season to season. The database makes each name when the Association, Organization or League is created. An Admin can change it, but not a League's date.

## Consequences

- An address names every level, so a page has to check that the League really belongs to the named Organization and Association, and show not-found when it doesn't. RLS remains the access boundary. Someone who isn't signed in gets the same response whether or not the address exists.
- Someone who is signed in gets not-found for an Association they aren't in, as if it didn't exist. A League of their own Association that they have no Role on says "No access" instead, so they know to ask an Admin. RLS hides its address name, so the page compares the date in the address with the hidden Leagues of that Organization: a mistyped address with the date of one also says "No access".
- An Association's address forwards to its Organization while it has only one, whose page then has everything about both, under the Association's name. With several, the Association has a page of its own there: its Organizations, all their Leagues, and what belongs to the Association itself.
- An Organization's page is for its Members and the Association Admins. Someone else in the Association knows its name, so there they get "No access" too.
- Every link, redirect and revalidated path that names a League also needs its Organization and Association.
- Renaming a League doesn't change its address. When an Admin changes the address, the old one forwards to the same page at the new one. The database keeps every old address name, and nothing else in the same place can get it.
- An old address forwards only for someone who may see what it belonged to: anyone in the Association for an Association or Organization, someone with a Role for a League. Everyone else gets what they get for an address that never existed. An Admin who tries a name reads "taken" whether it is in use or an old one.
- Associations sit at the top level, so none can take a name the app uses there, such as `results` or `auth`. A new top-level page needs its name reserved first, in `private.reserved_address_names`.
- An address never holds anything about an athlete. An Athlete page uses a random code.
- The old numeric addresses are not forwarded, because the app isn't live yet.
