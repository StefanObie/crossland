"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { ROLE_LABEL, LEAGUE_ROLES, type LeagueRole } from "@/lib/access/roles";
import { invitationEmail, type InvitedTo } from "@/lib/invitations/email";
import { createInvitationSecret } from "@/lib/invitations/secret";
import { sendEmail } from "@/lib/invitations/send-email";
import type { OrganizationRef } from "@/lib/members/actions";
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
  organization: OrganizationRef,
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
    organization.associationId,
    { id: organization.id, role, leagueId },
    async (supabase) => {
      // The names only dress the email, which falls back to "an organization"
      // and "the default team" without them.
      // eslint-disable-next-line biathlon/no-unchecked-supabase-error
      const [{ data: organizationRow }, { data: league }] = await Promise.all([
        supabase
          .from("organization")
          .select("name")
          .eq("id", organization.id)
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
  return storeAndEmail(formData, associationId, null, async (supabase) => {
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
 * Stores an Invitation for the email in the form, to the Organization or, with
 * none, to be Association Admin, or replaces the open one,
 * and emails its link. The secret in the link is made here and only its hash
 * is stored. The browser can't send an Invitation itself: whoever picks the
 * secret can follow the link and sign in as the invitee, so only this server
 * may.
 * If the email can't be sent, the Invitation is cancelled again so no
 * unsent link sits open.
 */
async function storeAndEmail(
  formData: FormData,
  associationId: number,
  organization: {
    id: number;
    role: LeagueRole | null;
    leagueId: number | null;
  } | null,
  invitedTo: (supabase: SupabaseClient) => Promise<InvitedTo>,
): Promise<SendInvitationState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Email is required." };

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const inviterId = claims?.claims.sub;
  const inviterEmail = claims?.claims.email;
  if (!inviterId || !inviterEmail)
    return { error: "Sign in to invite people." };

  const { secret, hash } = createInvitationSecret();
  const { data: invitationId, error } = await createAdminClient().rpc(
    "send_invitation",
    {
      // The generated types don't know that these may be null.
      target_organization_id: (organization?.id ?? null) as number,
      invitee_role: (organization?.role ?? null) as LeagueRole,
      invitee_league_id: (organization?.leagueId ?? null) as number,
      invited_association_id: organization ? undefined : associationId,
      invitee_email: email,
      new_secret_hash: hash,
      inviter_id: inviterId,
    },
  );
  if (error || !invitationId) {
    return { error: error?.message ?? "Failed to send the invitation." };
  }

  try {
    const message = invitationEmail({
      ...(await invitedTo(supabase)),
      inviterEmail,
      link: `${await origin()}/auth/invitation?token=${secret}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });
    await sendEmail({ to: email, replyTo: inviterEmail, ...message });
  } catch (sendError) {
    await supabase.rpc("cancel_invitation", { invitation_id: invitationId });
    revalidatePath(`/associations/${associationId}`);
    return {
      error:
        sendError instanceof Error
          ? `The email could not be sent: ${sendError.message}`
          : "The email could not be sent.",
    };
  }

  revalidatePath(`/associations/${associationId}`);
  return { sentTo: email.toLowerCase() };
}

export async function cancelInvitation(
  associationId: number,
  invitationId: string,
): Promise<{ error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_invitation", {
    invitation_id: invitationId,
  });
  if (error) return { error: error.message };

  revalidatePath(`/associations/${associationId}`);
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
