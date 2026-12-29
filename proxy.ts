import { updateSession } from "@/lib/supabase/proxy";
import { ASSOCIATION_COOKIE } from "@/lib/associations/landing";
import { ASKED_PATH_HEADER, readAddress } from "@/lib/leagues/address";
import { type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  // For an old address, to forward to the same page at the new one. Always
  // set, so what a visitor sends never gets through.
  const { pathname, search } = request.nextUrl;
  request.headers.set(ASKED_PATH_HEADER, pathname + search);

  const response = await updateSession(request);

  // Visiting any page of an Association remembers it, for where bare
  // /associations and /leagues land next time. Its own address forwards to one
  // of those pages. Server Components can't set cookies, so it's done here.
  const visited = readAddress(pathname);
  if (visited && !response.headers.has("location")) {
    response.cookies.set(ASSOCIATION_COOKIE, visited.association, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - _vercel (Vercel Analytics script and beacons)
     * - favicon.ico (favicon file)
     * - images - .svg, .png, .jpg, .jpeg, .gif, .webp
     * Feel free to modify this pattern to include more paths.
     */
    "/((?!_next/static|_next/image|_vercel|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
