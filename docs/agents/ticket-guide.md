# Ticket guide

A ticket gets `ready-for-agent` when an agent in GitHub Actions can build it in one run, with nobody to ask. Where this guide and a skill (`to-tickets`, `triage`, `to-spec`) disagree, this guide wins.

## Write the ticket

1. Decide who builds it: see [Work for a human](#work-for-a-human).
2. Size it: see [Size](#size). Split it if it is over a limit.
3. Write the issue body from the [template](#template).
4. Go through the [checklist](#checklist) against the code on `main` as it is now.
5. When every box holds, add `ready-for-agent`, and say whether you suggest [`agent:opus`](#model). Otherwise leave the label off and tell the maintainer what is missing.

The maintainer then reads the ticket and adds `agent:queued`. That label is their approval, so leave it to them.

## Template

The issue body is the only spec. `triage` rewrites the body instead of posting a brief as a comment, and an answer that changes the spec is edited into the body.

All six headings are required, spelled exactly like this, because the workflow refuses a ticket that lacks one. Write "None" under a heading with nothing to say.

```markdown
Part of #<parent spec, if there is one>

## What to build

What happens now, and what should happen instead, from the user's side. Include edge cases and errors. For a bug, add steps to reproduce it.

## Acceptance criteria

- [ ] One result that a test or a look at the screen can confirm

## How to test it

The seams to test at: the public function, screen or database rule where the behaviour shows. Name an existing test to copy the style from.

## Out of scope

Nearby things to leave alone.

## Read first

The `GLOSSARY.md` terms and ADRs that apply, and the points that apply from the security requirements in #14.

## Allowed extras

New packages, a migration, or changed permissions. The agent may add only what is listed here.
```

- **Seams** are agreed here because `tdd` only tests at agreed seams and the agent can't ask. The maintainer approves them along with the ticket.
- **Name things, not places.** Use the names of functions, types, tables and screens. File paths and line numbers go stale.
- **The ticket stands alone.** Copy in what it needs from the parent spec.
- **Blockers** are native GitHub dependencies: see `issue-tracker.md`.

## Size

A run should stay under 150,000 tokens of context. That can only be measured afterwards, so estimate with these limits:

- one behaviour, which the maintainer can check in one sitting
- about 500 added lines of code and SQL, not counting tests and generated files
- one migration
- about seven acceptance criteria

The first three tickets that agents build stay under about 200 lines.

For scale, these are biathlon PRs: "Call room hints in reconciliation" added 163 lines and "The Default team is copied onto new Leagues" added 530. "Check in by athlete number on the Call room screen" added 801, so it should have been two tickets.

The limits are first guesses. Each run reports its highest context use on its ticket. Change the limits here when those reports show they are wrong.

## Work for a human

These get `ready-for-human`:

- workflow files, secrets, and anything on production or live data
- wide mechanical changes, such as renaming a term across the codebase
- screens whose look isn't settled
- anything that only a real phone can prove, such as camera scanning

A whole spec, including one `to-spec` publishes, gets neither label. Only its tickets do.

Sign-in and database access rules can go to an agent when the ticket says exactly who may see and change what, and asks for tests that everyone else is refused. Keep them out of the first three tickets.

## Model

Sonnet is the default. Suggest `agent:opus`, which the maintainer decides on, for:

- sign-in or database access rules
- offline capture and syncing
- rules that decide a result, such as Reconciliation, Points and Medal places
- a second try after Sonnet failed on a clear ticket

## Checklist

- [ ] The ticket is within every size limit.
- [ ] Nothing in it is work for a human.
- [ ] All six headings are filled in or say "None".
- [ ] What it says happens now is what the code does now. For a bug, the steps reproduce it.
- [ ] Every choice a user would notice is made.
- [ ] Every acceptance criterion can pass or fail.
- [ ] A rule that decides a result has an example table with before and after, including a DNF, DNS or DQ without a time and, in biathlon, an Off-roster run.
- [ ] It contradicts no ADR, and its terms are the ones in `GLOSSARY.md`.
- [ ] Every ticket it depends on is set as a blocker.
- [ ] Every athlete in it is invented.

## When the ticket turns out to be wrong

The agent building a ticket compares it with the code before writing any. It stops and asks when the ticket:

- is clearly over the size limits
- contradicts the code or an ADR
- leaves open a choice that users would notice

To ask, it gives the question with a suggested answer or split, and the ticket gets `needs-info`. It makes small technical choices itself and lists them in the PR.
