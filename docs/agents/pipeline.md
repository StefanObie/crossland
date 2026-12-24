# The agent pipeline

How a ticket becomes a PR without anyone at the keyboard. The workflow is `.github/workflows/agent.yml`, its scripts are in `scripts/agent/`, and the reasons are in [How a ready-for-agent ticket becomes a PR](https://github.com/StefanObie/crossland/issues/3).

## Starting a run

**Actions → Agent → Run workflow**, with the number of a ticket or of an agent's PR. Only the maintainer can start one, and only from `main`. Disabling the workflow on GitHub stops all agents.

- **A ticket** is built when the maintainer wrote it, it has `ready-for-agent` and all six headings of the [ticket guide](ticket-guide.md), and at most one open ticket blocks it. That one must have an agent's PR that passed CI: the new PR then stacks on it.
- **An agent's PR** is fixed when CI failed, it conflicts with its base, or the maintainer requested changes. Each fix is a new session on the same PR.

One run goes at a time, and others wait.

## In the background

Add `agent:queued` to a ticket, and a script on the maintainer's own machine starts it when the Claude plan has room. It only starts a run inside a session of the plan that is already open. PR fixes need no label: they go first, then the ticket queued longest.

- Each time the label is added, the ticket gets one run. If the workflow refuses the ticket, take the label off, fix the ticket and add it again.
- `minutes` stops Claude before the plan's session resets, so that a run never opens a session of its own. "Run now" leaves it at 90, the most a run can get.
- The script's token can only start workflows. Its limits and its code are kept out of this repo, where an agent could change them.

## The three jobs

| Job                | What it does                                                        | What it can reach                                  |
| ------------------ | ------------------------------------------------------------------- | -------------------------------------------------- |
| `Check the ticket` | Refuses what may not run, sets `agent:running`, writes the prompt   | Labels                                             |
| `Run the agent`    | Starts the app's database, then Claude                              | The Claude token, and a GitHub token that can read |
| `Publish its work` | Pushes the branch, opens or updates the PR, comments on how it went | The app's key                                      |

They are separate machines, so the agent never shares one with the app's key. The last job reads what the agent left, but never runs it.

Claude doesn't pass its token on to the commands it runs, but a program that goes looking can still read it from Claude's own process. As a safety net, the agent's job hands nothing on if its work holds one. Besides, the agent has no web tools and only reads tickets the maintainer wrote.

## What the agent leaves

Everything is in `.agent/`, which git ignores:

| File           | Meaning                                          |
| -------------- | ------------------------------------------------ |
| `pr.md`        | It finished. The title and text of the PR        |
| `question.md`  | It needs an answer: the ticket gets `needs-info` |
| `failed.md`    | It gave up: the ticket gets `agent:failed`       |
| `replies.json` | Its answers to the comments of a review          |
| `screenshots/` | Copied to the `agent-evidence` branch            |

With none of the first three, the run was cut short. If that was the plan's limit, or a time limit below 90 minutes, the ticket gets `agent:queued`, and the next run continues from its branch. Three limit stops in a row count as a failure, and so do two failed CI fixes.

## Learning from a run

The comment on the ticket gives its length, highest context and share of the plan's limits. `npm run agent:transcript <run id>` unlocks the transcript for the `retro` skill, for 30 days after the run. The key is only on the maintainer's machines, in `~/.config/crossland/agent-transcripts.key`.

## Settings on GitHub

- **Environment `agent`**, for `main` only: the secrets `CLAUDE_CODE_OAUTH_TOKEN` (lasts a year) and `AGENT_APP_PRIVATE_KEY`.
- **Variables:** `AGENT_APP_CLIENT_ID`, `AGENT_BOT_NAME`, `AGENT_BOT_ID` and `AGENT_TRANSCRIPT_RECIPIENT`.
- **Ruleset `main`:** only PRs where "CI passed" succeeded. That is the one required check, and it needs every other job of the CI workflow, so a new job never changes the ruleset. The maintainer can merge without it, but not push past it.
- **Ruleset `branches`:** apart from `main`, the app can write only to `agent/` and `agent-evidence`.
- **Never set `ANTHROPIC_API_KEY`.** Claude would use it before the subscription, and bill it.
