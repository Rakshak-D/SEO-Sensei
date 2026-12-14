import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { routeFromSearch } from "./app/route";

/** The invited-operator review is a separate app and loads its own styles. */
async function choose(): Promise<ReactNode> {
  if (import.meta.env.VITE_OPERATOR_ONLY !== "true" && routeFromSearch(window.location.search).operator) {
    const { OperatorApp } = await import("./app/OperatorApp");
    return <OperatorApp />;
  }
  const { SiteRoot } = await import("./site/SiteRoot");
  return <SiteRoot />;
}

void choose().then((app) => createRoot(document.getElementById("root")!).render(<StrictMode>{app}</StrictMode>));
