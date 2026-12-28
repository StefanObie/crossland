import { describe, expect, it } from "vitest";

import { acceptDecision, inviteeSignInMethod, landingPath } from "./landing";

describe("landingPath", () => {
  const association = "fictional-north";
  const league = {
    association,
    organization: "fictional-high",
    league: "league-1-2027-03-06",
  };
  const home =
    "/fictional-north/org/fictional-high/leagues/league-1-2027-03-06";

  it("sends Callers, Timekeepers and Placers to their League screen", () => {
    expect(landingPath({ association, role: "caller", league })).toBe(
      `${home}/call-room`,
    );
    expect(landingPath({ association, role: "timekeeper", league })).toBe(
      `${home}/timer`,
    );
    expect(landingPath({ association, role: "placer", league })).toBe(
      `${home}/position`,
    );
  });

  it("sends an Official to the League page", () => {
    expect(landingPath({ association, role: "official", league })).toBe(home);
  });

  it("sends everyone else to the Association address", () => {
    expect(landingPath({ association, role: null, league: null })).toBe(
      "/fictional-north",
    );
    expect(landingPath({ association, role: "caller", league: null })).toBe(
      "/fictional-north",
    );
  });
});

describe("acceptDecision", () => {
  it("sends an unusable link to the normal sign-in page", () => {
    expect(acceptDecision(null, null)).toBe("sign-in");
    expect(acceptDecision(null, "a@example.com")).toBe("sign-in");
  });

  it("leaves a different signed-in user alone", () => {
    expect(acceptDecision("a@example.com", "b@example.com")).toBe("other-user");
  });

  it("keeps the session of the invitee who is already signed in", () => {
    expect(acceptDecision("A@Example.com", "a@example.com")).toBe(
      "signed-in-invitee",
    );
  });

  it("signs the invitee in when nobody is", () => {
    expect(acceptDecision("a@example.com", null)).toBe("sign-invitee-in");
  });
});

describe("inviteeSignInMethod", () => {
  it("lets an account that has never signed in use the link", () => {
    expect(inviteeSignInMethod(null)).toBe("link");
  });

  it("makes an account that has signed in before use a Sign-in OTP", () => {
    expect(inviteeSignInMethod("2026-11-08T10:05:00Z")).toBe("sign-in-otp");
  });
});
