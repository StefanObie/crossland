import { env, requireServerEnv } from "@/lib/env";
import { mailpitBody } from "@/lib/invitations/mailpit-body";
import type { OutgoingEmail } from "@/lib/invitations/outgoing-email";
import { zeptoMailBody } from "@/lib/invitations/zeptomail-body";

/**
 * Sends an email through ZeptoMail, or to the local Mailpit inbox when
 * LOCAL_MAIL_URL is set outside a production build (ADR 0003). Throws if it
 * isn't accepted.
 */
export async function sendEmail(email: OutgoingEmail): Promise<void> {
  if (env.LOCAL_MAIL_URL && process.env.NODE_ENV !== "production") {
    await post(
      "Mailpit",
      new URL("/api/v1/send", env.LOCAL_MAIL_URL),
      mailpitBody(email),
    );
  } else {
    await post("ZeptoMail", env.ZEPTOMAIL_API_URL, zeptoMailBody(email), {
      Authorization: `Zoho-enczapikey ${requireServerEnv("ZEPTOMAIL_TOKEN")}`,
    });
  }
}

async function post(
  service: string,
  url: string | URL,
  body: object,
  headers?: Record<string, string>,
): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${service} refused the email (${response.status}).`);
  }
}
