/** What someone is invited to: an Organization, to be the first Admin of one,
 * or to be Association Admin. */
export type InvitedTo =
  | {
      organizationName: string;
      /** e.g. "a Caller on League A"; null when it names no Role. */
      roleText: string | null;
    }
  | { firstAdminOf: string; associationName: string }
  | { associationName: string };

export type InvitationEmailInput = InvitedTo & {
  inviterEmail: string;
  link: string;
  expiresAt: Date;
};

export interface InvitationEmail {
  subject: string;
  html: string;
  text: string;
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function offerOf(to: InvitedTo): {
  offer: string;
  name: string;
  inAssociation?: string;
  role?: string;
} {
  if ("firstAdminOf" in to) {
    return {
      offer: "as the first Admin of the organization",
      name: to.firstAdminOf,
      inAssociation: ` in ${to.associationName}`,
    };
  }
  if ("associationName" in to) {
    return {
      offer: "as an Admin of the association",
      name: to.associationName,
    };
  }
  return {
    offer: "to join",
    name: to.organizationName,
    role: to.roleText ? ` as ${to.roleText}` : "",
  };
}

/** The Invitation email: one button that signs the invitee in. */
export function invitationEmail(input: InvitationEmailInput): InvitationEmail {
  const { inviterEmail, link, expiresAt } = input;
  const expires = expiresAt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const { offer, name, inAssociation = "", role = "" } = offerOf(input);
  const intro = `${inviterEmail} has invited you ${offer} ${name}${inAssociation}${role}.`;

  return {
    subject: `You're invited ${offer} ${name}${inAssociation}`,
    text: [
      intro,
      "",
      `Open this link to accept and sign in (it works once, and expires on ${expires}):`,
      link,
      "",
      "If you weren't expecting this, you can ignore this email. Don't forward it: whoever opens the link first is signed in as you.",
    ].join("\n"),
    html: `<div style="font-family: sans-serif; max-width: 480px">
<p>${escapeHtml(inviterEmail)} has invited you ${offer} <strong>${escapeHtml(name)}</strong>${escapeHtml(inAssociation + role)}.</p>
<p><a href="${escapeHtml(link)}" style="display: inline-block; padding: 12px 20px; background: #111; color: #fff; border-radius: 6px; text-decoration: none">Accept invitation</a></p>
<p style="color: #555; font-size: 14px">The link works once and expires on ${expires}. If you weren't expecting this, you can ignore this email. Don't forward it: whoever opens the link first is signed in as you.</p>
</div>`,
  };
}
