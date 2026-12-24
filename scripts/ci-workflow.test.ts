import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

const workflow = readFileSync(
  new URL("../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

// The ruleset for main requires only "CI passed", so a job it doesn't need
// could fail without stopping a merge.
it("has every other CI job in the needs of CI passed", () => {
  const jobs = workflow.slice(workflow.indexOf("\njobs:\n"));
  const names = [...jobs.matchAll(/^ {2}([\w-]+):\s*(?:#.*)?$/gm)].map(
    ([, name]) => name,
  );
  const [, needs] = jobs.match(
    /^ {2}ci-passed:\n[^]*?needs:\n((?: {6}- .+\n)+)/m,
  )!;
  const needed = [...needs.matchAll(/- (.+)/g)].map(([, name]) => name);

  expect(needed.toSorted()).toEqual(
    names.filter((name) => name !== "ci-passed").toSorted(),
  );
});
