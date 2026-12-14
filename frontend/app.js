// Where the SEO Sensei app lives. The extension holds no password or token: it opens the app in a tab,
// and the app uses its own session from there.

const KEY = "appAddress";
export const DEFAULT_APP = "https://seo-sensei-rd.onrender.com";

/** Version 1 stored a server token here. Nothing needs it now, so it's erased. */
export const forgetOldToken = () => chrome.storage.local.remove("seoSenseiApiConfig");

export async function getApp() {
  return (await chrome.storage.local.get(KEY))[KEY] ?? DEFAULT_APP;
}

export async function setApp(address) {
  await chrome.storage.local.set({ [KEY]: address });
}

const NOT_AN_ADDRESS = { problem: "That isn’t a web address. Try something like https://seo.yourcompany.com." };
const HOST = /^(localhost|\[[0-9a-f:]+\]|[a-z0-9-]+(\.[a-z0-9-]+)+)$/;

/** Returns a clean origin, or a sentence explaining what's wrong with the address. */
export function readAppAddress(value) {
  const typed = value.trim();
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`);
  } catch {
    return NOT_AN_ADDRESS;
  }
  if (!HOST.test(url.hostname)) return NOT_AN_ADDRESS;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) || url.hostname.endsWith(".localhost");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return { problem: "Use an address that starts with https. Only an app on this computer may use http." };
  if (url.username || url.password) return { problem: "Leave out the user name and password. The extension doesn’t need them." };
  return { origin: url.origin };
}

/** Whether anything answers at the address. The reply itself can't be read, and isn't needed. */
export async function answers(origin) {
  try {
    if (origin === DEFAULT_APP) {
      const response = await fetch(origin + "/release", {
        credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(75_000),
      });
      return response.ok && /^[a-f0-9]{40}$/.test((await response.json()).commit);
    }
    await fetch(`${origin}/favicon.svg`, { mode: "no-cors", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(4_000) });
    return true;
  } catch {
    return false;
  }
}

/** The app fills in the form from this link and waits for a click. */
export const checkLink = (origin, kind, url) => origin === DEFAULT_APP && kind === "page"
  ? origin + "/?access=operator#page=" + encodeURIComponent(url)
  : `${origin}/?${new URLSearchParams({ [kind === "page" ? "check-page" : "check-site"]: kind === "page" ? url : new URL(url).origin })}`;
