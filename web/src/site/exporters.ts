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
    ["URL", "Status", "Search access", "Clicks from home", "Pages linking here", "Link share %", "Title", "Description", "Main heading", "Words", "Issues"],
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
      crawl.report.jobs.filter((job) => job.items.some((item) => item.url === page.url)).length,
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
    `${IMPACT[job.impact]}. ${EFFORT[job.effort]}. ${plural(job.affected, "page")}.`,
    "",
    inline(job.reason),
    "",
    `**Fix:** ${inline(job.fix)}`,
    "",
  ];
  if (job.snippet) lines.push(fence(job.snippet), "");
  if (job.verify) lines.push(`**Check it worked:** ${inline(job.verify.replace("use “Check again” here", "check the page again in SEO Sensei"))}`, "");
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
    `# ${crawl.start.host}: website issues`,
    "",
    `Checked ${dateText(crawl.at)}. ${crawl.report.verdict}`,
    "",
    ...open.map((job) => jobMarkdown(job, work.drafts)),
    ...(links.length ? ["## Internal links to add", "", ...links.map((link) =>
      `- [ ] On ${pathOf(link.source)}, link “${inline(link.phrase)}” to ${pathOf(link.target)}: ${inline(link.before)}**${inline(link.phrase)}**${inline(link.after)}`), ""] : []),
  ].join("\n");
}

const escapeHtml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const REPORT_STYLE = `body{margin:0;font:16px/1.55 system-ui,"Segoe UI",sans-serif;color:#16150f}main{max-width:820px;margin:0 auto;padding:40px 24px 80px}
h1{margin:0;font-size:34px;line-height:1.1}h2{margin:0 0 4px;font-size:22px;line-height:1.2}h3{margin:18px 0 2px;font-size:16px}p{margin:4px 0}header{padding-bottom:24px;border-bottom:4px solid #ffc91f}
section{padding:28px 0;border-bottom:1px solid #d8d4c5;break-inside:avoid-page}.level{font-weight:700}.blocking,.high{color:#b01c12}ul{margin:4px 0;padding-left:20px}li{margin:3px 0;overflow-wrap:anywhere}pre{padding:12px;background:#f6f4ec;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}footer{padding-top:24px;color:#4a483d;font-size:14px}`;

/** One self-contained file to send to a client or colleague. It loads nothing and runs no script. */
export function reportHtml(crawl: Crawl, work: SiteWork): string {
  const text = escapeHtml;
  const open = crawl.report.jobs.filter((job) => (work.statuses[job.id]?.status ?? "open") === "open");
  const issues = open.map((job) => {
    const rows = job.items.slice(0, 25).map((item) => {
      const draft = job.draft ? work.drafts[`${job.draft}:${item.url}`] : undefined;
      return `<li>${text(pathOf(item.url))}${item.detail ? `: ${text(item.detail)}` : ""}${draft ? `<br>Suggested ${job.draft}: ${text(draft)}` : ""}</li>`;
    });
    const more = job.affected - Math.min(25, job.items.length);
    return `<section><h2>${text(job.title)}</h2><p><span class="level ${job.impact}">${IMPACT[job.impact]}.</span> ${EFFORT[job.effort]}. ${plural(job.affected, "page")}.</p>
<h3>Why it matters</h3><p>${text(job.reason)}</p><h3>How to fix it</h3><p>${text(job.fix)}</p>${job.snippet ? `<pre>${text(job.snippet)}</pre>` : ""}
<h3>Where</h3><ul>${rows.join("")}${more > 0 ? `<li>and ${more} more</li>` : ""}</ul></section>`;
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${text(crawl.start.host)}: website check</title><style>${REPORT_STYLE}</style></head><body><main>
<header><h1>${text(crawl.start.host)}</h1><p>Checked ${dateText(crawl.at)}. ${plural(crawl.report.total, "page")} read. ${text(crawl.report.verdict)}</p><p><b>${open.length ? `${plural(open.length, "issue")} to fix, most important first.` : "No open issues."}</b></p></header>
${issues.join("\n")}
<footer>Made with SEO Sensei from the pages as they were on ${dateText(crawl.at)}. It doesn’t measure rankings or traffic.</footer></main></body></html>`;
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
