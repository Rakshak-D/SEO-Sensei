import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SitePage } from "./types";

/** Replays a recorded crawl in the order the crawler met each page. */
export function useReplay(pages: SitePage[]) {
  const [step, setStep] = useState(0);
  const handle = useRef(0);

  useEffect(() => {
    if (!pages.length) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      handle.current = window.setTimeout(() => setStep(pages.length), 0);
      return () => window.clearTimeout(handle.current);
    }
    let index = 0;
    const tick = () => {
      index += 1;
      setStep(index);
      // Read the first stops, then pick up speed.
      if (index < pages.length) handle.current = window.setTimeout(tick, index < 4 ? 300 : Math.max(55, 190 - index * 5));
    };
    handle.current = window.setTimeout(tick, 450);
    return () => window.clearTimeout(handle.current);
  }, [pages]);

  const reached = useMemo(() => new Set(pages.slice(0, step).map((page) => page.url)), [pages, step]);
  const done = pages.length > 0 && step >= pages.length;
  const finish = useCallback(() => {
    window.clearTimeout(handle.current);
    setStep(pages.length);
  }, [pages]);
  return { reached, done, count: step, current: done ? null : (pages[step - 1] ?? null), finish };
}

export function useNarrow(query = "(max-width: 760px)") {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && Boolean(window.matchMedia?.(query).matches));
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return narrow;
}
