# Merging a PR publishes it, from the maintainer's home server

Merging a PR publishes it. The maintainer's home server makes a backup, applies any database change, publishes the app and runs a quick check. If the check fails, it puts the previous version of the app back.

GitHub Actions would be the usual place for this. We keep the database step out of it because this repo's logs are public, and a failed change can print an athlete's details in its error message. It also keeps the production keys out of this repo's settings. We rejected a separate release step after merging to a test site: problems would only show up after the merge, mixed with other changes. The reasons are in [How crossland.co.za switches to the new app](https://github.com/StefanObie/crossland/issues/49).

## Consequences

- **A rollback restores the app but not the database, so every database change must also work with the previous version of the app.** Removing or renaming something takes two PRs: one that stops using it, and a later one that removes it. This starts with the first real publish. Until then there is no previous version, so a rename can be one PR.
- Publishing waits when the home server is down.
- Nothing is published on the day before or the day of a League, unless the maintainer overrides it.
