import {
  INVITES_FROM,
  type OutgoingEmail,
} from "@/lib/invitations/outgoing-email";

/** The ZeptoMail "send email" request body for an email. */
export function zeptoMailBody(email: OutgoingEmail) {
  return {
    from: INVITES_FROM,
    to: [{ email_address: { address: email.to } }],
    reply_to: [{ address: email.replyTo }],
    subject: email.subject,
    htmlbody: email.html,
    textbody: email.text,
  };
}
