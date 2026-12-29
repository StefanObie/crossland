import type { LeagueRole } from "@/lib/access/roles";
import { landingAddress } from "@/lib/associations/landing";
import {
  leagueAddress,
  type LeagueNames,
  type LeagueScreenAddress,
} from "@/lib/leagues/address";

const SCREEN: Partial<Record<LeagueRole, LeagueScreenAddress>> = {
  caller: "call-room",
  timekeeper: "timer",
  placer: "position",
};

/**
 * Where an invitee lands once their Invitation is accepted: the League
 * screen for their Role (Caller, Timekeeper, Placer), the League page
 * (Official), or the Organization's page (Default team, no Role, or a League
 * that has since gone, which comes back with no league). An Invitation to be
 * Association Admin names no Organization, and lands on the Association's.
 */
export function landingPath(landing: {
  association: string;
  organization: string | null;
  role: LeagueRole | null;
  league: LeagueNames | null;
}): string {
  const { association, organization, role, league } = landing;
  if (role !== null && league !== null) {
    const screen = SCREEN[role];
    return screen ? leagueAddress(league, screen) : leagueAddress(league);
  }
  return landingAddress({ association, organization });
}

export type AcceptDecision =
  | "sign-in"
  | "other-user"
  | "signed-in-invitee"
  | "sign-invitee-in";

/**
 * What following an Invitation link does, given the email of its open
 * Invitation (null if the link can't be used) and of whoever is signed in.
 * A different signed-in user is never touched and nothing is consumed.
 */
export function acceptDecision(
  invitationEmail: string | null,
  signedInEmail: string | null,
): AcceptDecision {
  if (invitationEmail === null) return "sign-in";
  if (signedInEmail === null) return "sign-invitee-in";
  return signedInEmail.toLowerCase() === invitationEmail.toLowerCase()
    ? "signed-in-invitee"
    : "other-user";
}

export type InviteeSignInMethod = "link" | "sign-in-otp";

/**
 * How a signed-out invitee gets signed in, given when their account last
 * signed in (null or missing if it never has). The link is a bearer
 * credential, so it signs in only an account that has never been used. One
 * that has signs in with a Sign-in OTP first, so a leaked link can't hand
 * over an account with data of its own.
 */
export function inviteeSignInMethod(
  lastSignInAt: string | null | undefined,
): InviteeSignInMethod {
  return lastSignInAt ? "sign-in-otp" : "link";
}
