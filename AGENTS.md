<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

Commit messages and PR descriptions carry no AI attribution: no co-author, session or "Generated with" lines.

On the maintainer's computer, work each issue in its own git worktree under `.claude/worktrees/issue-<n>`: other agents work in the main checkout at the same time. A new worktree needs `npm ci` and `npm run env:local`. Once its PR is merged, `npm run tidy` removes it. All worktrees share one local database, so a migration applied in one shows up in the others. In GitHub Actions, work in the checkout you are given.

This repo is public, and many athletes are children. Use invented data only, in code, tests, docs, commits, issues and PRs: never a real athlete's name, number, time or contact details, even with the name masked. Number invented athletes from 90000 up and give them names that are plainly made up, like Ada Fictional. `npm run check:personal-data` catches data files, contact details and ID numbers, but it can't tell a real name from an invented one.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
