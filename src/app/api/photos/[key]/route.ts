import { readPhoto } from "@/photos/store";

export const dynamic = "force-dynamic";

/** Serve a cópia local de uma foto (data/photos). */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const p = readPhoto((await params).key);
  if (!p) return new Response("Foto não encontrada", { status: 404 });
  return new Response(new Uint8Array(p.data), { headers: { "Content-Type": p.type, "Cache-Control": "public, max-age=31536000, immutable" } });
}
