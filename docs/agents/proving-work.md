# Proving your work

You test what you are building. CI runs the full checks once the PR is open, so skip the full test run at the end of the `implement` skill.

## While building

1. Run the tests you are writing, by file:
   - `npx vitest run lib/results/slug.test.ts`
   - `npx supabase test db supabase/tests/database/medals.test.sql`
2. Run `npm run typecheck`.
3. If you changed `supabase/schemas/`, write the migration with `npm run db:diff <name>` and read it. Then run `npm run db:migrate`, `npm run db:types` and `npm run db:check`. Commit `database.types.ts` exactly as `db:types` writes it: CI writes it again and fails on any difference. Read its diff first: worktrees share the local database, so another branch's migration can show up in it, and that part doesn't belong in your commit.
4. If a screen changed, look at it in a browser, as below.

Fix what these find before you finish.

## Looking at a screen

You need local Supabase (`npm run db:start`), `.env.local` (`npm run env:local`) and the app (`npm run dev`).

1. `npm run sign-in <role>` opens a phone-sized browser signed in as the seeded `admin`, `timekeeper`, `placer` or `caller`. The comments in `supabase/seed.sql` say what each heat is for.
2. Control it with the `playwright-cli` skill, adding `-s=<role>` to every command.
3. Take a screenshot before your change and one after, of the same screen in the same state. They end up in a public PR, so only seeded or invented athletes may show.
4. Save them in `.agent/screenshots/`, with names that say what they show, like `reconcile-after.png`. Git ignores that folder. In GitHub Actions the workflow copies them to the `agent-evidence` branch and links them in the PR.

There is no camera, so capture screens show "Camera unavailable". Enter athlete numbers by hand.

## What the PR shows

1. Each acceptance criterion with its proof: a test's name or a screenshot.
2. The choices you made that the ticket left open.
3. Review findings you left open, and why.
4. How risky the merge is, and what could break.
