# League addresses are nested under their Association and Organization, and use names

Every League belongs to exactly one Organization, and every Organization to one Association. The address shows where a League sits, so the header's switchers read their context straight from the route:

`/fictional-north/org/fictional-high/leagues/league-1-2027-03-06`

We first used numeric ids, because names needed a schema change. We now use names, because people share and read these addresses. A League's part always includes its full date, since League names repeat from season to season. The database makes each name when the Association, Organization or League is created. An Admin will be able to change it, but until that is built the database refuses it.

## Consequences

- An address names every level, so a page has to check that the League really belongs to the named Organization and Association, and show not-found when it doesn't. RLS remains the access boundary. Someone who isn't signed in gets the same response whether or not the address exists.
- Someone who is signed in gets not-found for an Association they aren't in, as if it didn't exist. Inside their own Association, a League that RLS hides from them shows "No access" instead, so they know to ask an Admin for a Role. That page can't tell a hidden League from a mistyped address. It does show not-found to an Admin of that Organization, who would see the League, and to someone who sees a League of that name under another Organization.
- An Association's address forwards to its only Organization. A page for an Association with several isn't built yet.
- Every link, redirect and revalidated path that names a League also needs its Organization and Association.
- Renaming a League doesn't change its address. When an Admin changes the address, the old one forwards to the new one.
- Associations sit at the top level, so none can take a name the app uses there, such as `results` or `auth`. A new top-level page needs its name reserved first, in `private.reserved_address_names`.
- An address never holds anything about an athlete. An Athlete page uses a random code.
- The old numeric addresses are not forwarded, because the app isn't live yet.
