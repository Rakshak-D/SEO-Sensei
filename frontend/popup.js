import { answers, DEFAULT_APP, checkLink, forgetOldToken, getApp } from "./app.js";
import { compare, IMPACT, isPrivate, review } from "./rules.js";

const $ = (id) => document.getElementById(id);
const main = $("main");

/** Builds elements from text only, so nothing read from a page can become markup. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false && child !== ""));
  return node;
}

const cut = (value, length) => (value.length > length ? `${value.slice(0, length).replace(/\s+\S*$/, "")} …` : value);
const plural = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

let tab;
let shown = null;

async function inspect() {
  main.setAttribute("aria-busy", "true");
  try {
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["inspect.js"] });
    const facts = injection?.result;
    if (!facts) throw new Error("unreadable");
    if (!facts.html) return refuse("This isn’t a web page", "It’s a file, such as a PDF or an image. Open the page that links to it and try again.");
    await render(facts);
  } catch {
    if (/^https?:/.test(tab.url ?? "")) refuse("Chrome won’t let extensions read this page", "The Chrome Web Store and a few other sites are off limits. If this is an ordinary website, reload it and open this again.");
    else refuse("Open a website first", "This tab is one of the browser’s own pages. Go to the page you want to check, then click the SEO Sensei icon again.");
  } finally {
    main.setAttribute("aria-busy", "false");
  }
}

function refuse(title, body) {
  $("footer").hidden = true;
  main.replaceChildren(el("div", { className: "refused" }, el("h1", {}, title), el("p", {}, body)));
}

async function render(facts) {
  const problems = review(facts);
  const key = `page:${facts.url}`;
  const state = compare((await chrome.storage.session.get(key))[key], problems);
  await chrome.storage.session.set({ [key]: state });

  const hidden = problems.some((problem) => problem.id === "noindex");
  const url = new URL(facts.url);
  const again = el("button", { type: "button", className: "link", onclick: () => reload(again) }, "Reload and check again");

  main.replaceChildren(...[
    el("section", { className: `verdict ${hidden ? "is-hidden" : problems.length ? "" : "is-clear"}` },
      el("p", { className: "address" }, cut(`${url.host}${url.pathname === "/" ? "" : url.pathname}`, 60)),
      el("h1", {}, hidden ? "This page is hidden from search" : problems.length ? `${plural(problems.length, "thing")} to fix` : "Nothing to fix on this page"),
      again,
    ),
    state.fixed.length > 0 && el("div", { className: "fixed", role: "status" }, el("b", {}, "Fixed: "), state.fixed.map((item) => item.title).join(", ")),
    tabs([
      ["Problems", () => problemList(problems)],
      ["Preview", () => previews(facts, url)],
      ["Contents", () => contents(facts)],
    ]),
  ].filter(Boolean));
  footer(facts.url);
}

function tabs(items) {
  const panel = el("div", { role: "tabpanel", id: "panel", tabIndex: 0 });
  const buttons = items.map(([name, build], index) => el("button", {
    type: "button", role: "tab", id: `tab-${index}`, "aria-controls": "panel",
    onclick: () => open(index),
    onkeydown: (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      const next = (index + step + items.length) % items.length;
      open(next);
      buttons[next].focus();
    },
  }, name));
  function open(index) {
    buttons.forEach((button, at) => { button.setAttribute("aria-selected", String(at === index)); button.tabIndex = at === index ? 0 : -1; });
    panel.setAttribute("aria-labelledby", `tab-${index}`);
    panel.replaceChildren(...[items[index][1]()].flat());
  }
  open(0);
  return el("div", {}, el("div", { className: "tabs", role: "tablist", "aria-label": "What to look at" }, buttons), panel);
}

const START = 4;
function problemList(problems) {
  if (!problems.length) return el("p", { className: "none" }, "The title, description, headings, images and links all look right. A whole-website check also finds broken links and repeated titles.");
  const row = (problem, index) => el("li", {}, el("details", { open: index === 0 && problems.length < 4 },
    el("summary", {}, el("span", { className: `impact ${problem.impact}` }, IMPACT[problem.impact]), el("b", {}, problem.title)),
    el("div", { className: "answer" },
      el("p", { className: "seen" }, problem.seen),
      problem.show && showButton(problem.show),
      el("h3", {}, "Why it matters"), el("p", {}, problem.why),
      el("h3", {}, "How to fix it"), el("p", {}, problem.fix),
    )));
  const list = el("ul", { className: "problems" }, problems.slice(0, START).map(row));
  if (problems.length <= START) return list;
  const more = el("button", { type: "button", className: "link", onclick: () => { list.append(...problems.slice(START).map((problem) => row(problem, 1))); more.remove(); list.children[START].querySelector("summary").focus(); } }, `Show ${problems.length - START} more`);
  return [list, more];
}

/** Outlines the elements on the page itself. Pressing again takes the outline away. */
function showButton(kind) {
  const label = () => (shown === kind ? "Stop showing" : "Show me on the page");
  const button = el("button", { type: "button", className: "link", "data-show": kind, onclick: async () => {
    try {
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (which) => globalThis.seoSenseiShow?.(which) ?? null, args: [kind] });
      shown = result ? kind : null;
      document.querySelectorAll("[data-show]").forEach((other) => { other.textContent = other.dataset.show === shown ? "Stop showing" : "Show me on the page"; });
    } catch {
      button.textContent = "The page changed. Reload and check again.";
    }
  } }, label());
  return button;
}

function previews(facts, url) {
  const path = [url.host.replace(/^www\./, ""), ...url.pathname.split("/").filter(Boolean)].join(" › ");
  const { share } = facts;
  let image = null;
  try {
    image = share.image && /^https?:$/.test(new URL(share.image, url).protocol) ? new URL(share.image, url).href : null;
  } catch {
    // An unusable image address is shown as missing.
  }
  const picture = el("div", { className: "picture" }, image ? el("img", { src: image, alt: "", referrerPolicy: "no-referrer", onerror: () => picture.replaceChildren("The image didn’t load") }) : "No image set");
  return [
    el("h2", {}, "In search results"),
    el("div", { className: "result" },
      el("span", {}, cut(path, 70)),
      el("b", {}, facts.title ? cut(facts.title, 62) : "No title"),
      el("p", {}, facts.description ? cut(facts.description, 158) : "No description. The search engine will pick a passage from the page."),
    ),
    el("p", { className: "small" }, "An approximation. Search engines often rewrite both lines."),
    el("h2", {}, "When someone shares it"),
    el("div", { className: "share" }, picture, el("div", {}, el("span", {}, url.host), el("b", {}, cut(share.title || facts.title || "No title", 80)), (share.description || facts.description) && el("p", {}, cut(share.description || facts.description, 110)))),
  ];
}

function contents(facts) {
  const { headings, images, links, structured, signedOut } = facts;
  const row = (name, ...value) => el("div", {}, el("dt", {}, name), el("dd", {}, ...value));
  return [
    el("h2", {}, "Headings"),
    headings.length
      ? el("ol", { className: "outline" }, headings.map((heading) => el("li", { className: `level-${heading.level}` }, el("span", {}, `H${heading.level}`), heading.text)))
      : el("p", { className: "none" }, "None."),
    el("h2", {}, "The rest"),
    el("dl", {},
      row("Title", facts.title ? `${facts.title.length} characters` : "None"),
      row("Description", facts.description ? `${facts.description.length} characters` : "None"),
      row("Text", `About ${plural(facts.words, "word")}`, signedOut?.page ? `, ${Math.min(signedOut.page.words, facts.words)} before scripts run` : ""),
      row("Images", images.total ? `${plural(images.total, "image")}, ${images.missing || "none"} without alt text` : "None", " ", images.missing ? showButton("images") : null),
      row("Links", `${links.own} to this website, ${links.other} elsewhere`, links.unnamed ? `, ${links.unnamed} without text` : "", " ", links.unnamed ? showButton("links") : null),
      row("Preferred address", facts.canonicals[0] || "Not stated"),
      row("Language", facts.language || "Not stated"),
      row("Structured data", structured.types.join(", ") || "None found. It’s optional."),
    ),
  ];
}

async function reload(button) {
  button.disabled = true;
  button.textContent = "Reloading";
  shown = null;
  const loaded = new Promise((done) => {
    const finish = () => { chrome.tabs.onUpdated.removeListener(listen); clearTimeout(timer); done(); };
    const listen = (id, change) => { if (id === tab.id && change.status === "complete") finish(); };
    const timer = setTimeout(finish, 15_000);
    chrome.tabs.onUpdated.addListener(listen);
  });
  await chrome.tabs.reload(tab.id, { bypassCache: true });
  await loaded;
  await inspect();
}

function footer(url) {
  const note = $("app-note");
  const buttons = [$("full-report"), $("whole-site")];
  $("footer").hidden = false;
  note.replaceChildren();
  const local = isPrivate(url);
  buttons.forEach((button) => { button.disabled = local; });
  if (local) {
    note.textContent = "This page is only on your computer or network, so the full report can’t open it. Publish it first. Everything above still works.";
    return;
  }
  const launch = async (kind) => {
    const app = await getApp();
    if (app === DEFAULT_APP && kind === "site") {
      note.textContent = "Whole-site checks need a local SEO Sensei server. Set its address in Settings. The hosted service only offers signed-in page checks.";
      return;
    }
    const link = checkLink(app, kind, url);
    buttons.forEach((button) => { button.disabled = true; });
    const up = await answers(app);
    buttons.forEach((button) => { button.disabled = false; });
    if (up) return void chrome.tabs.create({ url: link });
    note.replaceChildren(
      el("b", {}, `SEO Sensei isn’t answering at ${new URL(app).host}. `),
      "Start the app, or correct its address in Settings. ",
      el("button", { type: "button", className: "link", onclick: () => chrome.tabs.create({ url: link }) }, "Open it anyway"),
    );
  };
  buttons[0].onclick = () => launch("page");
  buttons[1].onclick = () => launch("site");
}

$("settings").onclick = () => chrome.runtime.openOptionsPage();
void forgetOldToken();
[tab] = await chrome.tabs.query({ active: true, currentWindow: true });
if (tab?.id) await inspect();
else refuse("Open a website first", "Go to the page you want to check, then click the SEO Sensei icon again.");
