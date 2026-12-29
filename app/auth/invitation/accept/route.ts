import { NextResponse, type NextRequest } from "next/server";

import {
  acceptDecision,
  inviteeSignInMethod,
  landingPath,
} from "@/lib/invitations/landing";
import { hashInvitationSecret } from "@/lib/invitations/secret";
import { leagueNames } from "@/lib/leagues/address";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Follows an Invitation link (#34). The link's GET only loads a landing
 * page, which posts here, so a mail scanner that opens links can't use it
 * up. This confirms the invitee's email, signs them in (creating the
 * account if needed) and accepts the Invitation, with no Sign-in OTP.
 * An account that has signed in before isn't signed in by the link: it
 * signs in with a Sign-in OTP first and comes back to the link.
 *
 * Anything that goes wrong sends the visitor to the normal sign-in page.
 * A different signed-in user is left alone and the Invitation isn't
 * consumed: they carry on down the usual path (create an Association).
 */
export async function POST(request: NextRequest) {
  const redirectTo = (path: string) =>
    NextResponse.redirect(new URL(path, request.url), 303);
  // Every failure lands on sign-in, so say why in the server logs.
  const fail = (step: string, error?: { message: string } | null) => {
    console.error(`Invitation accept failed at ${step}:`, error?.message);
    return redirectTo("/auth/login");
  };

  const token = String((await request.formData()).get("token") ?? "");
  if (!token) return redirectTo("/auth/login");
  const hash = hashInvitationSecret(token);

  const supabase = await createClient();
  const admin = createAdminClient();

  const { data: open, error: openError } = await admin
    .from("invitation")
    .select("email, organization_id")
    .eq("secret_hash", hash)
    .is("accepted_at", null)
    .is("cancelled_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  const { data: claims } = await supabase.auth.getClaims();
  const signedInEmail = claims?.claims.email ?? null;
  const decision = acceptDecision(open?.email ?? null, signedInEmail);

  if (decision === "sign-in") {
    return fail(
      openError ? "lookup" : "lookup (no open invitation)",
      openError,
    );
  }
  if (decision === "other-user") return redirectTo("/associations");

  // generateLink makes the account if the email has none, and gives a token
  // that signs in as it; nothing is emailed.
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: open!.email,
  });
  if (linkError || !link.user) return fail("generateLink", linkError);

  if (
    decision === "sign-invitee-in" &&
    inviteeSignInMethod(link.user.last_sign_in_at) === "sign-in-otp"
  ) {
    const back = `/auth/invitation?token=${encodeURIComponent(token)}`;
    return redirectTo(`/auth/login?next=${encodeURIComponent(back)}`);
  }

  // Accepting is atomic, so of two people opening the link at once only one
  // gets this far, and the other never gets a session.
  const { data: landing, error: acceptError } = await admin
    .rpc("accept_invitation", {
      secret_hash_in: hash,
      accepting_user: link.user.id,
    })
    .single();
  if (acceptError || !landing) return fail("accept_invitation", acceptError);

  if (decision === "sign-invitee-in") {
    // A concurrent opener's generateLink can replace this token, so if it
    // no longer verifies, the Invitation is ours but the sign-in isn't:
    // make a fresh token once more rather than leave the winner signed out.
    let token = link.properties.hashed_token;
    let { error: verifyError } = await supabase.auth.verifyOtp({
      token_hash: token,
      type: "email",
    });
    if (verifyError) {
      const retry = await admin.auth.admin.generateLink({
        type: "magiclink",
        email: open!.email,
      });
      token = retry.data.properties?.hashed_token ?? "";
      ({ error: verifyError } = await supabase.auth.verifyOtp({
        token_hash: token,
        type: "email",
      }));
    }
    if (verifyError) return fail("verifyOtp", verifyError);
  }

  // The invitee is signed in by now, and can see what they were invited to.
  const [
    { data: association, error: associationError },
    { data: organization, error: organizationError },
    { data: league, error: leagueError },
  ] = await Promise.all([
    supabase
      .from("association")
      .select("address_name")
      .eq("id", landing.landing_association_id)
      .single(),
    open!.organization_id === null
      ? { data: null, error: null }
      : supabase
          .from("organization")
          .select("address_name")
          .eq("id", open!.organization_id)
          .maybeSingle(),
    landing.landing_league_id === null
      ? { data: null, error: null }
      : supabase
          .from("league")
          .select(
            "address_name, organization(address_name, association(address_name))",
          )
          .eq("id", landing.landing_league_id)
          .maybeSingle(),
  ]);
  if (associationError || organizationError || leagueError) {
    // They are in, so this still brings them to one of their Associations.
    console.error(
      "Invitation accepted, but its address wasn't found:",
      (associationError ?? organizationError ?? leagueError)?.message,
    );
    return redirectTo("/associations");
  }

  return redirectTo(
    landingPath({
      association: association.address_name,
      organization: organization?.address_name ?? null,
      role: landing.landing_role,
      league: league && leagueNames(league),
    }),
  );
}
