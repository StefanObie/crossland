# Coding standards

Judgement calls that no tool checks. oxlint, TypeScript, oxfmt and the `npm run` checks cover the rest.

## Everywhere

- **Names and screen text use the glossary's terms** from `GLOSSARY.md`, not the ones it lists under _Avoid_.
- **An ADR is updated in the same PR** as a change that contradicts or narrows it.
- **A rule written in both SQL and TypeScript names its one source of truth**, a glossary term or an ADR. Each copy points to the other, and both are tested with the same cases. Otherwise the export and the public results can disagree.

## Screens

- **Navigation is a real link**, so it opens in a new tab. A button that only changes the address can't.
- **A server action returns an expected error as a value**, with a message for the user. Next.js hides the text of a thrown error in production.

## Sign-in

- **Redirect targets from user input go through `safeNextPath`.**
- **Anything that signs a user in is checked against ADR 0003.**

## Database

- **A function the browser can call takes the caller's identity from `auth.uid()`.** When the server has to pass in a secret or the caller's id, only `service_role` may execute that function. A browser may name the user being changed, as `member_user_id` does in `remove_member`, if the function first checks that the caller may change them.
- **Every new function in `public` revokes execute from `public`, then grants it to the roles that need it.** Postgres lets everyone execute a new function by default, and `db:check` can't tell that this wasn't meant.
- **Trigger functions and helpers go in the `private` schema**, which the API doesn't expose.
- **A new table or function gets pgTAP tests of who is refused**, not only of who gets in: signed out, another Association, another Organization, and a Role that is too low.
- **A migration already on `main` stays as it is.** Fix it with a new one.
- **From the first real publish on, a database change also works with the previous version of the app**, because a rollback doesn't undo it (ADR 0010).
- **A migration keeps the rows it finds.** Production starts as a copy of a real database (ADR 0009), and a generated migration for a rename drops the old column or table.
