import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  affiliateInput,
  analyticsInput,
  assetInput,
  expenseInput,
  followerInput,
  ideaInput,
  platformInput,
  publishingInput,
  PUBLISH_CHECKLIST,
  revenueInput,
  slotInput,
  sponsorshipInput,
  videoInput,
} from "@/shared/studio/model";

/**
 * The generic CRUD resources of the studio: one entry per table that the API exposes as
 * /api/studio/<resource> (list, create) and /api/studio/<resource>/<id> (read, update, delete).
 * Each entry turns validated input into Prisma data; anything with its own rules (prompts with versions,
 * videos with folder sync) also has a module of its own.
 */

type Delegate = {
  findMany: (args: unknown) => Promise<unknown[]>;
  findUnique: (args: unknown) => Promise<unknown | null>;
  create: (args: unknown) => Promise<unknown>;
  update: (args: unknown) => Promise<unknown>;
  delete: (args: unknown) => Promise<unknown>;
  count: (args?: unknown) => Promise<number>;
};

export interface Resource {
  delegate: (db: PrismaClient) => Delegate;
  input: z.ZodObject<z.ZodRawShape>;
  /** validated input -> Prisma data */
  toData: (v: Record<string, unknown>) => Record<string, unknown>;
  /** fields matched by ?q= (contains) */
  search?: string[];
  /** query parameters matched exactly */
  filters?: string[];
  orderBy: Record<string, "asc" | "desc">[];
  include?: Record<string, unknown>;
  /** database row -> API shape (parse JSON columns) */
  view?: (row: Record<string, unknown>) => Record<string, unknown>;
  /** rules an update must keep: returns the reason to refuse it, or null */
  guard?: (current: Record<string, unknown>, patch: Record<string, unknown>) => string | null;
  label: string;
}

const json = (v: unknown) => (v === undefined ? undefined : JSON.stringify(v));
const parse = (s: unknown, fallback: unknown) => {
  if (typeof s !== "string" || !s) return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
};

const same = (v: Record<string, unknown>) => v;

export const RESOURCES: Record<string, Resource> = {
  ideas: {
    label: "idea",
    delegate: (db) => db.contentIdea as unknown as Delegate,
    input: ideaInput,
    toData: ({ references, ...v }) => ({ ...v, ...(references !== undefined ? { referencesJson: json(references) } : {}) }),
    search: ["title", "description", "hook", "fact"],
    filters: ["category", "status", "priority", "favorite"],
    orderBy: [{ favorite: "desc" }, { updatedAt: "desc" }],
    include: { videos: { select: { id: true, title: true, stage: true } } },
    view: ({ referencesJson, ...r }) => ({ ...r, references: parse(referencesJson, []) }),
  },
  videos: {
    label: "video",
    delegate: (db) => db.video as unknown as Delegate,
    input: videoInput,
    toData: ({ stageModes, workspace, ...v }) => ({
      ...v,
      ...(stageModes !== undefined ? { stageModesJson: json(stageModes) } : {}),
      ...(workspace !== undefined ? { workspaceJson: json(workspace) } : {}),
    }),
    search: ["title", "topic", "folderName"],
    filters: ["stage", "category", "ideaId"],
    orderBy: [{ updatedAt: "desc" }],
    include: { publishing: { include: { platform: true } } },
    view: ({ stageModesJson, workspaceJson, ...r }) => ({ ...r, stageModes: parse(stageModesJson, null), workspace: parse(workspaceJson, {}) }),
  },
  assets: {
    label: "asset",
    delegate: (db) => db.asset as unknown as Delegate,
    input: assetInput,
    toData: same,
    search: ["fileName", "path", "note"],
    filters: ["kind", "videoId", "stored"],
    orderBy: [{ createdAt: "desc" }],
    include: { video: { select: { id: true, title: true } } },
  },
  platforms: {
    label: "platform",
    delegate: (db) => db.platform as unknown as Delegate,
    input: platformInput,
    toData: same,
    filters: ["status", "key"],
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  },
  publishing: {
    label: "publishing record",
    delegate: (db) => db.publishingRecord as unknown as Delegate,
    input: publishingInput,
    toData: ({ checklist, ...v }) => ({ ...v, ...(checklist !== undefined ? { checklistJson: json(checklist) } : {}) }),
    search: ["caption", "hashtags", "publishedUrl"],
    filters: ["status", "videoId", "platformId"],
    orderBy: [{ scheduledAt: "asc" }, { updatedAt: "desc" }],
    include: { platform: true, video: { select: { id: true, title: true, stage: true, folderName: true, thumbnailPath: true } } },
    view: ({ checklistJson, ...r }) => ({ ...r, checklist: parse(checklistJson, {}) }),
    guard: (current, patch) => {
      const status = patch.status as string | undefined;
      if (!status || status === "draft" || status === "failed") return null;
      if (status === "published") return 'Use "Mark as published" so the link and date are recorded.';
      const checklist = (patch.checklist ?? parse(current.checklistJson, {})) as Record<string, boolean>;
      const missing = PUBLISH_CHECKLIST.filter((c) => checklist[c.id] !== true).map((c) => c.label);
      if (missing.length) return `Tick the whole checklist first (missing: ${missing.join(", ")}).`;
      const when = (patch.scheduledAt ?? current.scheduledAt) as unknown;
      if (status === "scheduled" && !when) return "Pick a date and time, or use Schedule to take the next free slot.";
      return null;
    },
  },
  slots: {
    label: "publishing slot",
    delegate: (db) => db.publishingSlot as unknown as Delegate,
    input: slotInput,
    toData: same,
    filters: ["active"],
    orderBy: [{ time: "asc" }],
  },
  analytics: {
    label: "analytics record",
    delegate: (db) => db.analyticsSnapshot as unknown as Delegate,
    input: analyticsInput,
    toData: same,
    filters: ["videoId", "platformId", "source", "importBatch"],
    orderBy: [{ reportDate: "desc" }],
    include: { platform: true, video: { select: { id: true, title: true, category: true } } },
  },
  followers: {
    label: "follower count",
    delegate: (db) => db.followerCount as unknown as Delegate,
    input: followerInput,
    toData: same,
    filters: ["platformId", "source"],
    orderBy: [{ date: "desc" }],
    include: { platform: true },
  },
  revenue: {
    label: "revenue entry",
    delegate: (db) => db.revenueEntry as unknown as Delegate,
    input: revenueInput,
    toData: same,
    search: ["note"],
    filters: ["category", "platformId", "sponsorshipId"],
    orderBy: [{ date: "desc" }],
    include: { platform: true, sponsorship: { select: { id: true, brand: true } } },
  },
  expenses: {
    label: "expense",
    delegate: (db) => db.expense as unknown as Delegate,
    input: expenseInput,
    toData: same,
    search: ["note"],
    filters: ["category"],
    orderBy: [{ date: "desc" }],
  },
  sponsorships: {
    label: "sponsorship",
    delegate: (db) => db.sponsorship as unknown as Delegate,
    input: sponsorshipInput,
    toData: same,
    search: ["brand", "deliverables", "contact"],
    filters: ["status"],
    orderBy: [{ updatedAt: "desc" }],
  },
  affiliates: {
    label: "affiliate link",
    delegate: (db) => db.affiliateLink as unknown as Delegate,
    input: affiliateInput,
    toData: same,
    search: ["name", "program", "url"],
    orderBy: [{ updatedAt: "desc" }],
  },
};

/** Query string -> Prisma where: ?q= searches the text fields, other known keys match exactly ("true"/"false" become booleans). */
export function whereFrom(res: Resource, params: URLSearchParams): Record<string, unknown> {
  const where: Record<string, unknown> = {};
  for (const f of res.filters ?? []) {
    const v = params.get(f);
    if (v === null || v === "") continue;
    where[f] = v === "true" ? true : v === "false" ? false : v === "null" ? null : v;
  }
  const q = params.get("q")?.trim();
  if (q && res.search?.length) where.OR = res.search.map((field) => ({ [field]: { contains: q } }));
  return where;
}

/** Decimal and BigInt do not survive JSON.stringify: make them numbers. */
export function toPlain<T>(v: T): T {
  return JSON.parse(
    JSON.stringify(v, function (this: Record<string, unknown>, key, val) {
      const raw = this[key];
      if (typeof raw === "bigint") return Number(raw);
      // Prisma Decimal serializes itself to a string before the replacer sees it: turn it back into a number
      if (raw && typeof raw === "object" && typeof (raw as { toNumber?: unknown }).toNumber === "function") return (raw as { toNumber: () => number }).toNumber();
      return val;
    }),
  );
}

export const viewRow = (res: Resource, row: unknown) => toPlain(res.view ? res.view(row as Record<string, unknown>) : row);
