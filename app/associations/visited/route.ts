import { NextResponse, type NextRequest } from "next/server";

import { ORGANIZATION_COOKIE } from "@/lib/associations/landing";

/** Longer than any address name, twice. */
const MAX_LENGTH = 200;

/**
 * Remembers the Organization visited last, for where signing in and bare
 * `/associations` and `/leagues` land next time. AppNavigation posts it when a
 * page is really open: proxy.ts sees prefetches of links too, and can't tell
 * them from visits. The server sets the cookie, because Safari soon forgets
 * one that a script sets. It grants nothing: resolveLanding checks that the
 * user can open the Organization.
 */
export async function POST(request: NextRequest) {
  const visited = await request.text();
  if (
    visited.length > MAX_LENGTH ||
    !/^[a-z0-9-]+\/[a-z0-9-]+$/.test(visited)
  ) {
    return new NextResponse(null, { status: 400 });
  }
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(ORGANIZATION_COOKIE, visited, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  return response;
}
