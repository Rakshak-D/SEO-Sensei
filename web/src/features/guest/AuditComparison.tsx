import type { AnalysisReport } from "../analysis/report";
import type { LiveSeoAnalysis } from "../analysis/schema";

type Props = {
  report: AnalysisReport;
  previous?: LiveSeoAnalysis | null;
  onReaudit: () => void;
  onSeeFix: (id: string) => void;
};

function openFinding(check: LiveSeoAnalysis["checks"][number]) {
  return check.is_actionable && (check.status === "warning" || check.status === "fail");
}

export function AuditComparison({ report, previous, onReaudit, onSeeFix }: Props) {
  const { analysis } = report;
  const comparable = previous?.deterministic_score.version === analysis.deterministic_score.version
    && previous.final_url === analysis.final_url;
  const earlier = new Map(previous?.checks.map((check) => [check.id, check]));
  const changes = comparable ? analysis.checks.flatMap((current) => {
    const before = earlier.get(current.id);
    if (!before) return [];
    const wasOpen = openFinding(before);
    const isOpen = openFinding(current);
    if (wasOpen && current.status === "pass") return [{ before, current, label: "Now passes" }];
    if (!wasOpen && isOpen) return [{ before, current, label: "New finding" }];
    if (wasOpen && !isOpen) return [{ before, current, label: "No longer actionable" }];
    if (wasOpen && isOpen && (before.status !== current.status || before.impact !== current.impact)) {
      return [{ before, current, label: "Severity changed" }];
    }
    return [];
  }) : [];

  const missingChecks = comparable && (
    earlier.size !== analysis.checks.length || analysis.checks.some((check) => !earlier.has(check.id))
  );

  return (
    <section className="audit-comparison" aria-labelledby="audit-comparison-heading">
      <div>
        <h2 id="audit-comparison-heading">Verify fixes</h2>
        <button type="button" className="guest-secondary-button" onClick={onReaudit}>Recheck this page</button>
      </div>
      {!previous ? <p>Run the audit again after making changes to compare findings in this tab.</p>
        : !comparable ? <p>The final address or scoring version changed. A comparison requires the same page and scoring version.</p>
          : changes.length === 0 ? <p>No changes to actionable findings across checks returned in both runs.</p>
            : <ul>{changes.map(({ before, current, label }) => (
              <li key={current.id}>
                <span>{label}</span>
                <strong>{current.finding_title ?? current.title}</strong>
                <details>
                  <summary>Compare evidence</summary>
                  <dl>
                    <dt>Previous audit</dt><dd>{before.evidence.observed}</dd>
                    <dt>Latest audit</dt><dd>{current.evidence.observed}</dd>
                  </dl>
                </details>
                {openFinding(current) && <button className="guest-text-button" type="button" onClick={() => onSeeFix(current.id)}>See the fix</button>}
              </li>
            ))}</ul>}
      {missingChecks && <p>Only checks returned in both runs are compared.</p>}
    </section>
  );
}
