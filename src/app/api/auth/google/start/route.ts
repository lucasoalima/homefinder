import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { authUrl, gmailConfig } from "@/email/gmail";

export async function GET(req: Request) {
  const cfg = gmailConfig();
  if (!cfg) return NextResponse.redirect(new URL("/settings?error=gmail_not_configured", req.url));
  const state = randomBytes(16).toString("hex");
  (await cookies()).set("gmail_oauth_state", state, { httpOnly: true, sameSite: "lax", maxAge: 600, path: "/" });
  return NextResponse.redirect(authUrl(cfg, state));
}
