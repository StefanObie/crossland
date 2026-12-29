import { describe, expect, it } from "vitest";

import { invitationEmail } from "./email";

const base = {
  organizationName: "Imaginary Running Club",
  inviterEmail: "admin@example.com",
  link: "https://app.test/auth/invitation?token=abc",
  expiresAt: new Date("2026-10-07T10:00:00Z"),
  roleText: null,
};

describe("invitationEmail", () => {
  it("names the Organization and carries the link in both bodies", () => {
    const email = invitationEmail(base);
    expect(email.subject).toBe("You're invited to join Imaginary Running Club");
    expect(email.html).toContain(base.link);
    expect(email.text).toContain(base.link);
    expect(email.text).toContain("7 October 2026");
  });

  it("mentions the Role when there is one", () => {
    const email = invitationEmail({
      ...base,
      roleText: "a Caller on League A",
    });
    expect(email.text).toContain("as a Caller on League A");
    expect(email.html).toContain("as a Caller on League A");
  });

  it("says who is invited as an Admin of the Association", () => {
    const email = invitationEmail({
      associationName: "Fictional North",
      inviterEmail: base.inviterEmail,
      link: base.link,
      expiresAt: base.expiresAt,
    });
    expect(email.subject).toBe(
      "You're invited as an Admin of the association Fictional North",
    );
    expect(email.text).toContain(
      "admin@example.com has invited you as an Admin of the association Fictional North.",
    );
    expect(email.html).toContain(
      "as an Admin of the association <strong>Fictional North</strong>.",
    );
  });

  it("names the Organization someone is the first Admin of, and its Association", () => {
    const email = invitationEmail({
      firstAdminOf: "Fictional High",
      associationName: "Fictional North",
      inviterEmail: base.inviterEmail,
      link: base.link,
      expiresAt: base.expiresAt,
    });
    expect(email.subject).toBe(
      "You're invited as the first Admin of the organization Fictional High in Fictional North",
    );
    expect(email.text).toContain(
      "admin@example.com has invited you as the first Admin of the organization Fictional High in Fictional North.",
    );
    expect(email.html).toContain(
      "as the first Admin of the organization <strong>Fictional High</strong> in Fictional North.",
    );
  });

  it("escapes markup in names", () => {
    const email = invitationEmail({
      ...base,
      organizationName: "<script>x</script> & Co",
    });
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;x&lt;/script&gt; &amp; Co");

    const firstAdmin = invitationEmail({
      firstAdminOf: "Fictional High",
      associationName: "<b>North</b>",
      inviterEmail: base.inviterEmail,
      link: base.link,
      expiresAt: base.expiresAt,
    });
    expect(firstAdmin.html).toContain("&lt;b&gt;North&lt;/b&gt;");
  });
});
