import { accessText, dateText, EFFORT, IMPACT, plural } from "./pageFacts";
import { pathOf } from "./sections";
import type { Crawl, Job, SiteWork } from "./types";

/** Spreadsheets run cells that start like formulas, and page titles are untrusted text. */
function cell(value: string | number | null): string {
  const text = String(value ?? "");
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const csv = (rows: (string | number | null)[][]) => rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";

export function pagesCsv(crawl: Crawl): string {
  const positions = new Map(crawl.report.positions.map((item) => [item.url, item]));
  return csv([
    ["URL", "Status", "Search access", "Clicks from start", "Pages linking in", "Link share %", "Title", "Description", "H1", "Words", "Findings"],
    ...crawl.pages.map((page) => [
      page.url,
      page.status_code,
      accessText(page),
      page.depth,
      positions.get(page.url)?.inlinks ?? 0,
      positions.get(page.url)?.link_share ?? null,
      page.title,
      page.description,
      page.h1[0] ?? "",
      page.word_count,
      page.checks.length,
    ]),
  ]);
}

const inline = (value: string) => value.replace(/\s+/g, " ").replaceAll("|", "\\|").replace(/([<>`*_[\]])/g, "\\$1");

function fence(code: string): string {
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map((match) => match[0].length));
  const marks = "`".repeat(longest + 1);
  return `${marks}html\n${code}\n${marks}`;
}

export function jobMarkdown(job: Job, drafts: Record<string, string> = {}, level = 2): string {
  const lines = [
    `${"#".repeat(level)} ${inline(job.title)}`,
    "",
    `${IMPACT[job.impact]} impact. ${EFFORT[job.effort]}. ${plural(job.affected, "page")}.`,
    "",
    inline(job.reason),
    "",
    `**Fix:** ${inline(job.fix)}`,
    "",
  ];
  if (job.snippet) lines.push(fence(job.snippet), "");
  for (const item of job.items) {
    const draft = job.draft ? drafts[`${job.draft}:${item.url}`] : undefined;
    lines.push(`- [ ] ${pathOf(item.url)}: ${inline(item.detail)}`);
    if (item.sources.length) lines.push(`  - Linked from ${item.sources.map((source) => pathOf(source.url)).join(", ")}${item.source_total > item.sources.length ? ` and ${item.source_total - item.sources.length} more` : ""}`);
    if (draft) lines.push(`  - Draft ${job.draft}: ${inline(draft)}`);
  }
  if (job.affected > job.items.length) lines.push(`- and ${job.affected - job.items.length} more`);
  return lines.join("\n") + "\n";
}

export function briefMarkdown(crawl: Crawl, work: SiteWork): string {
  const open = crawl.report.jobs.filter((job) => (work.statuses[job.id]?.status ?? "open") === "open");
  const links = crawl.report.opportunities.filter((item) => (work.statuses[linkKey(item)]?.status ?? "open") === "open");
  return [
    `# ${crawl.start.host}: search fixes`,
    "",
    `Crawled ${dateText(crawl.at)}. ${crawl.report.verdict}`,
    "",
    ...open.map((job) => jobMarkdown(job, work.drafts)),
    ...(links.length ? ["## Links to add", "", ...links.map((link) =>
      `- [ ] On ${pathOf(link.source)}, link “${inline(link.phrase)}” to ${pathOf(link.target)}: ${inline(link.before)}**${inline(link.phrase)}**${inline(link.after)}`), ""] : []),
  ].join("\n");
}

export const linkKey = (link: { source: string; target: string }) => `link:${link.source}>${link.target}`;

export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
