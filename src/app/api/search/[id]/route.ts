import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { jobView } from "@/collect/jobs";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = jobView(getDb(), Number((await params).id));
  return v ? NextResponse.json(v) : NextResponse.json({ error: "not found" }, { status: 404 });
}
