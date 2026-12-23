import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const email = {
  to: "invitee@example.com",
  replyTo: "admin@example.com",
  subject: "Hi",
  html: "<p>Hi</p>",
  text: "Hi",
};

const MAILPIT = "http://127.0.0.1:55324";
const ZEPTOMAIL = "https://api.zeptomail.com/v1.1/email";

const fetchMock = vi.fn<typeof fetch>();

/** `sendEmail` as a server with these settings runs it: env is read on import. */
async function sendEmailWith(settings: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(settings)) {
    vi.stubEnv(name, value);
  }
  vi.resetModules();
  const { sendEmail } = await import("./send-email");
  return sendEmail(email);
}

const calledUrls = () => fetchMock.mock.calls.map(([url]) => String(url));

describe("sendEmail", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
    vi.stubEnv("ZEPTOMAIL_API_URL", undefined);
    fetchMock.mockReset().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends only to Mailpit when LOCAL_MAIL_URL is set, with no token", async () => {
    await sendEmailWith({
      LOCAL_MAIL_URL: MAILPIT,
      ZEPTOMAIL_TOKEN: undefined,
    });
    expect(calledUrls()).toEqual([`${MAILPIT}/api/v1/send`]);
  });

  it("sends to ZeptoMail when LOCAL_MAIL_URL isn't set", async () => {
    await sendEmailWith({
      LOCAL_MAIL_URL: undefined,
      ZEPTOMAIL_TOKEN: "test-token",
    });
    expect(calledUrls()).toEqual([ZEPTOMAIL]);
  });

  it("ignores LOCAL_MAIL_URL in a production build", async () => {
    await sendEmailWith({
      NODE_ENV: "production",
      LOCAL_MAIL_URL: MAILPIT,
      ZEPTOMAIL_TOKEN: "test-token",
    });
    expect(calledUrls()).toEqual([ZEPTOMAIL]);
  });

  it.each(["", "127.0.0.1:55324"])(
    "isn't stopped by LOCAL_MAIL_URL=%j in a production build",
    async (value) => {
      await sendEmailWith({
        NODE_ENV: "production",
        LOCAL_MAIL_URL: value,
        ZEPTOMAIL_TOKEN: "test-token",
      });
      expect(calledUrls()).toEqual([ZEPTOMAIL]);
    },
  );

  it("throws when Mailpit refuses the email", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 400 }));
    await expect(sendEmailWith({ LOCAL_MAIL_URL: MAILPIT })).rejects.toThrow(
      "Mailpit refused the email (400).",
    );
  });

  it("throws when ZeptoMail refuses the email", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 401 }));
    await expect(
      sendEmailWith({
        LOCAL_MAIL_URL: undefined,
        ZEPTOMAIL_TOKEN: "test-token",
      }),
    ).rejects.toThrow("ZeptoMail refused the email (401).");
  });

  it("throws when Mailpit isn't running", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(sendEmailWith({ LOCAL_MAIL_URL: MAILPIT })).rejects.toThrow(
      "fetch failed",
    );
    expect(calledUrls()).toEqual([`${MAILPIT}/api/v1/send`]);
  });
});
