import { sqliteTable, text, integer, real, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

/**
 * Esquema relacional do MVP. Tipos simples (texto/inteiro/real) para manter
 * a migração para PostgreSQL direta (drizzle-orm/pg-core tem equivalentes 1:1).
 */

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

export const sources = sqliteTable("sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["student", "portal", "aggregator", "agency", "sample"] }).notNull(),
  baseUrl: text("base_url"),
  /** unknown = ainda não auditada; allowed = coleta automática permitida;
   *  official_api = só via API oficial; limited = coleta automática não permitida (consulta manual). */
  accessStatus: text("access_status", { enum: ["unknown", "allowed", "official_api", "limited"] })
    .notNull()
    .default("unknown"),
  accessNotes: text("access_notes"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  /** Exibir fotos da fonte dentro do app. Desligado até você confirmar que a fonte permite. */
  allowPhotoEmbed: integer("allow_photo_embed", { mode: "boolean" }).notNull().default(false),
  lastRunAt: text("last_run_at"),
  lastRunStatus: text("last_run_status"),
});

export const agencies = sqliteTable("agencies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  website: text("website"),
  email: text("email"),
  /** Só e-mails conferidos em fonte oficial podem ser usados para envio. */
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  phone: text("phone"),
  contactFormUrl: text("contact_form_url"),
  isSample: integer("is_sample", { mode: "boolean" }).notNull().default(false),
});

export const listings = sqliteTable(
  "listings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    isSample: integer("is_sample", { mode: "boolean" }).notNull().default(false),
    sourceId: integer("source_id").references(() => sources.id),
    agencyId: integer("agency_id").references(() => agencies.id),
    externalId: text("external_id"),
    canonicalUrl: text("canonical_url"),
    title: text("title").notNull(),
    developmentName: text("development_name"),
    unit: text("unit"),
    addressLine: text("address_line"),
    neighbourhood: text("neighbourhood"),
    city: text("city"),
    eircode: text("eircode"),
    lat: real("lat"),
    lng: real("lng"),
    geoStatus: text("geo_status", { enum: ["unverified", "approximate", "verified"] }).notNull().default("unverified"),
    /** Minutos até a escola SÓ quando calculados por um provedor de rotas real. Nunca estimados. */
    commuteMinutes: integer("commute_minutes"),
    commuteProvider: text("commute_provider"),
    /** Ex.: "Caminhada 6 min → DART 4 min → Caminhada 5 min". */
    commuteSummary: text("commute_summary"),
    commuteCheckedAt: text("commute_checked_at"),
    /** Origem das coordenadas: "source" (veio do anúncio) ou o provedor de geocodificação. */
    geoSource: text("geo_source"),
    nearestRailName: text("nearest_rail_name"),
    nearestRailMeters: integer("nearest_rail_meters"),
    busStopsWithin400m: integer("bus_stops_within_400m"),
    propertyType: text("property_type", {
      enum: ["apartment", "studio", "house", "flat", "room", "house_share", "host_family", "unknown"],
    }).notNull(),
    sharedFacilities: integer("shared_facilities", { mode: "boolean" }),
    bedrooms: integer("bedrooms"),
    bathrooms: integer("bathrooms"),
    areaSqm: real("area_sqm"),
    /** Preço mensal em euros (inteiro). Null = não informado. */
    priceMonthly: integer("price_monthly"),
    currency: text("currency").notNull().default("EUR"),
    priceRaw: text("price_raw"),
    deposit: integer("deposit"),
    furnished: integer("furnished", { mode: "boolean" }),
    availableFrom: text("available_from"),
    availabilityStatus: text("availability_status", {
      enum: ["available", "let_agreed", "removed", "unknown"],
    }).notNull().default("unknown"),
    petPolicy: text("pet_policy", {
      enum: ["two_cats_allowed", "pet_friendly_unconfirmed", "not_stated", "prohibited"],
    }).notNull().default("not_stated"),
    petEvidence: text("pet_evidence"),
    /** JSON: ver FinancialRequirements em src/domain/types.ts */
    financialRequirements: text("financial_requirements", { mode: "json" }),
    description: text("description"),
    publishedAt: text("published_at"),
    firstSeenAt: text("first_seen_at").notNull().default(now),
    lastCheckedAt: text("last_checked_at").notNull().default(now),
    /** Mesmo imóvel já existente em outra fonte (união automática só com alta confiança). */
    duplicateOfId: integer("duplicate_of_id"),
    /** Possível duplicata — aguarda revisão manual. */
    possibleDuplicateOfId: integer("possible_duplicate_of_id"),
    /** Execuções seguidas em que o anúncio não apareceu na busca da fonte. */
    missedRuns: integer("missed_runs").notNull().default(0),
    userStatus: text("user_status", { enum: ["none", "favorite", "discarded"] }).notNull().default("none"),
    contactStatus: text("contact_status", {
      enum: [
        "not_contacted", "draft_ready", "email_sent", "awaiting_reply", "reply_received",
        "more_info_needed", "application_possible", "application_unviable", "viewing_scheduled", "discarded",
      ],
    }).notNull().default("not_contacted"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (t) => [
    uniqueIndex("listings_source_external_idx").on(t.sourceId, t.externalId),
    index("listings_price_idx").on(t.priceMonthly),
    index("listings_neighbourhood_idx").on(t.neighbourhood),
  ],
);

export const photos = sqliteTable("photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  listingId: integer("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  sourcePageUrl: text("source_page_url"),
  room: text("room", { enum: ["living", "kitchen", "bathroom", "bedroom", "exterior", "other", "unknown"] })
    .notNull()
    .default("unknown"),
  isIllustrative: integer("is_illustrative", { mode: "boolean" }).notNull().default(false),
  isModelUnit: integer("is_model_unit", { mode: "boolean" }).notNull().default(false),
  /** false => mostrar placeholder + link para a galeria original. */
  embedAllowed: integer("embed_allowed", { mode: "boolean" }).notNull().default(false),
  position: integer("position").notNull().default(0),
});

export const listingChanges = sqliteTable("listing_changes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  listingId: integer("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["new", "price", "availability", "policy", "removed", "other"] }).notNull(),
  field: text("field"),
  oldValue: text("old_value"),
  newValue: text("new_value"),
  changedAt: text("changed_at").notNull().default(now),
});

export const contactEvents = sqliteTable("contact_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  listingId: integer("listing_id").references(() => listings.id, { onDelete: "cascade" }),
  agencyId: integer("agency_id").references(() => agencies.id),
  status: text("status").notNull(),
  note: text("note"),
  createdAt: text("created_at").notNull().default(now),
});

export const sourceRuns = sqliteTable("source_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sourceId: integer("source_id").notNull().references(() => sources.id),
  startedAt: text("started_at").notNull().default(now),
  finishedAt: text("finished_at"),
  status: text("status", { enum: ["running", "ok", "partial", "blocked", "failed", "skipped"] }).notNull(),
  found: integer("found").notNull().default(0),
  created: integer("created").notNull().default(0),
  updated: integer("updated").notNull().default(0),
  unchanged: integer("unchanged").notNull().default(0),
  creditsUsed: integer("credits_used").notNull().default(0),
  message: text("message"),
  errors: text("errors", { mode: "json" }).$type<string[]>(),
});

export const emailDrafts = sqliteTable("email_drafts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agencyId: integer("agency_id").references(() => agencies.id),
  listingIds: text("listing_ids", { mode: "json" }).$type<number[]>().notNull(),
  toAddress: text("to_address"),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  /** draft → sending → sent | failed. "sending" trava reenvios simultâneos. */
  status: text("status", { enum: ["draft", "sending", "sent", "failed", "mailto_opened"] }).notNull().default("draft"),
  channel: text("channel", { enum: ["gmail", "mailto"] }),
  gmailMessageId: text("gmail_message_id"),
  error: text("error"),
  createdAt: text("created_at").notNull().default(now),
  updatedAt: text("updated_at").notNull().default(now),
  sentAt: text("sent_at"),
});

export const photoAssessments = sqliteTable("photo_assessments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  listingId: integer("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  /** Notas 0–10 por critério + overall. */
  scores: text("scores", { mode: "json" }).$type<Record<string, number | null>>().notNull(),
  notes: text("notes"),
  looksPromotional: integer("looks_promotional", { mode: "boolean" }).notNull().default(false),
  photoCount: integer("photo_count").notNull(),
  createdAt: text("created_at").notNull().default(now),
});

export const replyMessages = sqliteTable("reply_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  listingId: integer("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
  agencyId: integer("agency_id").references(() => agencies.id),
  source: text("source", { enum: ["manual", "gmail"] }).notNull().default("manual"),
  /** Texto original preservado como evidência. */
  body: text("body").notNull(),
  extracted: text("extracted", { mode: "json" }).$type<Record<string, unknown>>(),
  extractionError: text("extraction_error"),
  appliedAt: text("applied_at"),
  receivedAt: text("received_at").notNull().default(now),
});

export const searchJobs = sqliteTable("search_jobs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  status: text("status", { enum: ["running", "done", "failed"] }).notNull().default("running"),
  startedAt: text("started_at").notNull().default(now),
  finishedAt: text("finished_at"),
  message: text("message"),
});

export const searchJobSources = sqliteTable("search_job_sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  jobId: integer("job_id").notNull().references(() => searchJobs.id, { onDelete: "cascade" }),
  sourceKey: text("source_key").notNull(),
  status: text("status", { enum: ["queued", "running", "ok", "partial", "blocked", "failed", "skipped"] }).notNull().default("queued"),
  phase: text("phase"),
  found: integer("found").notNull().default(0),
  created: integer("created").notNull().default(0),
  updated: integer("updated").notNull().default(0),
  detailsDone: integer("details_done").notNull().default(0),
  detailsTotal: integer("details_total").notNull().default(0),
  method: text("method"),
  message: text("message"),
  startedAt: text("started_at"),
  finishedAt: text("finished_at"),
});

export const appState = sqliteTable("app_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export type Listing = typeof listings.$inferSelect;
export type NewListing = typeof listings.$inferInsert;
export type Photo = typeof photos.$inferSelect;
export type Agency = typeof agencies.$inferSelect;
export type Source = typeof sources.$inferSelect;
export type SourceRun = typeof sourceRuns.$inferSelect;
export type EmailDraft = typeof emailDrafts.$inferSelect;
export type PhotoAssessment = typeof photoAssessments.$inferSelect;
export type ReplyMessage = typeof replyMessages.$inferSelect;
export type SearchJob = typeof searchJobs.$inferSelect;
export type SearchJobSource = typeof searchJobSources.$inferSelect;
