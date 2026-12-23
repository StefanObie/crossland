# Biathlon race-day results system

A phone-based results system for SA Biathlon league days. Today, finishing position is written down by hand at the finish line and run times come from a timing-system CSV; someone then combines the two on a PC afterward, which is slow for a large field. This project captures position and time live as athletes finish, matches the two streams automatically, and only needs an official when something doesn't line up. Swim-time matching and the final results export are also part of the system, built on top of the existing swim timing file.

See [biathlon-technical-spec.md](./biathlon-technical-spec.md) for the full design and [biathlon-client-overview.md](./biathlon-client-overview.md) for the plain-language project summary.

## Status

Phase 0 (see the technical spec's phasing table): entry import, roster, bib generation, and operator login are built. The finish-line timer, results-table scanner, and reconciliation screen (Phase 1) are next.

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

   This prints a local `API URL` and `anon key` — copy `.env.example` to `.env.local` and fill those in.

3. Run the dev server:

   ```bash
   npm run dev
   ```

   The app runs at [localhost:3000](http://localhost:3000). Sign-in is email + one-time code, not a password — codes are sent through Supabase's local email inbox (printed in the `supabase start` output as `Inbucket URL`).

## Scripts

| Command                           | Does                                                                   |
| --------------------------------- | ---------------------------------------------------------------------- |
| `npm run dev`                     | Start the Next.js dev server                                           |
| `npm run build` / `npm run start` | Production build and start                                             |
| `npm run lint`                    | ESLint                                                                 |
| `npm run test`                    | Vitest                                                                 |
| `npm run check:personal-data`     | Look for real personal data; also runs before each push and in CI      |
| `npm run db:check`                | Fail if `supabase/schemas/` and the migrations differ, grants included |
| `npm run db:diff <name>`          | Write a migration that brings the migrations up to `supabase/schemas/` |
| `npm run db:new <name>`           | Create an empty, timestamped migration for a hand-written data change  |
| `npm run db:migrate`              | Apply pending migrations                                               |
| `npm run db:types`                | Regenerate `lib/supabase/database.types.ts` from the local DB          |

Schema changes go in `supabase/schemas/core.sql` first. `npm run db:diff <name>` then writes the migration, which you review and apply with `npm run db:migrate`. `db:diff` and `db:check` need Docker but not your local database: each builds its own temporary one from the files. A new table has no grants until `core.sql` gives it some, the same as in production. Data changes, such as a `points_table` update, can't be diffed: create them with `npm run db:new <name>` so the version is the real time, never a hand-picked one that another branch may also use.
