"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";

export interface MemberChangeResult {
  error?: string;
}

/**
 * The Organization whose Members, Invitations or Default team change, with the
 * Association whose page shows them.
 */
export interface OrganizationRef {
  id: number;
  associationId: number;
}

// 23514: the database refused to leave the Organization without an
// Organization Admin.
const LAST_ADMIN_MESSAGE =
  "An organization must keep at least one Admin. Make someone else an Admin first.";

function describe(error: { code?: string; message: string }): string {
  return error.code === "23514" ? LAST_ADMIN_MESSAGE : error.message;
}

/**
 * Makes a Member an Admin, or demotes an Admin to an ordinary Member. The
 * database checks the caller is an Admin, refuses to demote the last one,
 * and writes the change to the audit log.
 */
export async function setMemberAdmin(
  organization: OrganizationRef,
  userId: string,
  makeAdmin: boolean,
): Promise<MemberChangeResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_member_admin", {
    target_organization_id: organization.id,
    member_user_id: userId,
    make_admin: makeAdmin,
  });
  if (error) return { error: describe(error) };

  revalidatePath(`/associations/${organization.associationId}`);
  return {};
}

/**
 * Removes a Member from the Organization, ending their team entries so they
 * lose access to all its Leagues. Like demoting, the database refuses to
 * remove the last Admin.
 */
export async function removeMember(
  organization: OrganizationRef,
  userId: string,
): Promise<MemberChangeResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_member", {
    target_organization_id: organization.id,
    member_user_id: userId,
  });
  if (error) return { error: describe(error) };

  revalidatePath(`/associations/${organization.associationId}`);
  return {};
}
