import { describe, expect, it } from "vitest";

import {
  ciFixesTried,
  ciState,
  closing,
  costLine,
  failedJobs,
  holdsToken,
  issueOf,
  limitStops,
  linkScreenshots,
  MARKS,
  openReviews,
  readPrText,
  readSession,
  ticketProblems,
  wasCutShort,
} from "./rules.mjs";

const OWNER = "maintainer";
const BOT = "agent-app[bot]";

const body = [
  "What to build",
  "Acceptance criteria",
  "How to test it",
  "Out of scope",
  "Read first",
  "Allowed extras",
]
  .map((h) => `## ${h}\n\nNone`)
  .join("\n\n");
const ticket = (change = {}) => ({
  state: "open",
  user: { login: OWNER },
  labels: [{ name: "ready-for-agent" }],
  body,
  ...change,
});

describe("wasCutShort", () => {
  it.each([
    ["stopped by the orchestrator's limit", 40, 40 * 60 + 5, true],
    ["ended by itself", 40, 12 * 60, false],
    ["used the full 90 minutes", 90, 90 * 60 + 5, false],
  ])("%s", (_, minutes, seconds, expected) => {
    expect(wasCutShort(minutes, seconds)).toBe(expected);
  });
});

describe("ticketProblems", () => {
  it("accepts a ticket with all six headings, also with Windows line ends", () => {
    expect(ticketProblems(ticket(), OWNER)).toEqual([]);
    const windows = body.replaceAll("\n", "\r\n");
    expect(ticketProblems(ticket({ body: windows }), OWNER)).toEqual([]);
  });

  it.each([
    ["closed", { state: "closed" }, "it is closed"],
    ["someone else's", { user: { login: "x" } }, "maintainer didn't write it"],
    ["unlabelled", { labels: [] }, "it has no `ready-for-agent` label"],
    [
      "without a heading",
      { body: body.replace("## Read first", "Read first") },
      'it has no "## Read first" heading',
    ],
    [
      "with an empty section",
      { body: body.replace("## Read first\n\nNone", "## Read first\n") },
      'nothing is written under "## Read first"',
    ],
    [
      "with an empty last section",
      { body: body.replace(/None$/, "") },
      'nothing is written under "## Allowed extras"',
    ],
  ])("refuses a ticket that is %s", (_, change, problem) => {
    expect(ticketProblems(ticket(change), OWNER)).toEqual([problem]);
  });

  it("refuses an empty body", () => {
    expect(ticketProblems(ticket({ body: null }), OWNER)).toHaveLength(6);
  });
});

it("knows its own branches only", () => {
  expect(issueOf("agent/issue-12")).toBe(12);
  expect(issueOf("agent/issue-12-b")).toBe(0);
  expect(issueOf("main")).toBe(0);
});

describe("ciState", () => {
  const done = (conclusion: string) => ({ status: "completed", conclusion });
  it.each([
    ["pending", []],
    ["pending", [done("failure"), { status: "queued", conclusion: null }]],
    ["passed", [done("success"), done("skipped")]],
    ["failed", [done("success"), done("cancelled")]],
  ])("is %s", (state, checks) => {
    expect(ciState(checks)).toBe(state);
  });
});

describe("failedJobs", () => {
  const job = (name: string, conclusion: string) => ({ name, conclusion });

  it("keeps the jobs with something to fix, without CI passed", () => {
    const checks = [
      job("Lint", "success"),
      job("Vitest", "failure"),
      job("pgTAP", "cancelled"),
      job("Browser tests", "skipped"),
      job("CI passed", "failure"),
    ];
    expect(failedJobs(checks).map((c: { name: string }) => c.name)).toEqual([
      "Vitest",
      "pgTAP",
    ]);
  });

  it("keeps CI passed when nothing else explains the failure", () => {
    const checks = [job("Lint", "skipped"), job("CI passed", "failure")];
    expect(failedJobs(checks)).toEqual([job("CI passed", "failure")]);
  });
});

const says = (login: string, text: string, created_at = "2026-01-02") => ({
  user: { login },
  body: text,
  created_at,
});
const review = (id: number, login = OWNER, state = "CHANGES_REQUESTED") => ({
  id,
  user: { login },
  state,
  submitted_at: "2026-01-01",
});

describe("openReviews", () => {
  const open = (reviews: object[], comments: object[]) =>
    openReviews(reviews, comments, OWNER, BOT).map((r: { id: number }) => r.id);

  it("leaves out answered reviews, approvals and other people's", () => {
    const reviews = [
      review(1),
      review(12),
      review(3, "stranger"),
      review(4, OWNER, "APPROVED"),
    ];
    expect(open(reviews, [says(BOT, MARKS.fixed(1))])).toEqual([12]);
  });

  it("ignores a mark that someone else wrote", () => {
    expect(open([review(1)], [says("stranger", MARKS.fixed(1))])).toEqual([1]);
  });
});

it("counts CI fixes since the maintainer's last review", () => {
  const comments = [
    says(BOT, MARKS.ciFix, "2025-12-31"),
    says(BOT, MARKS.ciFix, "2026-01-02"),
    says("stranger", MARKS.ciFix, "2026-01-02"),
  ];
  expect(ciFixesTried([review(1)], comments, OWNER, BOT)).toBe(1);
  expect(ciFixesTried([], comments, OWNER, BOT)).toBe(2);
});

it("counts limit stops since a run last ended in another way", () => {
  const limit = says(BOT, MARKS.limit);
  expect(limitStops([limit, limit], BOT)).toBe(2);
  expect(limitStops([limit, says(BOT, MARKS.end), limit], BOT)).toBe(1);
});

describe("readSession", () => {
  const said = (tokens: number, parent: string | null = null) => ({
    type: "assistant",
    parent_tool_use_id: parent,
    message: { usage: { input_tokens: 1, cache_read_input_tokens: tokens } },
  });
  const ended = (change = {}) => ({
    type: "result",
    subtype: "success",
    is_error: false,
    duration_ms: 600_000,
    num_turns: 5,
    ...change,
  });

  it("finds the highest context, without sub-agents", () => {
    const session = readSession([said(10), said(99, "x"), said(30), ended()]);
    expect(session).toMatchObject({ ok: true, maxContext: 31, minutes: 10 });
  });

  it.each([
    ["You've hit your session limit · resets 1:10am (UTC)", "1:10am (UTC)"],
    ["You've hit your weekly limit · resets Mon 12:00am", "Mon 12:00am"],
    ["You've hit your Sonnet limit", null],
  ])("sees a limit stop: %s", (result, resets) => {
    const stopped = { is_error: true, api_error_status: 429, result };
    expect(readSession([ended(stopped)])).toMatchObject({
      ok: false,
      limit: true,
      resets,
    });
  });

  it("tells a short throttle from the plan's limit", () => {
    const result = "Server is temporarily limiting requests";
    const stopped = { is_error: true, api_error_status: 429, result };
    expect(readSession([ended(stopped)])).toMatchObject({ limit: false });
  });

  it("copes with a session that never started", () => {
    const session = readSession([]);
    expect(session).toMatchObject({ ok: false, limit: false });
    expect(costLine(session)).toContain("length unknown");
  });
});

it("reads the shares used from the first and last limit messages", () => {
  const used = (five_hour: number, seven_day: number) => ({
    type: "rate_limit_event",
    rate_limit_info: {
      unifiedWindows: {
        five_hour: { utilization: five_hour },
        seven_day: { utilization: seven_day },
      },
    },
  });
  const session = readSession([
    used(0.1, 0.19),
    used(0.2, 0.2),
    used(0.31, 0.2),
  ]);
  expect(costLine(session)).toContain(
    "five-hour limit 10% → 31% · weekly limit 19% → 20%",
  );
});

it("spots a Claude token", () => {
  expect(holdsToken(`x=${"sk-ant"}-oat01-abcdef123`)).toBe(true);
  expect(holdsToken("a token starts with sk-ant-")).toBe(false);
});

it("points the PR's screenshots at the published ones", () => {
  const url = (name: string) => (name === "a.png" ? "https://x/a.png" : null);
  expect(
    readPrText("# feat: a thing\n\nBefore ![a](screenshots/a.png)\n", url),
  ).toEqual({
    title: "feat: a thing",
    body: "Before ![a](https://x/a.png)",
  });
  expect(linkScreenshots("![b](.agent/screenshots/b.png)", url)).toBe(
    "![b](#screenshot-missing)",
  );
});

it("closes the ticket once", () => {
  expect(closing("Done", 20)).toBe("Done\n\nCloses #20");
  expect(closing("Closes #20\n\nDone", 20)).toBe("Closes #20\n\nDone");
  expect(closing("Closes #201", 20)).toBe("Closes #201\n\nCloses #20");
});
