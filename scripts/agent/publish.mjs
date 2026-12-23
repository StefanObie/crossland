#!/usr/bin/env node
// Runs on a clean machine after the agent's job, with the app's token. Pushes
// the agent's work, opens or updates the PR, and says on GitHub how it went.
//
// Everything in OUT comes from the agent, so it is only read, never run.

import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

import {
  all,
  api,
  BOT,
  comment,
  git,
  gitWithInput,
  OWNER,
  relabel,
  REPO,
} from "./github.mjs";
import {
  closing,
  costLine,
  limitStops,
  linkScreenshots,
  MARKS,
  MAX_LIMIT_STOPS,
  readPrText,
} from "./rules.mjs";

const { OUT, KIND, BRANCH, BASE, MARKS: planMarks, RUN_URL } = process.env;
const issue = Number(process.env.ISSUE);
const pr = Number(process.env.PR) || null;
const EVIDENCE = "agent-evidence";
const RUN_LABELS = [
  "agent:running",
  "agent:queued",
  "agent:failed",
  "agent:pr-open",
];

const read = (...path) => {
  const file = join(OUT, ...path);
  // A link could point at any file on this machine.
  return existsSync(file) && lstatSync(file).isFile()
    ? readFileSync(file, "utf8").trim()
    : "";
};

const result = JSON.parse(read("result.json") || "null");
const session = result?.session;
const cost = session ? costLine(session) : "the agent never started";
const footer = `\n\n<sub>[Run](${RUN_URL}): ${cost}</sub>`;

/** Pushes the agent's commits. Returns why it wouldn't, or null. */
function pushWork() {
  if (!existsSync(join(OUT, "work.bundle"))) return null;
  git("fetch", join(OUT, "work.bundle"), `agent-result:refs/heads/${BRANCH}`);
  const changed = git("diff", "--name-only", `origin/${BASE}...${BRANCH}`);
  if (/^\.github\/workflows\//m.test(changed)) {
    return "it changed a workflow file, which only the maintainer may do";
  }
  try {
    execFileSync("node", ["scripts/check-personal-data.mjs", "--pre-push"], {
      input: `${BRANCH} ${git("rev-parse", BRANCH)} ${BRANCH} 0`,
      stdio: ["pipe", "inherit", "inherit"],
    });
  } catch {
    return "its commits hold something that looks like personal data (see the run's log)";
  }
  git("push", "origin", `refs/heads/${BRANCH}:refs/heads/${BRANCH}`);
  return null;
}

/** Adds the screenshots to the evidence branch. Returns their addresses. */
function publishScreenshots() {
  const dir = join(OUT, "agent", "screenshots");
  if (!existsSync(dir)) return () => null;
  const names = readdirSync(dir).filter(
    (name) =>
      /^[\w.-]+\.(png|jpe?g|webp)$/i.test(name) &&
      lstatSync(join(dir, name)).isFile(),
  );
  if (names.length === 0) return () => null;

  const folder = `issue-${issue}/${process.env.GITHUB_RUN_ID}`;
  const exists = git("ls-remote", "origin", `refs/heads/${EVIDENCE}`) !== "";
  if (exists) git("fetch", "origin", EVIDENCE);
  const parent = exists ? git("rev-parse", "FETCH_HEAD") : null;
  const files = names.map(
    (name) =>
      `100644 ${git("hash-object", "-w", join(dir, name))}\t${folder}/${name}`,
  );
  // A tree is built in an index of its own, so nothing is checked out.
  process.env.GIT_INDEX_FILE = join(process.env.RUNNER_TEMP, "evidence-index");
  if (parent) git("read-tree", parent);
  gitWithInput(files.join("\n"), "update-index", "--add", "--index-info");
  const tree = git("write-tree");
  delete process.env.GIT_INDEX_FILE;
  const commit = git(
    "commit-tree",
    tree,
    ...(parent ? ["-p", parent] : []),
    "-m",
    `Screenshots for #${issue}`,
  );
  git("push", "origin", `${commit}:refs/heads/${EVIDENCE}`);
  return (name) =>
    names.includes(name)
      ? `https://raw.githubusercontent.com/${REPO}/${commit}/${folder}/${name}`
      : null;
}

function openPr() {
  const { title, body } = readPrText(
    read("agent", "pr.md"),
    publishScreenshots(),
  );
  const made = api("pulls", {
    method: "POST",
    body: {
      title,
      head: BRANCH,
      base: BASE,
      body: closing(body, issue),
    },
  });
  askForReview(made.number);
  return made.number;
}

const askForReview = (number) =>
  api(`pulls/${number}/requested_reviewers`, {
    method: "POST",
    body: { reviewers: [OWNER] },
  });

function answerReview() {
  const text = linkScreenshots(read("agent", "pr.md"), publishScreenshots());
  comment(pr, `${text}\n${planMarks}${footer}`);
  const known = new Set(all(`pulls/${pr}/comments`).map((c) => c.id));
  for (const { id, reply } of JSON.parse(
    read("agent", "replies.json") || "[]",
  )) {
    if (known.has(id) && reply) {
      api(`pulls/${pr}/comments/${id}/replies`, {
        method: "POST",
        body: { body: reply },
      });
    }
  }
  askForReview(pr);
}

/** Ends the run as anything but finished. `labels` replace the running one. */
function stop(labels, text, mark = MARKS.end) {
  relabel(issue, labels, RUN_LABELS);
  comment(pr ?? issue, `${text}${footer}\n${mark}`);
  // The limit stops are counted on the ticket, wherever the text goes.
  if (pr)
    comment(issue, `A fix run on #${pr} stopped before it finished.\n${mark}`);
}

const fail = (why) => {
  // A CI fix that failed counts as one of the attempts.
  const tried = planMarks.includes(MARKS.ciFix) ? `\n${MARKS.ciFix}` : "";
  stop(
    ["agent:failed", "needs-triage"],
    `**The agent gave up:** ${why}`,
    MARKS.end + tried,
  );
  process.exitCode = 1;
};

/** Whether the pushed branch has anything that its base doesn't. */
const hasCommits = () =>
  git("branch", "--remotes", "--list", `origin/${BRANCH}`) !== "" &&
  git("rev-list", "--count", `origin/${BASE}..origin/${BRANCH}`) !== "0";

function main() {
  const refused = result?.leaked
    ? "its work holds a Claude token, so replace that token"
    : pushWork();
  const question = read("agent", "question.md");
  const failed = read("agent", "failed.md");
  const branchUrl = `https://github.com/${REPO}/tree/${BRANCH}`;

  if (refused) {
    fail(`${refused}. Nothing was pushed.`);
  } else if (question) {
    stop(
      ["needs-info", ...(pr ? ["agent:pr-open"] : [])],
      `**The agent has a question.** Answer here, change the ticket if the answer changes it, then run it again.\n\n${question}`,
    );
  } else if (failed) {
    fail(`its branch is [${BRANCH}](${branchUrl}).\n\n${failed}`);
  } else if (read("agent", "pr.md") && session?.ok) {
    if (KIND === "fix") {
      answerReview();
    } else if (hasCommits()) {
      const number = openPr();
      comment(issue, `Built in #${number}.${footer}\n${MARKS.end}`);
    } else {
      fail("it said it was finished, but there are no commits.");
    }
    if (process.exitCode !== 1) relabel(issue, ["agent:pr-open"], RUN_LABELS);
    if (result.leftUncommitted) {
      console.log(
        `::warning::${result.leftUncommitted} changed files were not committed.`,
      );
    }
  } else if (session?.limit || result?.cutShort) {
    const stops = limitStops(all(`issues/${issue}/comments`), BOT) + 1;
    if (stops >= MAX_LIMIT_STOPS) {
      fail(
        `the plan's limit stopped it ${stops} times. The ticket is probably too big.`,
      );
    } else {
      const why = session?.limit
        ? `The plan's limit stopped this run (resets ${session.resets ?? "at an unknown time"}).`
        : "This run was stopped because the plan's session was about to reset.";
      stop(
        [pr ? "agent:pr-open" : "agent:queued"],
        `${why}${hasCommits() ? ` The next run continues from [${BRANCH}](${branchUrl}).` : ""}`,
        MARKS.limit,
      );
    }
  } else {
    fail(
      session?.ok
        ? "it stopped without saying how it went. The transcript shows why."
        : "the run broke, ran out of time or was cancelled.",
    );
  }
}

try {
  main();
} catch (error) {
  // Without this, the ticket would keep `agent:running` for ever.
  console.error(error);
  fail("the workflow broke while publishing its work (see the run's log).");
}
