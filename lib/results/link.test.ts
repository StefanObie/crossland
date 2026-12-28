import { describe, expect, it } from "vitest";

import { resultsLink } from "./link";

const league = {
  association: "fictional-north",
  organization: "fictional-high",
  league: "league-1-2027-03-06",
};

describe("resultsLink", () => {
  it("links to the public results for a Public League", () => {
    expect(
      resultsLink({
        visibility: "public",
        slug: "a-b",
        isAdmin: false,
        league,
      }),
    ).toEqual({ kind: "results", href: "/results/a-b" });
  });

  it("links to the public results for a Protected League", () => {
    expect(
      resultsLink({
        visibility: "protected",
        slug: "x9",
        isAdmin: true,
        league,
      }),
    ).toEqual({ kind: "results", href: "/results/x9" });
  });

  it("sends an Admin of a Private League to Settings → Visibility", () => {
    expect(
      resultsLink({ visibility: "private", slug: null, isAdmin: true, league }),
    ).toEqual({
      kind: "private",
      href: "/fictional-north/org/fictional-high/leagues/league-1-2027-03-06/settings/results",
    });
  });

  it("gives an Official of a Private League plain text", () => {
    expect(
      resultsLink({
        visibility: "private",
        slug: null,
        isAdmin: false,
        league,
      }),
    ).toEqual({ kind: "private", href: null });
  });

  it("treats a missing slug as private", () => {
    expect(
      resultsLink({ visibility: "public", slug: null, isAdmin: false, league }),
    ).toEqual({ kind: "private", href: null });
  });
});
