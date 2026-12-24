// The rules of the agent pipeline, without any calls to GitHub. The decisions
// are explained in docs/agents/pipeline.md.

export const MODELS = { sonnet: "claude-sonnet-5-6", opus: "claude-opus-5-6" };
export const MAX_CI_FIXES = 2;
export const MAX_LIMIT_STOPS = 3;
/** The longest a run may take. The orchestrator gives less near a reset. */
export const MAX_MINUTES = 90;

const HEADINGS = [
  "What to build",
  "Acceptance criteria",
  "How to test it",
  "Out of scope",
  "Read first",
  "Allowed extras",
];

/** Hidden marks in the pipeline's own comments. They are its only memory. */
export const MARKS = {
  limit: "<!-- agent:limit -->",
  end: "<!-- agent:end -->",
  ciFix: "<!-- agent:ci-fix -->",
  fixed: (reviewId) => `<!-- agent:fixed:${reviewId} -->`,
};

export const branchOf = (issue) => `agent/issue-${issue}`;
export const issueOf = (branch) =>
  Number(/^agent\/issue-(\d+)$/.exec(branch)?.[1] ?? 0);

/** Why a ticket may not be built, or an empty list. */
export function ticketProblems(issue, owner) {
  const labels = issue.labels.map((l) => l.name);
  const lines = (issue.body ?? "").split(/\r?\n/).map((l) => l.trim());
  const problems = [];
  if (issue.state !== "open") problems.push("it is closed");
  if (issue.user.login !== owner) problems.push(`${owner} didn't write it`);
  if (!labels.includes("ready-for-agent")) {
    problems.push("it has no `ready-for-agent` label");
  }
  for (const heading of HEADINGS) {
    const at = lines.indexOf(`## ${heading}`);
    if (at < 0) problems.push(`it has no "## ${heading}" heading`);
    else if (!lines.slice(at + 1).find(Boolean) || nextIsHeading(lines, at)) {
      problems.push(`nothing is written under "## ${heading}"`);
    }
  }
  return problems;
}

const nextIsHeading = (lines, at) =>
  /^## /.test(lines.slice(at + 1).find(Boolean) ?? "");

const isFine = (check) =>
  ["success", "skipped", "neutral"].includes(check.conclusion);

/** "passed", "failed" or "pending", from a commit's check runs. */
export function ciState(checkRuns) {
  if (checkRuns.length === 0) return "pending";
  if (checkRuns.some((c) => c.status !== "completed")) return "pending";
  return checkRuns.every(isFine) ? "passed" : "failed";
}

/**
 * The check runs that show an agent what to fix. "CI passed" in ci.yml fails
 * along with any other job, so it only counts when it is the only one.
 */
export function failedJobs(checkRuns) {
  const failed = checkRuns.filter((c) => !isFine(c));
  const others = failed.filter((c) => c.name !== "CI passed");
  return others.length > 0 ? others : failed;
}

/** The maintainer's "Request changes" reviews that no fix run has answered. */
export function openReviews(reviews, comments, owner, bot) {
  const marks = botComments(comments, bot)
    .map((c) => c.body)
    .join("\n");
  return reviews.filter(
    (r) =>
      r.user?.login === owner &&
      r.state === "CHANGES_REQUESTED" &&
      !marks.includes(MARKS.fixed(r.id)),
  );
}

/** CI fixes tried since the maintainer last reviewed the PR. */
export function ciFixesTried(reviews, comments, owner, bot) {
  const last = reviews
    .filter((r) => r.user?.login === owner)
    .map((r) => r.submitted_at)
    .sort()
    .at(-1);
  return botComments(comments, bot).filter(
    (c) => c.body.includes(MARKS.ciFix) && (!last || c.created_at > last),
  ).length;
}

/** Limit stops since a run on this ticket last ended in any other way. */
export function limitStops(comments, bot) {
  let stops = 0;
  for (const { body } of botComments(comments, bot)) {
    if (body.includes(MARKS.end)) stops = 0;
    else if (body.includes(MARKS.limit)) stops += 1;
  }
  return stops;
}

/**
 * Whether the orchestrator's time limit stopped a run, so that it can go on
 * later. A run that used all of MAX_MINUTES is stuck or too big instead.
 */
export const wasCutShort = (minutes, seconds) =>
  minutes < MAX_MINUTES && seconds >= minutes * 60;

const botComments = (comments, bot) =>
  comments.filter((c) => c.user?.login === bot);

/**
 * How the session ended, from the messages in the action's execution file:
 * its length, its highest context use and whether the plan's limit stopped it.
 */
export function readSession(messages) {
  const result = messages.findLast((m) => m.type === "result");
  const init = messages.find(
    (m) => m.type === "system" && m.subtype === "init",
  );
  const context = messages
    // Sub-agents have a context of their own.
    .filter((m) => m.type === "assistant" && !m.parent_tool_use_id)
    .map(({ message: { usage = {} } }) =>
      [
        usage.input_tokens,
        usage.cache_read_input_tokens,
        usage.cache_creation_input_tokens,
      ].reduce((sum, n) => sum + (n ?? 0), 0),
    );
  // `claude -p "/usage"` shows no limits with a token from `claude setup-token`.
  const windows = messages
    .filter((m) => m.type === "rate_limit_event")
    .map((m) => m.rate_limit_info?.unifiedWindows);
  const used = (name) => {
    const shares = windows
      .map((w) => w?.[name]?.utilization)
      .filter((n) => n != null);
    return [shares.at(0) ?? null, shares.at(-1) ?? null];
  };
  // A 429 can also be a short throttle that has nothing to do with the plan.
  const limit =
    result?.is_error && result.api_error_status === 429
      ? /hit your [\w ]*limit(?:.*?resets ([\w:, ]+(?:\([\w/]+\))?))?/i.exec(
          result.result ?? "",
        )
      : null;
  return {
    ok: result?.subtype === "success" && !result.is_error,
    limit: Boolean(limit),
    resets: limit?.[1]?.trim() ?? null,
    minutes: result ? Math.round(result.duration_ms / 60_000) : null,
    turns: result?.num_turns ?? null,
    maxContext: context.length ? Math.max(...context) : null,
    model: init?.model ?? null,
    permissionMode: init?.permissionMode ?? null,
    denied: result?.permission_denials?.length ?? 0,
    fiveHour: used("five_hour"),
    week: used("seven_day"),
  };
}

/** One line on what a run cost, for a comment. */
export function costLine(session) {
  const share = (name, [before, after]) =>
    before == null
      ? `${name} use unknown`
      : `${name} ${Math.round(before * 100)}% → ${Math.round(after * 100)}%`;
  const tokens =
    session.maxContext == null
      ? "context unknown"
      : `highest context ${Math.round(session.maxContext / 1000)}k tokens`;
  return [
    session.minutes == null ? "length unknown" : `${session.minutes} min`,
    `${session.turns ?? "?"} turns`,
    session.model ?? "model unknown",
    tokens,
    share("five-hour limit", session.fiveHour),
    share("weekly limit", session.week),
    `${session.permissionMode ?? "unknown"} mode, ${session.denied} calls denied`,
  ].join(" · ");
}

/** Whether a text holds a Claude token, which the agent's commands can see. */
export const holdsToken = (text) => /sk-ant-[\w-]{8}/.test(text);

/**
 * Splits the agent's pr.md into a title and a body, and points its screenshots
 * at where they were published.
 */
export function readPrText(text, screenshotUrl) {
  const [first, ...rest] = text.trim().split("\n");
  const title = first.replace(/^#+\s*/, "").trim();
  return {
    title,
    body: linkScreenshots(rest.join("\n").trim(), screenshotUrl),
  };
}

export const linkScreenshots = (text, screenshotUrl) =>
  text.replace(
    /\]\((?:\.\/)?(?:\.agent\/)?screenshots\/([\w.-]+)\)/g,
    (_, name) => `](${screenshotUrl(name) ?? "#screenshot-missing"})`,
  );

/** The PR's text, ending with the line that closes its ticket, once. */
export const closing = (body, issue) =>
  new RegExp(`^closes #${issue}\\b`, "im").test(body)
    ? body
    : `${body}\n\nCloses #${issue}`;
