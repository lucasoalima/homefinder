import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getDb } from "@/db/client";
import { jobView } from "@/collect/jobs";
import { SearchProgress } from "@/components/SearchProgress";

export const dynamic = "force-dynamic";

export default async function SearchPage({ params }: { params: Promise<{ id: string }> }) {
  const v = jobView(getDb(), Number((await params).id));
  if (!v) notFound();
  return (
    <div className="mx-auto max-w-4xl px-4 pb-16 pt-[max(env(safe-area-inset-top),1rem)]">
      <Link href="/" className="inline-flex h-10 items-center gap-1 text-[15px] font-medium text-bay"><ArrowLeft className="h-4 w-4" aria-hidden /> Imóveis</Link>
      <h1 className="mt-2 font-display text-[30px] font-bold tracking-tight">Busca #{v.job.id}</h1>
      <div className="mt-3"><SearchProgress initial={v} /></div>
    </div>
  );
}
