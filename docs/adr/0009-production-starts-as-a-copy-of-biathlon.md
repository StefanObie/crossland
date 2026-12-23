# Production starts as a copy of biathlon's database

Crossland replaces two apps, each with its own database. We could have started with an empty one and imported both sports. We chose to restore a copy of biathlon's database, bring it up to date with normal migrations, and import only cross-country with a script. The biathlon schema is almost the same as crossland's, so its accounts, Captures and audit history stay as they are. Importing them would have put them at risk for no gain.

The import is one complete run. If anything fails, the copy is thrown away and the move starts again, because topping up a finished import is much harder to prove correct. Nothing is merged or worked out again on the way: a person decides afterwards. The rules are in [How the live athletes and results move into crossland](https://github.com/StefanObie/crossland/issues/48).

## Consequences

- **Every migration must work on a database that holds real data**, not only on an empty one. A rename must keep the rows, so it is written by hand.
- A schema change that needs a person's judgement about real data, such as splitting a name, does the certain part itself and leaves the rest to be listed for the maintainer.
- Only the maintainer runs the move, outside this repo. Agents test the scripts on invented data.
