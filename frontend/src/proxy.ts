import { type NextRequest, NextResponse } from "next/server";

// A bare "/" without a login cookie is a visitor: show them the landing (app/welcome) at the same address.
// Decided here, before rendering, so the page never draws the feed's header first and swaps it (Bek,
// 2026-12-06). Any feed choice in the address (category, q, view; even empty) keeps the feed.
export function proxy(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const feedChosen = ["category", "q", "view"].some((key) => searchParams.has(key));
  if (feedChosen || request.cookies.has("ph_session")) return NextResponse.next();
  const welcome = request.nextUrl.clone();
  welcome.pathname = "/welcome";
  return NextResponse.rewrite(welcome);
}

export const config = { matcher: "/" };
