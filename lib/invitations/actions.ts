"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { ROLE_LABEL, LEAGUE_ROLES, type LeagueRole } from "@/lib/access/roles";
import { invitationEmail, type InvitedTo } from "@/lib/invitations/email";
import { createInvitationSecret } from "@/lib/invitations/secret";
import { sendEmail } from "@/lib/invitations/send-email";
import { organizationPageChanged } from "@/lib/associations/organization-page";
import { associationAddress } from "@/lib/leagues/address";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export interface SendInvitationState {
  error?: string;
  sentTo?: string;
}

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Invites an email to an Organization, optionally with one Role on its
 * Default team or the team of one League it hosts. The database checks the
 * sender is an Admin and refuses an existing Member.
 */
export async function sendInvitation(
  organizationId: number,
  _prevState: SendInvitationState,
  formData: FormData,
): Promise<SendInvitationState> {
  const roleValue = String(formData.get("role") ?? "");
  const role = LEAGUE_ROLES.find((r) => r === roleValue) ?? null;
  const team = String(formData.get("team") ?? "default");
  const leagueId = role && team !== "default" ? Number(team) : null;
  if (leagueId !== null && !Number.isInteger(leagueId)) {
    return { error: "Choose a team." };
  }

  return storeAndEmail(
    formData,
    { organization: { id: organizationId, role, leagueId } },
    async (supabase) => {
      // The names only dress the email, which falls back to "an organization"
      // and "the default team" without them.
      // eslint-disable-next-line biathlon/no-unchecked-supabase-error
      const [{ data: organizationRow }, { data: league }] = await Promise.all([
        supabase
          .from("organization")
          .select("name")
          .eq("id", organizationId)
          .single(),
        leagueId === null
          ? { data: null }
          : supabase.from("league").select("name").eq("id", leagueId).single(),
      ]);
      return {
        organizationName: organizationRow?.name ?? "an organization",
        roleText: role
          ? `${article(ROLE_LABEL[role])} ${ROLE_LABEL[role]}${league ? ` on ${league.name}` : " on the default team"}`
          : null,
      };
    },
  );
}

/**
 * Invites an email to be an Association Admin, which makes nobody a Member.
 * The database checks the sender is one, and refuses someone who already is.
 */
export async function inviteAssociationAdmin(
  associationId: number,
  _prevState: SendInvitationState,
  formData: FormData,
): Promise<SendInvitationState> {
  return storeAndEmail(formData, { associationId }, async (supabase) => {
    const { data: association, error } = await supabase
      .from("association")
      .select("name")
      .eq("id", associationId)
      .single();
    if (error) throw new Error(error.message);
    return { associationName: association.name };
  });
}

/**
 * Stores an Invitation for the email in the form, to an Organization or to be
 * Association Admin, or replaces the open one,
 * and emails its link. The secret in the link is made here and only its hash
 * is stored. The browser can't send an Invitation itself: whoever picks the
 * secret can follow the link and sign in as the invitee, so only this server
 * may.
 * If the email can't be sent, the Invitation is cancelled again so no
 * unsent link sits open.
 */
async function storeAndEmail(
  formData: FormData,
  to:
    | { associationId: number }
    | {
        organization: {
          id: number;
          role: LeagueRole | null;
          leagueId: number | null;
        };
      },
  invitedTo: (supabase: SupabaseClient) => Promise<InvitedTo>,
): Promise<SendInvitationState> {
  const organization = "organization" in to ? to.organization : null;
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Email is required." };

  const supabase = await createClient();
  const inviter = await signedInInviter(supabase);
  if (!inviter) return { error: SIGN_IN_TO_INVITE };

  const { secret, hash } = createInvitationSecret();
  const { data: invitationId, error } = await createAdminClient().rpc(
    "send_invitation",
    {
      // The generated types don't know that these may be null.
      target_organization_id: (organization?.id ?? null) as number,
      invitee_role: (organization?.role ?? null) as LeagueRole,
      invitee_league_id: (organization?.leagueId ?? null) as number,
      invited_association_id:
        "associationId" in to ? to.associationId : undefined,
      invitee_email: email,
      new_secret_hash: hash,
      inviter_id: inviter.id,
    },
  );
  if (error || !invitationId) {
    return { error: error?.message ?? "Failed to send the invitation." };
  }

  const unsent = await emailLink(email, inviter.email, secret, () =>
    invitedTo(supabase),
  );
  if (unsent) {
    await supabase.rpc("cancel_invitation", { invitation_id: invitationId });
    organizationPageChanged();
    return { error: unsent };
  }

  organizationPageChanged();
  return { sentTo: email.toLowerCase() };
}

/**
 * Adds an Organization to the Association by inviting its first Admin, then
 * shows the Association's page, which it now has if this was its second one.
 */
export async function addOrganization(
  associationId: number,
  _prevState: SendInvitationState,
  formData: FormData,
): Promise<SendInvitationState> {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Enter a name for the organization." };

  const { error } = await inviteFirstAdmin(associationId, { name }, formData);
  if (error) return { error };

  // The header's switchers show it too, on every page.
  revalidatePath("/", "layout");
  const supabase = await createClient();
  const { data: association, error: associationError } = await supabase
    .from("association")
    .select("address_name")
    .eq("id", associationId)
    .single();
  // It exists by now, so don't offer to add it again.
  if (associationError) redirect("/associations");
  redirect(associationAddress(association.address_name));
}

/**
 * Sends the Invitation again for an Organization that has no Admin yet, to the
 * same email or another one. It replaces the one before it.
 */
export async function inviteFirstAdminAgain(
  associationId: number,
  organizationId: number,
  formData: FormData,
): Promise<SendInvitationState> {
  const result = await inviteFirstAdmin(
    associationId,
    { id: organizationId },
    formData,
  );
  organizationPageChanged();
  return result;
}

/**
 * Emails the Invitation first and stores it after, unlike storeAndEmail, so
 * that an email that can't be sent leaves everything as it was. The database
 * checks before the email that the rest will go through. With the inviter's own
 * email there is nothing to send: they become the Admin at once.
 */
async function inviteFirstAdmin(
  associationId: number,
  organization: { name: string } | { id: number },
  formData: FormData,
): Promise<SendInvitationState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Email is required." };

  const supabase = await createClient();
  const inviter = await signedInInviter(supabase);
  if (!inviter) return { error: SIGN_IN_TO_INVITE };

  const { secret, hash } = createInvitationSecret();
  const invite = ({ checkOnly }: { checkOnly: boolean }) =>
    createAdminClient().rpc("invite_first_admin", {
      target_association_id: associationId,
      // The generated types don't know that these may be null.
      target_organization_id: ("id" in organization
        ? organization.id
        : null) as number,
      new_organization_name: ("name" in organization
        ? organization.name
        : null) as string,
      invitee_email: email,
      new_secret_hash: hash,
      inviter_id: inviter.id,
      check_only: checkOnly,
    });

  const { data: needsEmail, error: refused } = await invite({
    checkOnly: true,
  });
  if (refused) return { error: refused.message };

  if (needsEmail) {
    const unsent = await emailLink(email, inviter.email, secret, async () => {
      const [association, named] = await Promise.all([
        supabase
          .from("association")
          .select("name")
          .eq("id", associationId)
          .single(),
        "name" in organization
          ? { data: organization, error: null }
          : supabase
              .from("organization")
              .select("name")
              .eq("id", organization.id)
              .single(),
      ]);
      if (association.error) throw new Error(association.error.message);
      if (named.error) throw new Error(named.error.message);
      return {
        firstAdminOf: named.data.name,
        associationName: association.data.name,
      };
    });
    if (unsent) return { error: unsent };
  }

  const { error } = await invite({ checkOnly: false });
  if (error) {
    return {
      error: needsEmail
        ? `${error.message}. The link in the email that was just sent won't work.`
        : error.message,
    };
  }
  return needsEmail ? { sentTo: email.toLowerCase() } : {};
}

const SIGN_IN_TO_INVITE = "Sign in to invite people.";

async function signedInInviter(
  supabase: SupabaseClient,
): Promise<{ id: string; email: string } | null> {
  const { data } = await supabase.auth.getClaims();
  const { sub, email } = data?.claims ?? {};
  return sub && email ? { id: sub, email } : null;
}

/** Emails an Invitation's link. Returns what to tell the user if that fails. */
async function emailLink(
  to: string,
  inviterEmail: string,
  secret: string,
  invitedTo: () => Promise<InvitedTo>,
): Promise<string | null> {
  try {
    const message = invitationEmail({
      ...(await invitedTo()),
      inviterEmail,
      link: `${await origin()}/auth/invitation?token=${secret}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
    await sendEmail({ to, replyTo: inviterEmail, ...message });
    return null;
  } catch (error) {
    return error instanceof Error
      ? `The email could not be sent: ${error.message}`
      : "The email could not be sent.";
  }
}

export async function cancelInvitation(
  invitationId: string,
): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_invitation", {
    invitation_id: invitationId,
  });
  if (error) return { error: error.message };

  organizationPageChanged();
  return {};
}

const article = (label: string) => (/^[AEIOU]/.test(label) ? "an" : "a");

async function origin(): Promise<string> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host?.startsWith("localhost") || host?.startsWith("127.")
      ? "http"
      : "https");
  return `${protocol}://${host}`;
}
