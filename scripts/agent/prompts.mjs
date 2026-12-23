// What the agent is told. The ticket and the repo's own docs carry the rest.

const RULES = (
  base,
) => `You are running in GitHub Actions, with nobody to ask. The branch is checked out, local Supabase is running with the migrations and seed data, and \`.env.local\` exists. Start \`npm run dev\` yourself if you need it.

- Follow \`docs/agents/proving-work.md\`. CI runs the full checks later, so skip the full test run.
- Commit your work to this branch, in small commits, as you go: a run can be stopped without warning, and only commits are sure to be kept. Workflow steps push it and open the PR, so don't push or call GitHub to change anything.
- Review your work once with the \`code-review\` skill, against \`origin/${base}\`. Fix what it finds in one round and list what you leave.
- Add packages, migrations or permissions only if the ticket lists them under "Allowed extras". Don't change \`.github/workflows/\`.
- This repo is public. Use invented data only, also in screenshots and in the files below.

End by writing exactly one of these files. Nobody reads your last message.

- \`.agent/pr.md\` when the work is finished and committed.
- \`.agent/question.md\` when you need a decision, as "When the ticket turns out to be wrong" in \`docs/agents/ticket-guide.md\` describes: the question, and the answer you suggest.
- \`.agent/failed.md\` when you can't finish: what you tried, and what stopped you.`;

const comments = (list) =>
  list.length
    ? `\n\n# The maintainer's comments on the ticket\n\n${list.join("\n\n---\n\n")}`
    : "";

const ticketText = (issue, notes) =>
  `# The ticket: #${issue.number} ${issue.title}\n\n${issue.body}${comments(notes)}`;

export function ticketPrompt({ issue, notes, base, resumed }) {
  const bug = issue.labels.some((l) => l.name === "bug");
  return [
    // Only a prompt that starts with the skill's name can start this skill.
    `/mattpocock-skills:implement Build ticket #${issue.number}, given in full below. Don't fetch it.`,
    RULES(base),
    "First compare the ticket with the code, before you write any.",
    bug && "It is a bug, so find the cause with the `diagnosing-bugs` skill.",
    resumed &&
      `An earlier run stopped before it was finished. Its work is on this branch: read \`git log -p origin/${base}..\` and continue from there.`,
    "`.agent/pr.md` starts with a `# ` line, which becomes the PR's title, written as a conventional commit. Below it comes the PR's text, written with the `pr` skill and holding everything `proving-work.md` asks for. Show a screenshot with `![what it shows](screenshots/<file>.png)`.",
    ticketText(issue, notes),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function fixPrompt({
  issue,
  notes,
  base,
  pr,
  reviews,
  failures,
  conflict,
}) {
  const parts = [
    `Fix PR #${pr.number}, "${pr.title}", which builds the ticket below. Its branch is checked out: read \`git diff origin/${base}...\` first.`,
    RULES(base),
    "Here `.agent/pr.md` is a comment on the PR, without a title: what you changed and the proof, with a screenshot as `![what it shows](screenshots/<file>.png)` if a screen changed.",
  ];
  if (conflict) {
    parts.push(
      `# Conflict\n\nThe branch conflicts with \`${base}\`. Merge \`origin/${base}\` into it and keep what both changes meant. If they want different behaviour, ask.`,
    );
  }
  if (failures) {
    parts.push(
      `# CI failed\n\nFind the cause with the \`diagnosing-bugs\` skill. The end of each failing job's output:\n\n${failures}`,
    );
  }
  if (reviews.length) {
    parts.push(
      `# The maintainer requested changes\n\nAnswer every numbered comment in \`.agent/replies.json\`, as \`[{"id": <number>, "reply": "<what you did, or why not>"}]\`.\n\n${reviews.map(reviewText).join("\n\n")}`,
    );
  }
  parts.push(
    `# What the PR says\n\n${pr.body ?? ""}`,
    ticketText(issue, notes),
  );
  return parts.join("\n\n");
}

const reviewText = ({ body, comments: lines }) =>
  [
    body,
    ...lines.map(
      (c) =>
        `- ${c.id}, ${c.path}${c.line ? ` line ${c.line}` : ""}:\n${indent(c.body)}`,
    ),
  ]
    .filter(Boolean)
    .join("\n\n");

const indent = (text) => text.replace(/^/gm, "  ");
