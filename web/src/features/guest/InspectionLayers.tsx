import { useState } from "react";

const layers = [
  { tag: "HTTP", label: "Response", detail: "Inspect the final address, response status and redirect count." },
  { tag: "<head>", label: "Search metadata", detail: "Find the title, description, canonical URL and crawler directives." },
  { tag: "<body>", label: "Page content", detail: "Review headings, link counts and image alternative text from the fetched HTML." },
  { tag: "JSON-LD", label: "Structured data", detail: "See which blocks parse and which types the page declares." },
] as const;

export function InspectionLayers() {
  const [active, setActive] = useState<number>(1);

  return (
    <section className="inspection-desk" aria-labelledby="inspection-desk-title">
      <header className="inspection-desk-header">
        <h2 id="inspection-desk-title">Inside an audit</h2>
        <span>Page cross-section</span>
      </header>
      <ul className="inspection-plates">
        {layers.map((layer, index) => (
          <li key={layer.tag}>
            <button type="button" aria-pressed={index === active} onClick={() => setActive(index)}>
              <span>{layer.tag}</span>
              <strong>{layer.label}</strong>
            </button>
          </li>
        ))}
      </ul>
      <p className="inspection-annotation" aria-live="polite">{layers[active]?.detail}</p>
    </section>
  );
}
