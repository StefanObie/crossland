# Crossland: race-day results

A phone-based results system for biathlon league days, with cross-country to follow. One phone at the finish line records times, and another at the results table scans each athlete in finishing order. The app matches the two, and an Official corrects what doesn't line up and saves the result. For biathlon it also reads the swim timing file and exports the results for SA Biathlon.

- [GLOSSARY.md](./GLOSSARY.md) defines the terms.
- [docs/adr/](./docs/adr) holds the decisions and their reasons.
- [Spec: cross-country and biathlon in one app](https://github.com/StefanObie/crossland/issues/51) is the plan.

## Status

A biathlon League works from start to finish: start list and bibs, call room, timer, position scanning, reconciliation, swim import, export, medals and public results. Cross-country isn't built yet.

## Stack

TypeScript, Next.js (App Router) on Vercel, Supabase (Postgres, Auth, RLS, declarative schemas via the Supabase CLI), shadcn/ui, Vitest.

## Local development

1. Install dependencies:

   ```bash
   npm install
   ```

2. Start the local Supabase stack (requires the [Supabase CLI](https://supabase.com/docs/guides/local-development)):

   ```bash
   npx supabase start
   ```

   Then write its settings to `.env.local`:

   ```bash
   npm run env:local
   ```

3. Run the dev server:

   ```bash
   npm run dev
   ```

   The app runs at [localhost:3000](http://localhost:3000). Sign-in is email + one-time code, not a password — codes are sent through Supabase's local email inbox (printed in the `supabase start` output as `Inbucket URL`).

   Invitation emails go to ZeptoMail, which emails a real person. To send them to the local inbox (Mailpit) instead, add this line to `.env.local` and restart the dev server:

   ```bash
   LOCAL_MAIL_URL=http://127.0.0.1:55324
   ```

   Open that address to read the email and follow its Invitation link. `ZEPTOMAIL_TOKEN` isn't needed then, and a production build ignores the setting. `npm run db:start` leaves the inbox out, so start Supabase with `npx supabase start` (after `npx supabase stop` if it's already running).

   To skip the email, `npm run sign-in <role>` opens a phone-sized browser signed in as the seeded `admin`, `timekeeper`, `placer` or `caller`. Control it with `npx playwright-cli -s=<role> <command>`, for example `screenshot`. It needs a browser once: `npx playwright-cli install-browser chromium`.

## Scripts

| Command                           | Does                                                                               |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| `npm run dev`                     | Start the Next.js dev server                                                       |
| `npm run build` / `npm run start` | Production build and start                                                         |
| `npm run db:diff <name>`          | Write a migration that brings the migrations up to `supabase/schemas/`             |
| `npm run db:new <name>`           | Create an empty, timestamped migration for a hand-written data change              |
| `npm run db:migrate`              | Apply pending migrations                                                           |
| `npm run db:types`                | Regenerate `lib/supabase/database.types.ts` from the local DB                      |
| `npm run sign-in <role>`          | Open a phone-sized browser signed in as a seeded user                              |
| `npm run env:local`               | Write `.env.local` from the running local Supabase; never replaces an existing one |
| `npm run db:start`                | Start local Supabase from the main checkout, without Studio, the inbox and others  |
| `npm run tidy`                    | After a merge: update the main checkout and local database, remove done worktrees  |
| `npm run format`                  | Format every file with oxfmt. A commit already formats its staged files            |
| `npm run typecheck:fast`          | Quick type check with TypeScript 7. Runs before each push; CI uses TypeScript 6    |

CI runs each of these checks with the same command:

| Check                         | Finds                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| `npm run lint`                | Problems that oxlint reports                                                                  |
| `npm run format:check`        | Files that oxfmt would change                                                                 |
| `npm run typecheck`           | Type errors                                                                                   |
| `npm run test`                | Failing unit tests (Vitest)                                                                   |
| `npm run db:test`             | Failing database tests (pgTAP). Needs local Supabase running                                  |
| `npm run db:types`            | An out-of-date `database.types.ts`: CI fails if this changes it. Needs local Supabase running |
| `npm run db:check`            | Differences between `supabase/schemas/` and the migrations, grants included. Needs Docker     |
| `npm run db:check-grants`     | A policy without the grant it needs                                                           |
| `npm run build`               | A broken production build. Needs local Supabase running                                       |
| `npm run test:browser`        | Screens that no longer work in a real browser. See below                                      |
| `npm run check:personal-data` | Data files, contact details and ID numbers. Also runs before each push                        |

The last job, "CI passed", succeeds only when every other job did, and is the only check a PR into `main` needs. Add a new job to its `needs`.

The browser tests are the `*.spec.ts` files in `e2e/`, and CI runs a new one by itself, divided over two machines. `npm run test:browser` runs them all, one after another. `npm run test:race-day` and `npm run test:offline-capture` run a single one. They need local Supabase running with its seed data, and `.env.local`. Each command builds the app, starts it on port 3100, uses it with [Playwright](https://playwright.dev) and stops it again, so run one command at a time. They need a browser once: `npx playwright install chromium`.

- **Race day** leaves a Public League named "Race day" and a number in the local database, dated today, with athletes 90101 to 90103.
- **Offline capture** uses League 1's run heat 3, which hasn't started in the seed data. Before and after, it deletes every capture and the start of that heat from the local database.

Schema changes go in `supabase/schemas/` first, which has one file per area. The files load in the order of their names, so a file may only use what an earlier one creates. `npm run db:diff <name>` then writes the migration, which you review and apply with `npm run db:migrate`. `db:diff` and `db:check` need Docker but not your local database: each builds its own temporary one from the files. A new table has no grants until its schema file gives it some, the same as in production. Data changes, such as a `points_table` update, can't be diffed: create them with `npm run db:new <name>` so the version is the real time, never a hand-picked one that another branch may also use.
