# What the $20 Claude plan allows in GitHub Actions

Answers [issue 2](https://github.com/StefanObie/crossland/issues/2). Every source was read on 2026-12-23. Plans and limits change, so check the links again before relying on a number.

## Summary

- **Allowed and documented.** A Pro ($20) subscription can sign in Claude Code in Actions with a one-year token from `claude setup-token`. Runs use the plan, not API billing.
- **Shared limits.** Agent runs, interactive Claude Code and claude.ai draw on one five-hour limit and one weekly limit. Anthropic publishes no figures. Users measure headless runs draining the five-hour limit about 1.8 times as fast; Anthropic has not replied.
- **Models.** Pro includes Opus, Sonnet and Haiku. Fable costs extra. A CI token defaults to Sonnet 5.6; `--model` changes it per run.
- **Limit detection.** The run fails with HTTP status 429 in its result, plus a text message giving the reset time. A workflow can tell this apart from other failures.
- **The official action fits better than the plain CLI**, given a `prompt`. It checks who started the run, hides output from public logs and gets a GitHub App token.
- **CI on agent PRs.** A PR opened with `GITHUB_TOKEN` gets CI runs that wait for a click. An App token or personal token avoids the wait.
- **Main risk:** other people's text steering an agent that holds tokens. Use a sender check, trusted text only, few permissions and no production secrets.

## 1. Signing in with the subscription

**It is supported.** The GitHub Actions guide lists `CLAUDE_CODE_OAUTH_TOKEN` as "available on Pro, Max, Ultra, Team, and Enterprise plans", passed as the `claude_code_oauth_token` input. With it, "runs use your Claude subscription instead of API billing" ([GitHub Actions guide](https://code.claude.com/docs/en/github-actions)).

**Making the token.** Run `claude setup-token` locally and approve in the browser. The token prints once and is not saved anywhere, so copy it into a GitHub secret. It lasts one year ([authentication](https://code.claude.com/docs/en/authentication#generate-a-long-lived-token)). `/install-github-app` can also create it and save the secret ([guide](https://code.claude.com/docs/en/github-actions#quick-setup)).

**When it ends.** An expired or revoked token fails with a 401 and the error code `authentication_failed` ([errors](https://code.claude.com/docs/en/errors#oauth-token-revoked-or-expired)). Deleting the GitHub secret does not cancel the token itself ([guide](https://code.claude.com/docs/en/github-actions#uninstall)).

**Staying off paid usage.** Three things could cause charges or break sign-in:

- `ANTHROPIC_API_KEY` ranks above the subscription token and is always used in `-p` mode. Do not set it ([precedence](https://code.claude.com/docs/en/authentication#authentication-precedence)).
- With usage credits turned on, work past a limit continues at API rates. They can be turned off in Settings > Usage ([usage credits](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans)).
- `--bare` ignores the subscription token and needs an API key ([headless](https://code.claude.com/docs/en/headless#start-faster-with-bare-mode)).

**Do the terms allow it?**

- The Consumer Terms forbid access "through automated or non-human means" except with an API key "or where we otherwise explicitly permit it" ([Consumer Terms](https://www.anthropic.com/legal/consumer-terms)).
- Anthropic's own docs describe this token "for CI pipelines and scripts" ([authentication](https://code.claude.com/docs/en/authentication#authentication-precedence)). Reading that as the explicit permission is our inference; no page says it in those words.
- Plan limits "assume ordinary, individual usage of Claude Code and the Agent SDK". Subscription sign-in may not be offered to other people through a product ([legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)). One maintainer running agents on their own repo fits that. Letting others start runs on the maintainer's plan is a worse fit, since the terms also forbid making the account available to anyone else.

**This could change.** Anthropic announced separate billing for the Agent SDK and `claude -p`, then paused it on 2026-06-15. The page, dated 2026-10-30, says both "still draw from your subscription limits" ([help article](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan)). The monthly API credits added in October are for Max, Ultra and Team, not Pro ([pricing](https://claude.com/pricing)).

## 2. Usage limits

| Limit     | How it resets                                                             |
| --------- | ------------------------------------------------------------------------- |
| Five-hour | Starts with the first message; resets in full five hours later            |
| Weekly    | Covers all models; resets at a fixed day and time assigned to the account |

Source: [usage and length limits](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work).

**Shared with interactive use: yes.** All Claude products count toward the same limit (same page). In one report, CI runs were starved by interactive sessions on the same account ([action issue 1720](https://github.com/anthropics/claude-code-action/issues/1720#issuecomment-5726548919)).

**No published size.** Anthropic gives only ratios: Max is 5 times Pro ([pricing](https://claude.com/pricing)). Usage depends on model, effort, conversation length and features.

**Headless runs may cost more of the five-hour limit.** This is user evidence, not an Anthropic statement:

- A controlled test measured headless runs using about 1.8 times more of the five-hour limit per token than the interactive terminal ([Claude Code issue 97074](https://github.com/anthropics/claude-code/issues/97074)). The issue is open and has no comment from an account marked as an Anthropic member.
- One Pro user, on Opus 5.5, filled the five-hour limit after about $11 to $21 of tokens at API prices when headless, against $38 to $42 in the desktop app. A full week was roughly $224 to $318 either way ([comment](https://github.com/anthropics/claude-code/issues/97074#issuecomment-7924278986)).
- Another user's test did see a gap on the weekly limit ([comment](https://github.com/anthropics/claude-code/issues/97074#issuecomment-7710555437)), so that part is disputed.

**Until 2027-01-03 usage counts half** toward both limits ([holiday promotion](https://support.claude.com/en/articles/19096155-holiday-2026-usage-promotion)). A trial before then will look about twice as cheap as normal.

### What a run sees at the limit

The message is one of these ([errors](https://code.claude.com/docs/en/errors#youve-hit-your-session-limit)):

```text
You've hit your session limit · resets 3:45pm
You've hit your weekly limit · resets Mon 12:00am
You've hit your Opus limit · resets 3:45pm
You've hit your Sonnet limit · resets 3:45pm
```

Switching model helps only with the Opus and Sonnet ones. The automatic wait-and-continue feature is for interactive sessions.

What a workflow can read:

| Signal                           | At a limit                                                                  | Source                                                                                                                                                                                       |
| -------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exit code (CLI)                  | Non-zero. No code is documented for limits specifically                     | [headless](https://code.claude.com/docs/en/headless)                                                                                                                                         |
| `is_error` in the result         | `true`, while `subtype` still says `"success"`                              | [headless](https://code.claude.com/docs/en/headless#get-structured-output)                                                                                                                   |
| `api_error_status` in the result | `429`                                                                       | [SDK reference](https://code.claude.com/docs/en/agent-sdk/typescript#sdkresultmessage), [field report](https://github.com/anthropics/claude-code-action/issues/1720#issuecomment-5726548919) |
| `result` text                    | The message above, with the reset time                                      | same field report                                                                                                                                                                            |
| `rate_limit_event`               | Documented with a `resetsAt` time, but the field report did not receive one | [SDK reference](https://code.claude.com/docs/en/agent-sdk/typescript#sdkratelimitevent)                                                                                                      |
| Action step                      | Fails; the log shows only `is_error: true`                                  | [action source](https://github.com/anthropics/claude-code-action/blob/main/base-action/src/run-claude-sdk.ts)                                                                                |
| Action's `execution_file` output | Still set on failure; holds the full result message                         | [action source](https://github.com/anthropics/claude-code-action/blob/main/src/entrypoints/run.ts)                                                                                           |

So the dependable check is: run the step with `continue-on-error`, then read `api_error_status` from the last `result` message in `execution_file`. Details that matter:

- A 429 is not always the plan limit. `Server is temporarily limiting requests` is a short throttle unrelated to the plan ([errors](https://code.claude.com/docs/en/errors#server-is-temporarily-limiting-requests)). Match the text as well.
- The reset text has no full date. The field report shows `resets 1:10am (UTC)`; weekly limits add a weekday.
- With `--json-schema`, the action reports a schema error in place of the limit. The fix ([PR 1784](https://github.com/anthropics/claude-code-action/pull/1784)) is still open. `execution_file` is still written.
- The `session_id` output is missing on failure. The ID is inside `execution_file`.

**Waiting inside the run is possible but wasteful.** `CLAUDE_CODE_RETRY_WATCHDOG=1` makes a CI run wait for the reset, and `CLAUDE_CODE_RETRY_WATCHDOG_MAX_USAGE_LIMIT_WAIT_MS` caps the wait. While waiting, retry events carry an exact `resets_at` ([errors](https://code.claude.com/docs/en/errors#tune-retry-behavior), [headless](https://code.claude.com/docs/en/headless#handle-api-retries)). Left unset, the run fails, which suits "stop cleanly, retry later". A GitHub-hosted job is ended after 6 hours anyway ([Actions limits](https://docs.github.com/en/actions/reference/limits)).

**Work done before the limit is lost unless it was pushed or saved.** The runner is thrown away. A session can be resumed from its transcript file ([headless](https://code.claude.com/docs/en/headless#continue-conversations)), but the transcript would have to be stored between runs. On a public repo, an artifact is a poor place for it: transcripts hold tool output, and read access is enough to download artifacts ([workflow logs](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs)). A pushed branch is the simpler thing to keep.

## 3. Models

| Model      | On Pro                                      | Documented use             |
| ---------- | ------------------------------------------- | -------------------------- |
| Opus 5.6   | Included; default for a signed-in Pro user  | Most coding                |
| Sonnet 5.6 | Included; default for a `setup-token` in CI | Lighter, well-scoped tasks |
| Haiku 5.5  | Included                                    | Quick, simple work         |
| Fable 5.2  | Not included; billed to usage credits       | Hardest, longest tasks     |

Sources: [pricing](https://claude.com/pricing), [model configuration](https://code.claude.com/docs/en/model-config#default-model-setting), [Fable on your plan](https://support.claude.com/en/articles/15424964-claude-fable-models-on-your-plan).

Opus costs "several times more per turn than Sonnet" ([models and usage](https://support.claude.com/en/articles/14552983-models-usage-and-limits-in-claude-code)).

**Choosing per run:** pass `--model opus` (or `sonnet`, `haiku`, or a full name such as `claude-opus-5-6` to pin a version), on the CLI or in the action's `claude_args`. `--effort` sets effort and `--max-turns` caps the run ([CLI reference](https://code.claude.com/docs/en/cli-reference)). Because `claude_args` is workflow text, the model could come from a second label. That is our inference, not a documented recipe.

## 4. Official action or plain CLI

Both run the same Claude Code on the same plan.

| Need                  | Official action (`anthropics/claude-code-action@v1`)                 | Plain CLI (`claude -p`)                      |
| --------------------- | -------------------------------------------------------------------- | -------------------------------------------- |
| Start on a label      | `issues: labeled` plus `label_trigger`; or any event with a `prompt` | Any event; write the condition yourself      |
| Who may start it      | Rejects users without write access, and bots                         | No check                                     |
| GitHub identity       | Gets a Claude GitHub App token, or takes your own `github_token`     | You supply a token                           |
| Public logs           | Hides messages and tool output by default                            | You must keep output out of the log          |
| Permission mode       | Auto mode by default (a safety check reviews tool calls)             | You choose                                   |
| Opening the PR        | Mention/label mode only pushes a branch and links to a PR form       | Your script or the agent runs `gh pr create` |
| Reading a limit error | Through `execution_file`                                             | Directly from JSON output                    |

Sources: [guide](https://code.claude.com/docs/en/github-actions), [action inputs](https://github.com/anthropics/claude-code-action/blob/main/action.yml), [security doc](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md), [usage doc](https://github.com/anthropics/claude-code-action/blob/main/docs/usage.md#permission-mode).

**The official action suits this better**, with a `prompt`. The checks and log hiding would otherwise be ours to write and maintain. Points to know:

- **It does not open PRs by default** ([security doc](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md#pull-request-creation)). With a `prompt`, the agent can run `gh pr create` if its permissions allow, or a later workflow step can open the PR.
- **With a `prompt`, the issue text is not added for you.** The prompt is used as written ([source](https://github.com/anthropics/claude-code-action/blob/main/src/modes/agent/index.ts)), so the workflow decides exactly which text the agent gets.
- **Set `label_trigger: ready-for-agent`.** It defaults to `claude`, and on a `labeled` event the action skips any other label, even with a `prompt` ([source](https://github.com/anthropics/claude-code-action/blob/main/src/github/validation/trigger.ts)).
- **Bots are rejected on every event** unless listed in `allowed_bots` ([guide](https://code.claude.com/docs/en/github-actions#who-can-trigger-runs)). A retry that `GITHUB_TOKEN` starts through `workflow_dispatch` has a bot as its actor, so expect it to be refused. A `schedule` run counts as the person who last changed the cron line, so it passes.
- **Attribution.** This repo forbids AI attribution, and Claude Code adds it by default. `"attribution": false` in settings turns it off ([settings](https://code.claude.com/docs/en/settings-reference#attribution)). The mention/label mode also asks for a `Co-authored-by` line naming the person who triggered it ([source](https://github.com/anthropics/claude-code-action/blob/main/src/create-prompt/index.ts)).
- **Avoid `claude-code-base-action`.** It has none of the access checks ([security doc](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md#claude-code-action-vs-claude-code-base-action)).

Standard GitHub-hosted runners are free for public repos ([Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)).

### Does an agent's PR start CI?

**With the default `GITHUB_TOKEN`: only after a click.** Opening or updating the PR creates CI runs in an "approval-required" state, and someone with write access must select **Approve workflows to run**. Pushes with this token start no `push` workflows ([GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)). Claude's guide still says CI does not run at all in this case; GitHub's page is the authority. `GITHUB_TOKEN` can open PRs only if "Allow GitHub Actions to create and approve pull requests" is on, and it is off by default in personal repos ([repo settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)).

| Option                               | CI starts by itself             | Cost                                                                                                    |
| ------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `GITHUB_TOKEN`                       | No, one click after each update | Nothing to set up beyond the PR setting. Limited to this repo and job                                   |
| Claude GitHub App (action's default) | Yes                             | Installing it grants a wide permission set. The action asks for contents, issues and pull requests only |
| Own GitHub App                       | Yes                             | Only the permissions chosen, but a private key to store as a secret                                     |
| Personal access token                | Yes                             | Acts as the maintainer, so a leak is worse and the agent's own events look like the maintainer's        |

Sources: [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token), [app permissions](https://code.claude.com/docs/en/github-actions#github-app-permissions), [token source](https://github.com/anthropics/claude-code-action/blob/main/src/github/token.ts), [App tokens in workflows](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/making-authenticated-api-requests-with-a-github-app-in-a-github-actions-workflow).

An App token expires after 1 hour ([GitHub docs](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app)), and the action's source shows no renewal. We infer that a longer run could fail when it pushes.

### Restricting the label to one person

- Anyone with triage access can apply labels ([managing labels](https://docs.github.com/en/issues/using-labels-and-milestones-to-track-work/managing-labels)). In a personal repo that means the owner and collaborators. The public cannot.
- GitHub has no setting that reserves one label for one person that we found. The workflow must check. The event payload's `sender` is the user who triggered it ([webhook payloads](https://docs.github.com/en/webhooks/webhook-events-and-payloads)):

```yaml
if: >-
  github.event.label.name == 'ready-for-agent' &&
  github.event.sender.login == github.repository_owner
```

- `issues` workflows run from the default branch's copy of the file ([events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#issues)), so nobody can bypass the check from a branch or fork.
- A re-run keeps the original actor's privileges, whoever clicks it ([re-running](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)). The sender check still passes, so a collaborator could re-run an agent. Checking `github.triggering_actor` as well closes that.
- The check fails if the agent holds the maintainer's personal token, because a label it adds would then carry the maintainer's name.

### One at a time

A `concurrency` group allows one running job. By default only one more may wait, and a newer one cancels it. `queue: max` lets up to 100 wait, roughly first-in-first-out, with order not guaranteed ([concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)). It knows nothing about issue dependencies or plan limits.

A `schedule` runs at most every 5 minutes, can be late or dropped at busy times, and is turned off after 60 days without repo activity ([events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)).

## 5. Risks on a public repo

**Untrusted text (prompt injection).** Anyone can open issues and comment. The action's security doc warns that when a maintainer labels someone else's issue, "Claude still reads the body", and that hidden instructions can get past its filters. An advisory of 2026-12-16 (high severity) said people without write access might run commands or reach credentials in the job; it is fixed in v1.0.298 ([GHSA-3p87-cmgv-85j2](https://github.com/anthropics/claude-code-action/security/advisories/GHSA-3p87-cmgv-85j2)).

- Label only issues the maintainer wrote or fully rewrote.
- Give the agent the title and body from the event, not a live read. An issue can be edited and commented on after the label goes on.
- Ignore other people's comments. `include_comments_by_actor` does this in mention/label mode. With a `prompt`, the agent can still fetch comments through `gh`, so the prompt and tool rules must cover it. Locking the issue stops public comments ([locking](https://docs.github.com/en/communities/moderating-comments-and-conversations/locking-conversations)).
- Auto mode is "a review, not a boundary". For a strict command list, use `acceptEdits` or `default` with `--allowedTools`.

**Forks.** Fork PRs get no secrets and a read-only token on `pull_request` ([events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)). The danger is `pull_request_target` and `workflow_run`, which run with secrets; do not use them with outside code ([secure use](https://docs.github.com/en/actions/reference/security/secure-use)). The action skips fork PRs by default. Leave `allow_fork_prs` off.

**Secrets.** Code the agent runs shares a job with its tokens.

- The job should hold only the Claude token and a GitHub token. A Supabase key, production database URL or deploy key should never be referenced there.
- Keep the Claude token as an environment secret limited to the `main` branch. Jobs on other branches then cannot read it ([environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)). `issues` and `schedule` events run on `main`, so they still work.
- Set `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`. It removes credentials from the commands Claude runs, but leaves `GITHUB_TOKEN` and `GH_TOKEN`, so keep `permissions:` narrow ([env scrub](https://code.claude.com/docs/en/env-vars#what-the-subprocess-environment-scrub-removes)).
- Do not grant workflow-file writes. The action does not ask for them by default.

**Logs.** Any signed-in GitHub user can read run logs on a public repo ([workflow logs](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs)), and GitHub's secret masking is "not guaranteed" ([secure use](https://docs.github.com/en/actions/reference/security/secure-use)).

- Leave `show_full_output` and `display_report` off.
- Debug logging (`ACTIONS_STEP_DEBUG`) turns full output on by itself.
- Do not upload `execution_file` as an artifact or print it. Print only the status number and reset time.

**Supply chain.** GitHub advises pinning actions to a full commit SHA ([secure use](https://docs.github.com/en/actions/reference/security/secure-use)). A pin also holds back security fixes like the one above, so it needs an updater such as Dependabot. `@v1` moves by itself.

**Merging.** Protect `main` so an agent cannot push to it. The security doc recommends this even with the action's own push limits.

## 6. What the sources don't settle

- **How many tickets fit in a five-hour or weekly limit.** Only a trial on this repo can tell, ideally after 2027-01-03.
- **Whether headless use is deliberately counted at a higher rate**, and whether that touches the weekly limit.
- **Whether separate billing for `claude -p` returns.** The plan is "paused", not cancelled.
- **Whether `rate_limit_event` arrives at a limit in current versions.** The one field report used Claude Code 2.1.274; the action now installs 2.1.357.
- **Whether the small "wrap-up" allowance applies to headless runs.** Pro gets it up to once a week ([wrap-up allowance](https://support.claude.com/en/articles/17040437-claude-code-wrap-up-allowance)). The docs describe it only for interactive use.
- **How to list or revoke a `setup-token` token.** We found no documented page for it.

Nothing here was tested. No token was made and no workflow was run.

## What this means for the decisions

Facts and consequences only; the choices belong to the tickets.

### For "How a ready-for-agent ticket becomes a PR" (issue 3)

- **Starting:** the label event plus a sender check in the workflow is enough to limit starts to the maintainer. An agent holding a personal token would weaken it.
- **Queueing:** `concurrency` gives one at a time and a rough order. Blocked tickets, retries and exact order need workflow logic, for example a scheduled job that picks the next ready issue.
- **Retrying after a limit:** the workflow can recognise the limit and usually read the reset time. If the action is used, a scheduled retry passes its human check; a retry dispatched by `GITHUB_TOKEN` would need `allowed_bots`, which also drops auto mode's default.
- **Keeping partial work:** only what was pushed survives. Early and regular pushes decide how much a limit costs.
- **Priority for the maintainer:** nothing in the plan reserves usage for interactive sessions. Timing runs, capping turns or choosing a smaller model are the available levers.
- **Reviews:** a separate review run draws on the same limits as the build run.
- **CI:** the token choice decides whether each agent push gets CI automatically or waits for the maintainer's click. It also decides whether a fix round can react to CI without the maintainer.
- **Run length:** with an App token, plan for the push to happen within an hour, or get a fresh token first.

### For "What makes a ticket ready for an agent" (issue 4)

- **Size:** a run must fit in what is left of a five-hour limit that the maintainer also uses. There is no official number, so size has to come from trial runs. `--max-turns` can enforce a ceiling.
- **Model:** the CI default is Sonnet, which Anthropic describes for "lighter, well-scoped tasks". Opus is included but uses the limit several times faster. A ticket could state which it needs.
- **Trusted text:** the ticket body is the agent's instruction, on a public repo. "Ready" has to include that the maintainer wrote or checked every word, including hidden Markdown.
- **Self-contained:** if comments are ignored for safety, anything decided in comments must be moved into the body before labelling.
- **No secrets needed:** a ticket that needs production access or real athlete data cannot be done by these agents.
