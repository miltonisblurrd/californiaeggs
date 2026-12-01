import { NextResponse, type NextRequest } from "next/server";
import { readSession, SESSION_COOKIE, type Seat } from "@/lib/session";

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const need: Seat = path.startsWith("/laura") ? "laura" : path.startsWith("/colin") ? "colin" : "warehouse";
  const seat = readSession(request.cookies.get(SESSION_COOKIE)?.value);
  if (seat === need) return NextResponse.next();

  const url = new URL("/sign-in", request.url);
  url.searchParams.set("seat", need);
  url.searchParams.set("next", path);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/warehouse/:path*", "/laura/:path*", "/colin/friday", "/colin/cooler"],
};
