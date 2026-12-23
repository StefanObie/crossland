import {
  INVITES_FROM,
  type OutgoingEmail,
} from "@/lib/invitations/outgoing-email";

/** The body of a Mailpit `POST /api/v1/send` request for an email. */
export function mailpitBody(email: OutgoingEmail) {
  return {
    From: { Email: INVITES_FROM.address, Name: INVITES_FROM.name },
    To: [{ Email: email.to }],
    ReplyTo: [{ Email: email.replyTo }],
    Subject: email.subject,
    HTML: email.html,
    Text: email.text,
  };
}
