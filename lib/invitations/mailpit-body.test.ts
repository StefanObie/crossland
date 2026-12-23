import { describe, expect, it } from "vitest";

import { mailpitBody } from "./mailpit-body";

describe("mailpitBody", () => {
  it("sends from invites@crossland.co.za, Reply-To the Admin", () => {
    const body = mailpitBody({
      to: "invitee@example.com",
      replyTo: "admin@example.com",
      subject: "Hi",
      html: "<p>Hi</p>",
      text: "Hi there",
    });
    expect(body).toEqual({
      From: { Email: "invites@crossland.co.za", Name: "Crossland Biathlon" },
      To: [{ Email: "invitee@example.com" }],
      ReplyTo: [{ Email: "admin@example.com" }],
      Subject: "Hi",
      HTML: "<p>Hi</p>",
      Text: "Hi there",
    });
  });
});
