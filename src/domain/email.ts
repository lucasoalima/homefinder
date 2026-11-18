import type { Agency, Listing } from "@/db/schema";
import { parseFinancialRequirements } from "./financial";
import type { FinancialRequirements } from "./types";

export interface Sender { name: string; phone?: string | null }

export interface EnquiryDraft {
  subject: string;
  body: string;
  /** Perguntas omitidas porque o anúncio já respondeu (mostradas na revisão). */
  skipped: string[];
}

const FIN_QUESTIONS: { key: keyof FinancialRequirements; q: string }[] = [
  { key: "requiresIrishEmployment", q: "Is it possible to rent without current employment in Ireland?" },
  { key: "acceptsBankStatements", q: "Would you accept bank statements showing our savings instead of payslips?" },
  { key: "minMonthlyIncome", q: "Is there a minimum monthly income requirement?" },
  { key: "requiresGuarantor", q: "Is a guarantor required, or is there an application route without one?" },
  { key: "acceptsForeignDocuments", q: "Can we use documents issued in Brazil (e.g. bank statements and references)?" },
  { key: "ppsOrIrpAtApplication", q: "Are a PPS number and IRP required at the application stage, or can they be provided after we arrive?" },
];

const eurText = (n: number) => `€${n.toLocaleString("en-IE")}`;

export function propertyLabel(l: Pick<Listing, "developmentName" | "unit" | "addressLine" | "title">) {
  const dev = l.developmentName?.trim();
  const unit = l.unit?.trim();
  const addr = l.addressLine?.trim();
  if (dev && unit) return `${/^(apt|apartment|unit|flat|no)/i.test(unit) ? unit : `Unit ${unit}`}, ${dev}`;
  return dev ?? addr ?? l.title.replace(/^\[[^\]]+\]\s*/, "");
}

function describe(l: Listing): string {
  const lines = [`- ${propertyLabel(l)}`];
  if (l.addressLine && !propertyLabel(l).includes(l.addressLine)) lines.push(`  Address: ${l.addressLine}${l.eircode ? `, ${l.eircode}` : ""}`);
  else if (!l.addressLine && l.neighbourhood && !propertyLabel(l).includes(l.neighbourhood)) lines.push(`  Area: ${l.neighbourhood}`);
  const facts: string[] = [];
  if (l.bedrooms === 0 || l.propertyType === "studio") facts.push("studio");
  else if (l.bedrooms) facts.push(`${l.bedrooms}-bedroom ${l.propertyType === "house" ? "house" : "apartment"}`);
  if (l.priceMonthly !== null) facts.push(`advertised at ${eurText(l.priceMonthly)} per month`);
  if (l.furnished === true) facts.push("furnished");
  if (facts.length) lines.push(`  ${facts[0][0].toUpperCase()}${facts.join(", ").slice(1)}`);
  if (l.canonicalUrl && !l.canonicalUrl.includes("example.invalid")) lines.push(`  Listing: ${l.canonicalUrl}`);
  return lines.join("\n");
}

function confirmed(reqs: (FinancialRequirements | null)[], key: keyof FinancialRequirements) {
  return reqs.length > 0 && reqs.every((r) => r?.[key].status === "confirmed");
}

/**
 * Monta o e-mail em inglês. Regras: só fatos que estão no anúncio ou no perfil do casal; perguntas
 * financeiras sempre incluídas, exceto as já confirmadas pelo anúncio; sem anexos, sem valor das economias.
 */
export function buildEnquiry(items: Listing[], agency: Pick<Agency, "name"> | null, sender: Sender, household: { arrivalDate: string; desiredMoveIn: string }): EnquiryDraft {
  if (!items.length) throw new Error("Nenhum imóvel selecionado");
  const many = items.length > 1;
  const reqs = items.map((l) => parseFinancialRequirements(l.financialRequirements));
  const skipped: string[] = [];
  const arrival = new Date(household.arrivalDate + "T12:00:00Z").toLocaleDateString("en-IE", { day: "numeric", month: "long", year: "numeric" });
  const moveIn = new Date(household.desiredMoveIn + "T12:00:00Z").toLocaleDateString("en-IE", { day: "numeric", month: "long", year: "numeric" });

  const subject = `Rental Enquiry – ${many ? `${items.length} properties` : propertyLabel(items[0])} – February 2027`;

  const financial = FIN_QUESTIONS.filter((f) => {
    if (confirmed(reqs, f.key)) { skipped.push(f.q); return false; }
    return true;
  }).map((f) => f.q);

  const other: string[] = [];
  const pets = items.map((l) => l.petPolicy);
  if (pets.every((p) => p === "two_cats_allowed")) skipped.push("Are two cats allowed? (o anúncio já permite dois gatos)");
  else if (pets.some((p) => p === "pet_friendly_unconfirmed")) other.push("The listing mentions that pets may be considered — would two cats be accepted?");
  else other.push("We have two cats. Would they be allowed?");

  const prices = items.filter((l) => l.priceMonthly !== null);
  other.push(prices.length === items.length
    ? (many ? "Are the advertised rents still current?" : `Is the advertised rent of ${eurText(items[0].priceMonthly!)} per month still current?`)
    : "What is the current monthly rent?");
  if (items.every((l) => l.deposit !== null)) skipped.push("What deposit is required? (depósito informado no anúncio)");
  else other.push("What deposit is required?");
  other.push("Are there any additional fees (e.g. service charges, bills or administration fees)?");
  other.push(`Will ${many ? "these properties" : "the property"} be available around ${moveIn}?`);
  other.push("Is it possible to start the application remotely before we arrive in Ireland?");
  if (items.every((l) => l.furnished !== null)) skipped.push("Is the property furnished? (informado no anúncio)");
  else other.push(`Is ${many ? "each property" : "the property"} furnished?`);
  if (items.every((l) => /parking/i.test(`${l.description ?? ""}`))) skipped.push("Is parking available? (mencionado no anúncio)");
  else other.push("Is parking available?");

  const numbered = (qs: string[], start = 1) => qs.map((q, i) => `${start + i}. ${q}`).join("\n");
  const greeting = agency?.name ? `Dear ${agency.name} team,` : "Hello,";

  const body = [
    greeting,
    "",
    `My name is ${sender.name}. My wife and I are a Brazilian couple planning to arrive in Ireland on ${arrival} to study in the Dún Laoghaire area, and we are interested in ${many ? "the following properties" : "the following property"}:`,
    "",
    items.map(describe).join("\n\n"),
    "",
    `We would like to move in around ${moveIn}.`,
    "",
    "To be transparent about our situation: we do not yet have employment in Ireland, and we do not have a guarantor in Ireland or in Brazil. We can provide bank statements showing our savings, together with Brazilian documentation. With that in mind, could you please clarify:",
    "",
    numbered(financial),
    "",
    "We would also like to ask:",
    "",
    numbered(other, financial.length + 1),
    "",
    "Thank you very much for your time. We look forward to hearing from you.",
    "",
    "Kind regards,",
    sender.name + (sender.phone ? `\n${sender.phone}` : ""),
  ].join("\n");

  return { subject, body, skipped };
}

/** mailto com assunto e corpo. Clientes de e-mail costumam truncar URLs muito longas (~2000 caracteres). */
export function mailtoUrl(to: string | null, subject: string, body: string) {
  const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, "%20");
  return `mailto:${to ?? ""}?subject=${enc(subject)}&body=${enc(body)}`;
}

export const isValidEmail = (s: string) => /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i.test(s.trim());
