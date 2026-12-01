import { z } from "zod";
import { logActivity } from "./activity";
import { daysUntil, formatISODate, parseISODate } from "./dates";
import { listActiveItems, updateItemRecord } from "./items";
import { matchExistingItem } from "./match-item";
import { getProposalByGmailId, insertProposal } from "./proposals";
import { INSURANCE_TYPES, type InsuranceType, type RenewalItem } from "./types";

// The monthly insurance scan: an email lists what changed, a scheduled task posts that
// JSON to /api/import. A change we can place with certainty updates the item; anything
// else becomes a draft in טיוטות. Nothing is ever deleted.

const text = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => String(value ?? "").trim());

const changeSchema = z.object({
  id: z.string().trim().min(1).max(200),
  name: z.string().trim().min(1).max(200),
  category: text,
  company: text,
  policyNumber: text,
  insured: text,
  premiumAnnual: z.number().positive().nullish(),
  startDate: text,
  endDate: text,
  attention: text,
  notes: text,
});

export const importSchema = z.object({
  source: z.string().trim().min(1).max(300),
  changes: z.array(changeSchema).max(100),
});

type Change = z.infer<typeof changeSchema>;

type Snapshot = Pick<RenewalItem, "renewal_date" | "start_date" | "amount">;

export type ImportResult = { id: string; name: string } & (
  | { kind: "updated"; itemId: string; itemName: string; before: Snapshot; after: Snapshot; keptDates: boolean }
  | { kind: "draft"; proposalId: string }
  | { kind: "duplicate"; proposalId: string }
);

/** Everything under this line in an item's notes is rewritten by each import; above it is yours. */
const NOTES_MARK = "— מהסריקה החודשית —";

/** An end date this many days before the stored one belongs to a cycle that was already renewed. */
const OLD_CYCLE_DAYS = 300;

function isoDate(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && formatISODate(parseISODate(value)) === value ? value : null;
}

/** Free text such as "לא ידוע" is not a policy number and must not be used for matching. */
function realPolicyNumber(value: string): string | null {
  return /\d{5,}/.test(value) ? value : null;
}

function mentions(haystack: string | null, number: string): boolean {
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![0-9A-Za-z])${escaped}(?![0-9A-Za-z])`).test(haystack ?? "");
}

function hasSomeNumber(item: RenewalItem): boolean {
  return Boolean(realPolicyNumber(item.policy_number ?? "")) || /פוליסה \d{5,}/.test(item.notes ?? "");
}

/**
 * Policy number first. Otherwise name / company, but only within the same insurance type,
 * never against a different policy number, and only when exactly one item fits.
 */
function findItem(change: Change, type: InsuranceType): RenewalItem | null {
  const insurance = listActiveItems().filter((item) => item.category === "insurance");
  const number = realPolicyNumber(change.policyNumber);
  if (number) {
    const same = insurance.filter((item) => mentions(item.policy_number, number) || mentions(item.notes, number));
    if (same.length > 0) {
      const narrowed = same.length > 1 ? same.filter((item) => item.subcategory === type) : same;
      return narrowed.length === 1 ? narrowed[0] : null;
    }
  }
  const alike = insurance.filter(
    (item) =>
      (!item.subcategory || item.subcategory === type) &&
      !(number && hasSomeNumber(item)) &&
      matchExistingItem({ name: change.name, provider: change.company }, [item]),
  );
  return alike.length === 1 ? alike[0] : null;
}

function noteLines(change: Change): string {
  return [
    change.notes,
    change.policyNumber ? `פוליסה ${change.policyNumber}` : "",
    change.insured ? `מבוטח: ${change.insured}` : "",
    change.attention === "yes" ? "דורש החלטה" : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function mergeNotes(existing: string | null, imported: string): string | null {
  if (!imported) return existing;
  const own = (existing ?? "").split(NOTES_MARK)[0].trimEnd();
  return [own, `${NOTES_MARK}\n${imported}`].filter(Boolean).join("\n\n");
}

/** The email quotes a yearly premium; the item stores the amount per cycle. */
function perCycle(yearly: number, item: RenewalItem): number {
  const months =
    item.cadence === "monthly" ? 1 : item.cadence === "custom" && item.cadence_months ? item.cadence_months : 12;
  return Math.round(((yearly * months) / 12) * 100) / 100;
}

function updateItem(item: RenewalItem, change: Change, type: InsuranceType): ImportResult {
  const endDate = isoDate(change.endDate);
  const keptDates = Boolean(endDate && daysUntil(item.renewal_date, parseISODate(endDate)) >= OLD_CYCLE_DAYS);
  const premium = keptDates ? null : (change.premiumAnnual ?? null);
  const after: Snapshot = {
    renewal_date: (!keptDates && endDate) || item.renewal_date,
    start_date: (!keptDates && isoDate(change.startDate)) || item.start_date,
    amount: premium == null ? item.amount : perCycle(premium, item),
  };
  updateItemRecord(item.id, {
    ...item,
    ...after,
    currency: premium == null ? item.currency : "ILS",
    auto_renew: item.auto_renew === 1,
    // Fill what is empty, never overwrite what was typed.
    subcategory: item.subcategory ?? type,
    policy_number: item.policy_number || realPolicyNumber(change.policyNumber),
    insured: item.insured || change.insured || null,
    // The import only raises the flag; clearing it is a button in the app.
    attention: item.attention === 1 || change.attention === "yes",
    notes: mergeNotes(item.notes, noteLines(change)),
  });
  logActivity(
    "import",
    `״${item.name}״ עודכן. תאריך ${item.renewal_date} ← ${after.renewal_date}, סכום ${item.amount ?? "—"} ← ${after.amount ?? "—"}`,
    { itemId: item.id },
  );
  return {
    id: change.id,
    name: change.name,
    kind: "updated",
    itemId: item.id,
    itemName: item.name,
    before: { renewal_date: item.renewal_date, start_date: item.start_date, amount: item.amount },
    after,
    keptDates,
  };
}

function draftChange(change: Change, source: string): ImportResult {
  const gmailId = `import-${change.id}`;
  const seen = getProposalByGmailId(gmailId);
  if (seen) return { id: change.id, name: change.name, kind: "duplicate", proposalId: seen.id };

  const notes = noteLines(change) || null;
  const proposal = insertProposal({
    gmailId,
    source: "forward",
    fromEmail: null,
    fromName: null,
    subject: source,
    snippet: notes?.slice(0, 280) ?? null,
    receivedAt: new Date().toISOString(),
    name: change.name,
    category: "insurance",
    provider: change.company || null,
    renewalDate: isoDate(change.endDate),
    amount: change.premiumAnnual ?? null,
    currency: "ILS",
    verdict: "add",
    matchedItemId: null,
    notes,
    files: [],
  });
  logActivity("import", `טיוטה חדשה: ״${change.name}״`, { proposalId: proposal.id });
  return { id: change.id, name: change.name, kind: "draft", proposalId: proposal.id };
}

export function runImport({ source, changes }: z.infer<typeof importSchema>) {
  const results = changes.map((change) => {
    const type = INSURANCE_TYPES.find((value) => value === change.category) ?? "other";
    const item = findItem(change, type);
    return item ? updateItem(item, change, type) : draftChange(change, source);
  });
  const count = (kind: ImportResult["kind"]) => results.filter((result) => result.kind === kind).length;
  return { counts: { updated: count("updated"), draft: count("draft"), duplicate: count("duplicate") }, results };
}
