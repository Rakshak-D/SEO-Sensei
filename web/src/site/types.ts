import { z } from "zod";

const impact = z.enum(["blocking", "high", "medium", "low"]);
const effort = z.enum(["quick", "moderate", "larger_job"]);
const nullableText = z.string().nullable().default(null);

const pageLink = z.object({ url: z.string(), anchor: z.string(), navigation: z.boolean() });
/** Absent from checks saved before platforms were recognised. */
const platform = z
  .enum(["wordpress", "shopify", "wix", "squarespace", "webflow", "ghost", "drupal", "nextjs"])
  .nullable()
  .default(null);
const pageCheck = z.object({
  id: z.string(),
  issue: z.string().default(""),
  title: z.string(),
  reason: z.string(),
  evidence: z.string(),
  recommendation: z.string(),
  verify: z.string().default(""),
  impact,
  effort,
  snippet: nullableText,
});

export const pageSchema = z.object({
  url: z.string(),
  state: z.enum(["ok", "redirect", "error", "blocked"]),
  discovery: z.enum(["start", "link", "sitemap"]),
  parent: nullableText,
  depth: z.number().int().nullable().default(null),
  status_code: z.number().int().nullable().default(null),
  barrier: z
    .enum(["noindex", "canonical_elsewhere", "robots_txt", "http_error", "unreachable", "redirect"])
    .nullable()
    .default(null),
  barrier_detail: nullableText,
  redirect_to: nullableText,
  in_sitemap: z.boolean(),
  title: nullableText,
  description: nullableText,
  h1: z.array(z.string()).default([]),
  h2: z.array(z.string()).default([]),
  word_count: z.number().int().default(0),
  language: nullableText,
  canonical: nullableText,
  robots_directives: z.array(z.string()).default([]),
  structured_types: z.array(z.string()).default([]),
  social: z.object({ title: nullableText, description: nullableText, image: nullableText }),
  images: z.number().int().default(0),
  images_missing_alt: z.number().int().default(0),
  missing_alt_sources: z.array(z.string()).default([]),
  bytes_read: z.number().default(0),
  elapsed_ms: z.number().default(0),
  page_score: z.number().nullable().default(null),
  checks_passed: z.number().int().default(0),
  checks: z.array(pageCheck).default([]),
  links: z.array(pageLink).default([]),
  external_links: z.number().int().default(0),
  excerpt: z.string().default(""),
  needs_javascript: z.boolean().default(false),
  platform,
});

const jobItem = z.object({
  url: z.string(),
  detail: z.string(),
  target: nullableText,
  sources: z.array(pageLink).default([]),
  source_total: z.number().int().default(0),
});

const job = z.object({
  id: z.string(),
  title: z.string(),
  reason: z.string(),
  fix: z.string(),
  verify: z.string().default(""),
  impact,
  effort,
  snippet: nullableText,
  template: z.object({ section: z.string(), affected: z.number(), total: z.number() }).nullable().default(null),
  draft: z.enum(["title", "description"]).nullable().default(null),
  affected: z.number().int(),
  items: z.array(jobItem),
});

const opportunity = z.object({
  source: z.string(),
  target: z.string(),
  phrase: z.string(),
  before: z.string(),
  after: z.string(),
  target_inlinks: z.number().int(),
});

export const startSchema = z.object({
  type: z.literal("start"),
  start_url: z.string(),
  host: z.string(),
  max_pages: z.number().int(),
  scope: z.enum(["site", "page"]).default("site"),
  robots_found: z.boolean(),
  robots_blocks_start: z.boolean(),
  sitemap: z.object({ found: z.boolean(), locations: z.array(z.string()), listed: z.number().int() }),
  moved_from: nullableText,
});

export const reportSchema = z.object({
  type: z.literal("report"),
  complete: z.boolean(),
  stop_reason: z.enum(["finished", "page_limit", "time_limit", "rate_limited"]),
  not_visited: z.number().int(),
  indexable: z.number().int(),
  total: z.number().int(),
  verdict: z.string(),
  scoring_version: z.string(),
  positions: z.array(
    z.object({ url: z.string(), depth: z.number().nullable(), inlinks: z.number().int(), link_share: z.number() }),
  ),
  jobs: z.array(job),
  opportunities: z.array(opportunity),
  agents: z.array(
    z.object({ agent: z.string(), purpose: z.string(), allowed: z.number(), total: z.number(), rule: nullableText }),
  ),
  platform,
});

export const eventSchema = z.discriminatedUnion("type", [
  startSchema,
  z.object({ type: z.literal("page"), page: pageSchema, queued: z.number().int() }),
  reportSchema,
  z.object({ type: z.literal("failure"), code: z.string(), message: z.string(), suggested_url: nullableText }),
]);

export const draftSchema = z.object({
  url: z.string(),
  text: z.string(),
  quote: z.string(),
  supported: z.boolean(),
  concern: nullableText,
});

export const answerSchema = z.object({
  answer: z.string(),
  claims: z.array(z.object({ statement: z.string(), url: z.string(), quote: z.string() })),
  discarded: z.number().int(),
});

export const adviceSchema = z.object({ meaning: z.string(), steps: z.array(z.string()) });
export const planSchema = z.object({ steps: z.array(z.object({ issue: z.number().int(), reason: z.string() })) });

export type Scope = StartEvent["scope"];
export type Advice = z.infer<typeof adviceSchema>;
export type Platform = NonNullable<z.infer<typeof platform>>;
export type Impact = z.infer<typeof impact>;
export type Effort = z.infer<typeof effort>;
export type SitePage = z.infer<typeof pageSchema>;
export type PageCheck = z.infer<typeof pageCheck>;
export type StartEvent = z.infer<typeof startSchema>;
export type SiteReport = z.infer<typeof reportSchema>;
export type CrawlEvent = z.infer<typeof eventSchema>;
export type Job = z.infer<typeof job>;
export type Opportunity = z.infer<typeof opportunity>;
export type Draft = z.infer<typeof draftSchema>;
export type Answer = z.infer<typeof answerSchema>;

/** A finished crawl as this browser keeps it. */
export type Crawl = {
  id: string;
  at: string;
  example: boolean;
  start: StartEvent;
  pages: SitePage[];
  report: SiteReport;
};

export type CrawlSummary = {
  id: string;
  at: string;
  host: string;
  indexable: number;
  total: number;
  /** Not recorded by older versions. */
  issues?: number;
  page?: string;
};

export type WorkStatus = "open" | "done" | "wont_do";
export type SavedAnswer = Answer & { question: string; at: string };

/** Decisions belong to a site, so they carry from one crawl to the next. */
export type SiteWork = {
  host: string;
  statuses: Record<string, { status: WorkStatus; at: string }>;
  drafts: Record<string, string>;
  answers: SavedAnswer[];
  /** Newest reading of each page since the last full check. */
  rechecks: Record<string, { at: string; page: SitePage }>;
  platform: Platform | "html" | null;
};
