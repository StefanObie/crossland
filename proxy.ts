import { updateSession } from "@/lib/supabase/proxy";
import { ASKED_PATH_HEADER } from "@/lib/leagues/address";
import { type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  // For an old address, to forward to the same page at the new one. Always
  // set, so what a visitor sends never gets through.
  const { pathname, search } = request.nextUrl;
  request.headers.set(ASKED_PATH_HEADER, pathname + search);

  return updateSession(request);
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
