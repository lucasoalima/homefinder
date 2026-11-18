import { eq } from "drizzle-orm";
import { normalizeRawListing } from "@/domain/normalize";
import { emptyFinancialRequirements, type FinancialRequirements } from "@/domain/types";
import { createDb, runMigrations, type DB } from "./client";
import { agencies, listingChanges, listings, sources } from "./schema";
import { SOURCE_REGISTRY } from "./sources";

/**
 * DADOS DE EXEMPLO — TODOS FICTÍCIOS.
 * Ruas, empreendimentos e agências inventados (nenhum nome real de imobiliária é usado,
 * para não atribuir requisitos falsos a empresas reais). Sem fotos e sem e-mails.
 * Os textos passam pelo normalizador real, exercitando o mesmo caminho da Etapa 2.
 */
const SAMPLE_RAW = [
  { externalId: "s1", title: "[Exemplo] 1-bed apartment, Example Court, Glasthule", priceText: "€1,890 per month", addressText: "Apt 4, Example Court, Glasthule, Co. Dublin", developmentName: "Example Court", unit: "4", propertyTypeText: "Apartment", bedrooms: 1, bathrooms: 1, areaSqm: 48, furnishedText: "Furnished", description: "Bright one-bed apartment, private kitchen and bathroom. Two cats allowed with a pet deposit.", days: 1 },
  { externalId: "s2", title: "[Exemplo] Studio, Sample Lane, Dún Laoghaire", priceText: "€1,450 per month", addressText: "12 Sample Lane, Dun Laoghaire", propertyTypeText: "Studio", bedrooms: 0, bathrooms: 1, areaSqm: 32, furnishedText: "Furnished", description: "Self-contained studio with own kitchenette and shower room. Pet friendly landlord.", days: 2 },
  { externalId: "s3", title: "[Exemplo] 2-bed house, Placeholder Road, Monkstown", priceText: "€2,150 per month", addressText: "7 Placeholder Road, Monkstown", propertyTypeText: "Terraced house", bedrooms: 2, bathrooms: 1, furnishedText: "Unfurnished", description: "Quiet terraced house with small garden.", days: 5, finance: "guarantor" },
  { externalId: "s4", title: "[Exemplo] 1-bed flat, Demo Square, Blackrock", priceText: "€1,950 per month", addressText: "Flat 2B, Demo Square, Blackrock", developmentName: "Demo Square", unit: "2B", propertyTypeText: "Flat", bedrooms: 1, bathrooms: 1, description: "Modern flat close to the DART. Strictly no pets.", days: 3 },
  { externalId: "s5", title: "[Exemplo] Double room in shared house, Sallynoggin", priceText: "€950 per month", addressText: "Test Park, Sallynoggin", propertyTypeText: "House share", bedrooms: 1, description: "Double room in a friendly house share. Shared kitchen.", days: 1 },
  { externalId: "s6", title: "[Exemplo] 2-bed apartment, Mock Quarter, Cherrywood", priceText: "€2,200 per month", addressText: "Apt 31, Mock Quarter, Cherrywood", developmentName: "Mock Quarter", unit: "31", propertyTypeText: "Apartment", bedrooms: 2, bathrooms: 2, areaSqm: 74, furnishedText: "Furnished", description: "New build with concierge. Pets considered.", days: 8 },
  { externalId: "s7", title: "[Exemplo] 1-bed apartment, Sandbox Terrace, Dalkey", priceText: "Price on application", addressText: "Sandbox Terrace, Dalkey", propertyTypeText: "Apartment", bedrooms: 1, bathrooms: 1, description: "Sea views. Contact the agent for details.", days: 12 },
  { externalId: "s8", title: "[Exemplo] Studio, Specimen Hall, Stillorgan", priceText: "€380 per week", addressText: "Specimen Hall, Stillorgan", propertyTypeText: "Studio", bedrooms: 0, bathrooms: 1, furnishedText: "Fully furnished", description: "Studio with private bathroom. Students welcome.", days: 20, finance: "compatible" },
  { externalId: "s9", title: "[Exemplo] 1-bed apartment, Trial Gardens, Bray", priceText: "€1,700 per month", addressText: "Apt 9, Trial Gardens, Bray", developmentName: "Trial Gardens", unit: "9", propertyTypeText: "Apartment", bedrooms: 1, bathrooms: 1, description: "Close to Bray DART. Cats allowed, no dogs.", days: 0 },
] as const;

function sampleFinance(kind?: string): FinancialRequirements | null {
  if (!kind) return null;
  const f = emptyFinancialRequirements();
  if (kind === "guarantor") {
    f.requiresGuarantor = { status: "confirmed", value: true, evidence: "[Exemplo] 'Irish guarantor required' no anúncio" };
  }
  if (kind === "compatible") {
    f.requiresIrishEmployment = { status: "confirmed", value: false, evidence: "[Exemplo] resposta fictícia da agência" };
    f.requiresGuarantor = { status: "confirmed", value: false, evidence: "[Exemplo] resposta fictícia da agência" };
    f.acceptsBankStatements = { status: "confirmed", value: true, evidence: "[Exemplo] resposta fictícia da agência" };
  }
  return f;
}

/** Garante as fontes cadastradas (idempotente, não toca nos imóveis). */
export function ensureSources(db: DB) {
  for (const s of SOURCE_REGISTRY) {
    // Começa só com o Daft ligado; as demais entram na busca depois de validadas (tela de fontes).
    // Fotos do Daft exibidas no app por padrão (desligue em /sources se preferir só o link).
    db.insert(sources).values({ ...s, enabled: s.key === "daft", allowPhotoEmbed: s.key === "daft" }).onConflictDoUpdate({ target: sources.key, set: { name: s.name, kind: s.kind } }).run();
  }
  db.insert(sources)
    .values({ key: "sample", name: "Dados de exemplo (fictícios)", kind: "sample", accessStatus: "allowed", accessNotes: "Gerado localmente pelo seed." })
    .onConflictDoNothing()
    .run();
}

export function clearSamples(db: DB) {
  db.delete(listings).where(eq(listings.isSample, true)).run();
  db.delete(agencies).where(eq(agencies.isSample, true)).run();
}

export function seed(db: DB) {
  ensureSources(db);
  const sampleSource = db.select().from(sources).where(eq(sources.key, "sample")).get()!;

  db.delete(listings).where(eq(listings.isSample, true)).run();
  db.delete(agencies).where(eq(agencies.isSample, true)).run();
  const agency = db
    .insert(agencies)
    .values({ name: "Agência Exemplo (fictícia)", isSample: true, emailVerified: false })
    .returning()
    .get();

  const base = Date.now();
  for (const raw of SAMPLE_RAW) {
    const n = normalizeRawListing({ ...raw, sourceKey: "sample", url: `https://example.invalid/listing/${raw.externalId}` });
    const seenAt = new Date(base - raw.days * 86_400_000).toISOString();
    const isShare = n.propertyType === "house_share" || n.propertyType === "room";
    const row = db
      .insert(listings)
      .values({
        ...n,
        photoUrls: undefined,
        isSample: true,
        sourceId: sampleSource.id,
        agencyId: agency.id,
        city: "Dublin",
        sharedFacilities: isShare ? true : /private kitchen|own kitchenette|self-contained/i.test(n.description ?? "") ? false : null,
        availabilityStatus: "available",
        financialRequirements: sampleFinance("finance" in raw ? raw.finance : undefined),
        firstSeenAt: seenAt,
        lastCheckedAt: new Date(base).toISOString(),
      } as never)
      .returning({ id: listings.id })
      .get();
    db.insert(listingChanges).values({ listingId: row.id, kind: "new", changedAt: seenAt }).run();
  }
  return SAMPLE_RAW.length;
}

if (process.argv[1]?.endsWith("seed.ts")) {
  const db = createDb(process.env.DATABASE_PATH ?? "./data/app.db");
  runMigrations(db);
  if (process.argv.includes("--clear")) {
    clearSamples(db);
    console.log(JSON.stringify({ level: "info", msg: "sample listings removed" }));
    process.exit(0);
  }
  const n = seed(db);
  console.log(JSON.stringify({ level: "info", msg: "seed complete", sampleListings: n, sources: SOURCE_REGISTRY.length }));
}
