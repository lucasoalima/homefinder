import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { exchangeCode, gmailConfig } from "@/email/gmail";
import { log } from "@/lib/log";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const cfg = gmailConfig();
  const jar = await cookies();
  const expected = jar.get("gmail_oauth_state")?.value;
  jar.delete("gmail_oauth_state");
  const back = (q: string) => NextResponse.redirect(new URL(`/settings?${q}`, req.url));
  if (!cfg) return back("error=gmail_not_configured");
  if (url.searchParams.get("error")) return back(`error=${encodeURIComponent(url.searchParams.get("error")!)}`);
  if (!expected || url.searchParams.get("state") !== expected) return back("error=invalid_state");
  try {
    await exchangeCode(getDb(), cfg, url.searchParams.get("code") ?? "");
    log("info", "gmail connected");
    return back("connected=1");
  } catch (e) {
    log("warn", "gmail oauth failed", { message: e instanceof Error ? e.message : String(e) });
    return back(`error=${encodeURIComponent(e instanceof Error ? e.message : "oauth")}`);
  }
}
