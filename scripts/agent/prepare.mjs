#!/usr/bin/env node
// Decides whether the issue or PR given to "Run now" may run, and writes the
// agent's prompt. It changes nothing on GitHub until every check has passed.

import {
  all,
  api,
  BOT,
  comment,
  ghText,
  OWNER,
  relabel,
  setOutputs,
} from "./github.mjs";
import { fixPrompt, ticketPrompt } from "./prompts.mjs";
import {
  branchOf,
  ciFixesTried,
  ciState,
  failedJobs,
  issueOf,
  MARKS,
  MAX_CI_FIXES,
  MAX_MINUTES,
  MODELS,
  openReviews,
  ticketProblems,
} from "./rules.mjs";

const LOG_CHARS = 8_000;
const AGENT_LABELS = ["agent:queued", "agent:failed", "agent:pr-open"];

const refuse = (why) => {
  console.log(`::error title=Not started::${why}`);
  process.exit(1);
};

const openPrFrom = (branch) =>
  all(`pulls?state=open&head=${OWNER}:${branch}`)[0] ?? null;
const ciOf = (sha) => all(`commits/${sha}/check-runs`, "check_runs");
const maintainerNotes = (number) =>
  all(`issues/${number}/comments`)
    .filter((c) => c.user?.login === OWNER)
    .map((c) => c.body);

function prepareTicket(issue) {
  const problems = ticketProblems(issue, OWNER);
  if (problems.length) {
    refuse(`Ticket ${issue.number} can't run: ${problems.join("; ")}.`);
  }
  const branch = branchOf(issue.number);
  const existing = openPrFrom(branch);
  if (existing) {
    refuse(`It already has PR ${existing.number}. Run that number instead.`);
  }

  const blockers = all(`issues/${issue.number}/dependencies/blocked_by`).filter(
    (b) => b.state === "open",
  );
  if (blockers.length > 1) refuse("More than one open ticket blocks it.");
  let base = "main";
  if (blockers.length === 1) {
    const below = openPrFrom(branchOf(blockers[0].number));
    if (!below || ciState(ciOf(below.head.sha)) !== "passed") {
      refuse(
        `Ticket ${blockers[0].number} blocks it, and has no open PR that passed CI.`,
      );
    }
    base = below.head.ref;
  }

  const resumed = all(`git/matching-refs/heads/${branch}`).some(
    (r) => r.ref === `refs/heads/${branch}`,
  );
  return {
    kind: "ticket",
    base,
    checkout: resumed ? branch : base,
    prompt: ticketPrompt({
      issue,
      notes: maintainerNotes(issue.number),
      base,
      resumed,
    }),
  };
}

function prepareFix(pr, issue) {
  const base = pr.base.ref;
  const comments = all(`issues/${pr.number}/comments`);
  const allReviews = all(`pulls/${pr.number}/reviews`);
  const reviews = openReviews(allReviews, comments, OWNER, BOT);
  const conflict = pr.mergeable === false;
  const checks = ciOf(pr.head.sha);
  const ci = ciState(checks);
  // A conflict keeps CI from starting, so there is nothing to wait for.
  if (ci === "pending" && !conflict) refuse("CI hasn't finished on this PR.");
  if (ci !== "failed" && !conflict && reviews.length === 0) {
    refuse("Nothing to fix: CI passed and no requested changes are open.");
  }
  if (
    ci === "failed" &&
    ciFixesTried(allReviews, comments, OWNER, BOT) >= MAX_CI_FIXES
  ) {
    relabel(issue.number, ["agent:failed", "needs-triage"], AGENT_LABELS);
    comment(
      pr.number,
      `CI still fails after ${MAX_CI_FIXES} fix attempts, so no more will start. A "Request changes" review allows two more.`,
    );
    refuse("CI still fails after the last fix attempt allowed.");
  }

  return {
    kind: "fix",
    base,
    checkout: pr.head.ref,
    pr: pr.number,
    // What publish.mjs records once these have been dealt with.
    marks: [
      ...reviews.map((r) => MARKS.fixed(r.id)),
      ...(ci === "failed" ? [MARKS.ciFix] : []),
    ].join("\n"),
    prompt: fixPrompt({
      issue,
      notes: maintainerNotes(issue.number),
      base,
      pr,
      conflict,
      failures: ci === "failed" ? failingOutput(checks) : null,
      reviews: reviews.map((r) => ({
        body: r.body,
        comments: all(`pulls/${pr.number}/reviews/${r.id}/comments`),
      })),
    }),
  };
}

/** The end of each failing job's log. A check run's id is also its job's id. */
function failingOutput(checks) {
  return failedJobs(checks)
    .map((c) => {
      const log = ghText(
        "api",
        // Without it, gh refuses a log that holds colour codes.
        "--allow-escape-sequences",
        `repos/${process.env.GITHUB_REPOSITORY}/actions/jobs/${c.id}/logs`,
      )
        .replace(/^\S+Z /gm, "")
        // Colour codes only make it longer.
        .replace(/\x1b\[[\d;]*m/g, "");
      // Steps after the failing one only clean up.
      const end = log.lastIndexOf("##[error]");
      const upTo = end < 0 ? log : log.slice(0, end + 500);
      return `## ${c.name}\n\n~~~\n${upTo.slice(-LOG_CHARS)}\n~~~`;
    })
    .join("\n\n");
}

const number = Number(process.env.NUMBER);
if (!Number.isInteger(number) || number < 1)
  refuse("Give an issue or PR number.");
const minutes = Number(process.env.MINUTES);
if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES)
  refuse(`Give a number of minutes from 1 to ${MAX_MINUTES}.`);

let issue = api(`issues/${number}`);
let plan;
if (issue.pull_request) {
  const pr = api(`pulls/${number}`);
  const ours =
    pr.state === "open" &&
    pr.user.login === BOT &&
    pr.head.repo?.full_name === process.env.GITHUB_REPOSITORY &&
    issueOf(pr.head.ref);
  if (!ours) refuse(`PR ${number} isn't an open PR from the agent.`);
  issue = api(`issues/${ours}`);
  plan = prepareFix(pr, issue);
} else {
  plan = prepareTicket(issue);
}

const opus = issue.labels.some((l) => l.name === "agent:opus");
relabel(
  issue.number,
  ["agent:running"],
  [...AGENT_LABELS, "needs-info", "needs-triage"],
);
setOutputs({
  pr: "",
  marks: "",
  ...plan,
  issue: issue.number,
  branch: branchOf(issue.number),
  model: opus ? MODELS.opus : MODELS.sonnet,
});
