import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AnalysisOverview } from "../features/analysis/AnalysisOverview";
import { FindingDetail } from "../features/analysis/FindingDetail";
import { Findings } from "../features/analysis/Findings";
import { findingsViewModel } from "../features/analysis/findingsViewModel";
import { loadLocalFixture, type FixtureBundle } from "../features/analysis/loadFixture";
import { demoReport, type AnalysisReport } from "../features/analysis/report";
import { PageEntry } from "../features/analysis/PageEntry";
import { sampleUrl, type SeoCheck } from "../features/analysis/schema";
import { GuestFixList } from "../features/guest/GuestFixList";
import { GuestHome } from "../features/guest/GuestHome";
import { GuestNavigation } from "../features/guest/GuestNavigation";
import { GuestOnPage } from "../features/guest/GuestOnPage";
import { GuestPageXray } from "../features/guest/GuestPageXray";
import { GuestPreviews } from "../features/guest/GuestPreviews";
import { GuestSummary } from "../features/guest/GuestSummary";
import { useGuestFlow } from "../features/guest/useGuestFlow";
import { SignIn } from "../features/auth/SignIn";
import {
  analyzeUrl,
  BrowserApiError,
  getBrowserSession,
  login,
  logout,
  messageForApiError,
  type BrowserSession,
} from "../features/auth/api";
import { findingsParent, routeFromSearch, routeSearch, type AppRoute, type ViewName } from "./route";

type AuthState =
  | { status: "checking"; session: null; message: string }
  | { status: "authenticated"; session: BrowserSession; message: string }
  | { status: "signingOut"; session: null; message: string }
  | { status: "anonymous"; session: null; message: string }
  | { status: "unavailable"; session: null; message: string };
type DemoState =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; bundle: FixtureBundle }
  | { state: "error"; message: string };
type FocusRequest = "heading" | "url" | "finding" | "xray" | "error" | "search" | "username";

function Wordmark({ onOpenEntry }: { onOpenEntry: () => void }) {
  return (
    <a className="wordmark" href="?view=entry" onClick={(event) => { event.preventDefault(); onOpenEntry(); }}>
      <span className="wordmark-seo">SEO</span>
      <span className="wordmark-sensei">Sensei</span>
    </a>
  );
}

function Masthead({ source, username, onOpenEntry, onLogout }: {
  source: string;
  username?: string;
  onOpenEntry: () => void;
  onLogout: () => void;
}) {
  return (
    <header className={username ? "masthead masthead-authenticated" : "masthead"}>
      <Wordmark onOpenEntry={onOpenEntry} />
      <span className="masthead-purpose">Page review</span>
      <span className="masthead-source">{source}</span>
      {username && <span className="masthead-user">{username}</span>}
      {username && <button className="masthead-action" type="button" onClick={onLogout}>Sign out</button>}
    </header>
  );
}

function reportIdentity(report: AnalysisReport) {
  let url: URL | null = null;
  try { url = new URL(report.analysis.final_url); } catch { /* already runtime-validated as text */ }
  return {
    brand: url?.hostname ?? "Analyzed page",
    path: url?.pathname && url.pathname !== "/" ? url.pathname : "/",
  };
}

function ReportContext({ report, onChangePage }: { report: AnalysisReport; onChangePage: () => void }) {
  const identity = reportIdentity(report);
  return (
    <div className="report-context">
      <span className="context-brand">{identity.brand}</span>
      <span className="context-separator" aria-hidden="true">/</span>
      <code className="context-path">{identity.path}</code>
      <button className="context-change" type="button" onClick={onChangePage}>Change page</button>
    </div>
  );
}

function ReportNavigation({ route, navigate, openFindingCount }: {
  route: AppRoute;
  navigate: (route: AppRoute, options?: { replace?: boolean; focus?: FocusRequest }) => void;
  openFindingCount: number;
}) {
  const overview = { ...route, view: "overview" as const, check: "" };
  const findings = findingsParent(route);
  return (
    <nav className="report-nav" aria-label="Report sections">
      <a href={routeSearch(overview)} aria-current={route.view === "overview" ? "page" : undefined}
        onClick={(event) => { event.preventDefault(); navigate(overview, { focus: "heading" }); }}>Overview</a>
      <a href={routeSearch(findings)} aria-current={route.view === "findings" || route.view === "detail" ? "page" : undefined}
        onClick={(event) => { event.preventDefault(); navigate(findings, { focus: "heading" }); }}>
        Findings <span className="nav-count" aria-label={`${openFindingCount} open findings`}>{openFindingCount}</span>
      </a>
    </nav>
  );
}

function FixtureRecovery({ route, message, onRetry, onChangePage }: {
  route: AppRoute;
  message: string;
  onRetry: () => void;
  onChangePage: () => void;
}) {
  const directReport = route.view !== "entry";
  return (
    <section className="entry-shell recovery-shell" aria-labelledby="recovery-title">
      <p className="eyebrow">Local example unavailable</p>
      <h1 id="recovery-title" tabIndex={-1}>The sample report could not be opened.</h1>
      <p className="entry-intro">No website was requested. Restore the bundled Northstar example files, then retry.</p>
      <p className="form-message error-message" role="alert">{message}</p>
      <div className="entry-actions">
        <button className="button-primary" type="button" onClick={onRetry}>Try loading the local example again</button>
        {directReport && <button className="button-link" type="button" onClick={onChangePage}>Return to page entry</button>}
      </div>
    </section>
  );
}

function LostLiveReport({ onChangePage }: { onChangePage: () => void }) {
  return (
    <section className="view state-view" aria-labelledby="lost-report-title">
      <p className="eyebrow">Live report not stored</p>
      <h1 id="lost-report-title" tabIndex={-1}>Run the analysis again to reopen this page.</h1>
      <p className="entry-intro">Live results are held in memory only. This address does not identify a saved report, so the previous result is unavailable after reload.</p>
      <button className="button-primary lost-report-action" type="button" onClick={onChangePage}>Return to URL entry</button>
    </section>
  );
}

function LostGuestReport({ onNewAudit }: { onNewAudit: () => void }) {
  return (
    <section className="guest-report-page guest-lost-report" aria-labelledby="lost-guest-title">
      <p className="guest-summary-kicker">Report not stored</p>
      <h1 id="lost-guest-title" tabIndex={-1}>Start a new audit to see this page again.</h1>
      <p>This browser does not hold the previous result. The server does not save guest reports or page addresses.</p>
      <button type="button" className="guest-primary-button" onClick={onNewAudit}>New audit</button>
    </section>
  );
}

function LoadingState({ title, message }: { title: string; message: string }) {
  return (
    <section className="entry-shell" aria-labelledby="loading-title">
      <p className="eyebrow">Secure analysis</p>
      <h1 id="loading-title" tabIndex={-1}>{title}</h1>
      <p className="form-message" role="status" aria-live="polite">{message}</p>
    </section>
  );
}

function readRoute() {
  return routeFromSearch(window.location.search);
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(readRoute);
  const guestFlow = useGuestFlow(!route.operator && route.source !== "demo");
  const [auth, setAuth] = useState<AuthState>({ status: "checking", session: null, message: "Checking the secure sign-in service." });
  const [demo, setDemo] = useState<DemoState>({ state: "idle" });
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [entryValue, setEntryValue] = useState("");
  const [entryError, setEntryError] = useState("");
  const [analysisMessage, setAnalysisMessage] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [globalMessage, setGlobalMessage] = useState("");
  const focusRequest = useRef<FocusRequest | null>(null);
  const guestPointerPosition = useRef<{ x: number; y: number } | null>(null);
  const focusFindingId = useRef("");
  const cameFromFindings = useRef(false);
  const currentRoute = useRef(route);
  const demoLoadActive = useRef(false);
  const reportRef = useRef(report);
  const authEpoch = useRef(0);
  const bootstrapGeneration = useRef(0);
  const analysisGeneration = useRef(0);
  const logoutGeneration = useRef(0);
  const analysisActive = useRef(false);
  const logoutActive = useRef(false);

  const setLiveReport = useCallback((liveReport: AnalysisReport | null) => {
    reportRef.current = liveReport;
    setReport(liveReport);
  }, []);

  const invalidateAuthContext = useCallback(() => {
    authEpoch.current += 1;
    bootstrapGeneration.current += 1;
    analysisGeneration.current += 1;
    analysisActive.current = false;
    setAnalyzing(false);
    return authEpoch.current;
  }, []);

  const navigate = useCallback((next: AppRoute, options: { replace?: boolean; focus?: FocusRequest } = {}) => {
    if (options.focus) {
      focusRequest.current = options.focus;
      if (options.focus === "finding" || options.focus === "xray") focusFindingId.current = next.check;
    }
    const search = routeSearch(next);
    if (options.replace) window.history.replaceState({}, "", search);
    else window.history.pushState({}, "", search);
    currentRoute.current = next;
    setRoute(next);
  }, []);

  const refreshSession = useCallback(async (focus = false, announce = true) => {
    const epoch = authEpoch.current;
    const generation = ++bootstrapGeneration.current;
    if (announce) setAuth({ status: "checking", session: null, message: "Checking the secure sign-in service." });
    try {
      const session = await getBrowserSession();
      if (epoch !== authEpoch.current || generation !== bootstrapGeneration.current) return null;
      invalidateAuthContext();
      setLiveReport(null);
      setAuth({ status: "authenticated", session, message: "" });
      if (focus) focusRequest.current = "url";
      return session;
    } catch (error) {
      if (epoch !== authEpoch.current || generation !== bootstrapGeneration.current) return null;
      if (error instanceof BrowserApiError && error.status === 401 && error.code === "auth_required") {
        invalidateAuthContext();
        setAuth({ status: "anonymous", session: null, message: "No active browser session was found. Sign in to continue." });
        setLiveReport(null);
      } else {
        invalidateAuthContext();
        setAuth({ status: "unavailable", session: null, message: messageForApiError(error) });
      }
      return null;
    }
  }, [invalidateAuthContext, setLiveReport]);

  const loadDemo = useCallback(async () => {
    if (demoLoadActive.current) return;
    demoLoadActive.current = true;
    setDemo({ state: "loading" });
    try {
      const bundle = await loadLocalFixture();
      setDemo({ state: "ready", bundle });
      focusRequest.current = "heading";
    } catch (error) {
      setDemo({ state: "error", message: error instanceof Error ? error.message : "The bundled local example could not be loaded." });
      focusRequest.current = "error";
    } finally {
      demoLoadActive.current = false;
    }
  }, []);

  useEffect(() => {
    if (!route.operator) return;
    const timer = window.setTimeout(() => { void refreshSession(false, false); }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshSession, route.operator]);

  useEffect(() => {
    if (route.view !== "entry" && route.source === "demo" && demo.state === "idle") {
      const timer = window.setTimeout(() => { void loadDemo(); }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [route.view, route.source, demo.state, loadDemo]);

  useEffect(() => {
    function handlePopState() {
      const previous = currentRoute.current;
      const next = readRoute();
      currentRoute.current = next;
      if (previous.view === "detail" && next.view === "findings") {
        focusRequest.current = "finding";
        focusFindingId.current = previous.check;
      } else if ((previous.view === "xray" || previous.view === "overview") && next.view === "findings" && next.check) {
        focusRequest.current = "finding";
        focusFindingId.current = next.check;
      } else if (next.view === "xray" && next.check) {
        focusRequest.current = "xray";
        focusFindingId.current = next.check;
      } else if (previous.view !== next.view || previous.source !== next.source) {
        focusRequest.current = "heading";
      }
      setRoute(next);
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const request = focusRequest.current;
    if (!request) return;
    let target: HTMLElement | null = null;
    if (request === "url") target = document.getElementById("page-url") ?? document.getElementById("guest-page-url");
    if (request === "username") target = document.getElementById("login-username");
    if (request === "finding") {
      target = Array.from(document.querySelectorAll<HTMLElement>("[data-finding-id]"))
        .find((element) => element.dataset.findingId === (focusFindingId.current || route.check)) ?? null;
    }
    if (request === "xray") {
      const selectedPin = Array.from(document.querySelectorAll<HTMLElement>("[data-xray-check]"))
        .find((element) => element.dataset.xrayCheck === (focusFindingId.current || route.check));
      target = selectedPin ?? document.getElementById("guest-xray-title");
      const frame = window.requestAnimationFrame(() => {
        target?.scrollIntoView?.({ block: "center", inline: "nearest" });
        target?.focus({ preventScroll: true });
        if (focusRequest.current === request) focusRequest.current = null;
      });
      return () => {
        window.cancelAnimationFrame(frame);
        if (focusRequest.current === request) focusRequest.current = null;
      };
    }
    if (request === "search") target = document.getElementById("finding-search");
    if (request === "heading" || request === "error") target = document.querySelector("main h1[tabindex='-1']");
    target?.focus();
    focusRequest.current = null;
  }, [route, auth.status, demo, report]);

  const openEntry = () => {
    cameFromFindings.current = false;
    setEntryError("");
    setAnalysisMessage("");
    const currentReport = route.source === "demo" && demo.state === "ready" ? demoReport(demo.bundle) : report;
    if (currentReport) setEntryValue(currentReport.analysis.requested_url);
    const operator = route.operator || auth.status === "authenticated";
    navigate({ ...route, view: "entry", source: "live", operator, check: "", q: "", status: "all" }, { focus: "url" });
  };

  const openGuestHome = () => {
    cameFromFindings.current = false;
    setEntryError("");
    setAnalysisMessage("");
    guestFlow.startNewAudit();
    navigate({ ...route, operator: false, source: "live", view: "entry", check: "", q: "", status: "all" }, { focus: "url" });
  };

  const openOperatorEntry = () => {
    guestFlow.startNewAudit();
    setEntryError("");
    navigate({ ...route, operator: true, source: "live", view: "entry", check: "", q: "", status: "all" }, {
      focus: auth.status === "authenticated" ? "url" : "username",
    });
  };

  const openDemo = () => {
    cameFromFindings.current = false;
    setEntryError("");
    setAnalysisMessage("");
    setEntryValue(sampleUrl);
    setLiveReport(null);
    guestFlow.startNewAudit();
    navigate({ ...route, source: "demo", view: "overview", mode: "review", q: "", status: "all", check: "" }, { focus: "heading" });
  };

  const clearForSignIn = (message: string) => {
    invalidateAuthContext();
    setAuth({ status: "anonymous", session: null, message });
    setLiveReport(null);
    setDemo({ state: "idle" });
    setGlobalMessage("");
    setEntryError("");
    currentRoute.current = { ...currentRoute.current, operator: true, view: "entry", source: "live", check: "", q: "", status: "all" };
    window.history.replaceState({}, "", routeSearch(currentRoute.current));
    setRoute(currentRoute.current);
    focusRequest.current = "username";
  };

  const signIn = async (username: string, password: string) => {
    const epoch = invalidateAuthContext();
    setLiveReport(null);
    setAnalysisMessage("");
    setGlobalMessage("");
    const generation = ++bootstrapGeneration.current;
    try {
      await login(username, password);
      if (epoch !== authEpoch.current || generation !== bootstrapGeneration.current) return;
      const session = await getBrowserSession();
      if (epoch !== authEpoch.current || generation !== bootstrapGeneration.current) return;
      setAuth({ status: "authenticated", session, message: "" });
      setGlobalMessage("");
      navigate({ ...route, operator: true, view: "entry", source: "live", check: "", q: "", status: "all" }, { replace: true, focus: "url" });
    } catch (error) {
      if (epoch !== authEpoch.current || generation !== bootstrapGeneration.current) return;
      if (error instanceof BrowserApiError && error.status === 401 && error.code === "auth_required") {
        clearForSignIn(messageForApiError(error));
        return;
      }
      throw new Error(messageForApiError(error), { cause: error });
    }
  };

  const signOut = async () => {
    if (auth.status !== "authenticated" || logoutActive.current) return;
    logoutActive.current = true;
    const logoutId = ++logoutGeneration.current;
    const epoch = invalidateAuthContext();
    const session = auth.session;
    setAuth({ status: "signingOut", session: null, message: "Signing out of the protected session." });
    try {
      await logout(session.csrf_token);
      if (epoch !== authEpoch.current) return;
      clearForSignIn("");
    } catch (error) {
      if (epoch !== authEpoch.current) return;
      if (error instanceof BrowserApiError && error.status === 401) {
        clearForSignIn(messageForApiError(error));
      } else {
        setAuth({ status: "authenticated", session, message: "" });
        setGlobalMessage(messageForApiError(error));
      }
    } finally {
      if (logoutId === logoutGeneration.current) logoutActive.current = false;
    }
  };

  const runAnalysis = async (rawValue: string) => {
    if (analysisActive.current) return;
    const value = rawValue.trim();
    if (!value) {
      setEntryError("Enter the page address to analyze.");
      return;
    }
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      setEntryError("Enter a complete page address, such as https://site.example/page/.");
      return;
    }
    if (!(parsed.protocol === "https:" || parsed.protocol === "http:") || !parsed.hostname || parsed.username || parsed.password) {
      setEntryError("Enter an HTTP or HTTPS page address without embedded credentials.");
      return;
    }
    if (auth.status !== "authenticated") {
      setEntryError("Sign in before requesting a live analysis.");
      return;
    }

    setEntryError("");
    setAnalysisMessage("");
    analysisActive.current = true;
    const epoch = authEpoch.current;
    const generation = ++analysisGeneration.current;
    const isCurrent = () => epoch === authEpoch.current && generation === analysisGeneration.current;
    setAnalyzing(true);
    try {
      const analysis = await analyzeUrl(value, auth.session.csrf_token);
      if (!isCurrent()) return;
      const liveReport: AnalysisReport = { source: "live", analysis };
      setLiveReport(liveReport);
      setAnalysisMessage("");
      navigate({ ...route, source: "live", view: "overview", check: "", mode: "review", status: "all", q: "" }, { focus: "heading" });
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof BrowserApiError && error.status === 401 && error.code === "auth_required") {
        clearForSignIn(messageForApiError(error));
        return;
      }
      if (error instanceof BrowserApiError && error.code === "csrf_rejected") {
        const recoveryGeneration = ++bootstrapGeneration.current;
        try {
          const refreshed = await getBrowserSession();
          if (!isCurrent() || recoveryGeneration !== bootstrapGeneration.current) return;
          const sessionChanged = refreshed.user.username !== auth.session.user.username
            || refreshed.csrf_token !== auth.session.csrf_token;
          if (sessionChanged) {
            invalidateAuthContext();
            setLiveReport(null);
            setAuth({ status: "authenticated", session: refreshed, message: "" });
            setEntryValue(value);
            setEntryError("The browser session changed. Submit the analysis again to start a new review.");
            setAnalysisMessage("");
            navigate({ ...route, view: "entry", source: "live", check: "", q: "", status: "all" }, { replace: true, focus: "url" });
            return;
          }
          setAuth({ status: "authenticated", session: refreshed, message: "" });
          const explanation = "The server refreshed the session check. Submit the analysis again; no automatic repeat was made.";
          if (reportRef.current) setAnalysisMessage(explanation);
          else setEntryError(explanation);
          return;
        } catch (refreshError) {
          if (!isCurrent() || recoveryGeneration !== bootstrapGeneration.current) return;
          clearForSignIn(messageForApiError(refreshError));
          return;
        }
      }
      const message = messageForApiError(error);
      if (reportRef.current && route.view !== "entry") setAnalysisMessage(message);
      else setEntryError(message);
    } finally {
      if (isCurrent()) {
        analysisActive.current = false;
        setAnalyzing(false);
      }
    }
  };

  const onSubmitUrl = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runAnalysis(entryValue);
  };

  const reanalyze = () => {
    if (!report || report.source !== "live" || analyzing) return;
    setEntryValue(report.analysis.requested_url);
    void runAnalysis(report.analysis.requested_url);
  };

  const openFinding = (check: SeoCheck, fromFindings = true) => {
    cameFromFindings.current = fromFindings;
    navigate({ ...route, view: "detail", check: check.id }, { focus: "heading" });
  };

  const returnToFindings = () => {
    if (cameFromFindings.current && route.view === "detail") {
      focusRequest.current = "finding";
      focusFindingId.current = route.check;
      window.history.back();
      return;
    }
    navigate(findingsParent(route), { replace: true, focus: "heading" });
  };

  const changeView = (next: AppRoute, replace = false) => navigate(next, { replace, focus: "heading" });

  const guestReport: AnalysisReport | null = guestFlow.state.report
    ? { source: "guest", analysis: guestFlow.state.report }
    : null;
  let activeReport: AnalysisReport | null = report;
  if (route.source === "demo" && demo.state === "ready") activeReport = demoReport(demo.bundle);
  else if (route.source === "demo") activeReport = null;
  else if (route.source === "guest") activeReport = guestReport;
  else if (!route.operator || auth.status !== "authenticated" || report?.source !== "live") activeReport = null;

  let view: ReactNode;
  const guestJourney = !route.operator;
  if (guestJourney) {
    if (route.view === "entry") {
      view = <GuestHome
        flow={guestFlow.state}
        initialUrl={guestReport?.analysis.requested_url ?? ""}
        onReturnToReport={guestReport ? () => {
          guestFlow.cancel();
          navigate({ ...route, source: "guest", view: "overview", check: "" }, { focus: "heading" });
        } : undefined}
        onAnalyze={(url) => {
          setEntryValue(url);
          void guestFlow.analyze(url).then((analysis) => {
            if (!analysis || currentRoute.current.operator || currentRoute.current.view !== "entry") return;
            setEntryValue(analysis.requested_url);
            navigate({ ...currentRoute.current, operator: false, source: "guest", view: "overview", check: "", mode: "review", status: "all", q: "" }, { focus: "heading" });
          });
        }}
        onCancel={guestFlow.cancel}
        onRetry={guestFlow.retry}
        onChallengeReady={guestFlow.challengeStarted}
        onChallenge={guestFlow.acceptChallenge}
        onChallengeExpired={guestFlow.challengeExpired}
        onChallengeFailed={guestFlow.challengeFailed}
        onOpenExample={openDemo}
      />;
    } else if (route.source === "guest" && !activeReport) {
      view = <LostGuestReport onNewAudit={openGuestHome} />;
    } else if (route.source === "demo" && demo.state === "loading") {
      view = <LoadingState title="Opening the Northstar example." message="Loading the bundled fictional page and its analysis. No website request is made." />;
    } else if (route.source === "demo" && demo.state === "error") {
      view = <FixtureRecovery route={route} message={demo.message} onRetry={() => void loadDemo()} onChangePage={openGuestHome} />;
    } else if (activeReport && route.view === "overview") {
      view = <GuestSummary
        report={activeReport}
        previousReport={activeReport.source === "guest" ? guestFlow.state.previousReport : null}
        onReaudit={activeReport.source === "guest" ? () => navigate(
          { ...route, view: "entry", check: "", q: "", status: "all" }, { focus: "url" },
        ) : undefined}
        onSeeFix={(checkId) => navigate({ ...route, view: "findings", check: checkId, mode: "review", q: "", status: "all" }, { focus: "finding" })}
        onReviewAll={() => navigate({ ...route, view: "findings", check: "", mode: "review", q: "", status: "all" }, { focus: "heading" })}
        onOpenXray={() => navigate({ ...route, view: "xray", check: "" }, { focus: "xray" })}
      />;
    } else if (activeReport && route.view === "findings") {
      view = <GuestFixList key={route.check} report={activeReport} route={route} onNavigate={navigate}
        onShowOnXray={(checkId) => navigate({ ...route, view: "xray", check: checkId }, { focus: "xray" })} />;
    } else if (activeReport && route.view === "xray") {
      view = <GuestPageXray
        report={activeReport}
        route={route}
        pointerPosition={guestPointerPosition}
        onOpenFix={(checkId) => navigate({ ...route, view: "findings", check: checkId, mode: "review", q: "", status: "all" }, { focus: "finding" })}
        onNavigate={navigate}
      />;
    } else if (activeReport && route.view === "on-page") {
      view = <GuestOnPage report={activeReport} onSeeFix={(checkId) => navigate({ ...route, view: "findings", check: checkId, mode: "review", q: "", status: "all" }, { focus: "finding" })} />;
    } else if (activeReport && route.view === "previews") {
      view = <GuestPreviews report={activeReport} onSeeFix={(checkId) => navigate({ ...route, view: "findings", check: checkId, mode: "review", q: "", status: "all" }, { focus: "finding" })} />;
    } else if (activeReport) {
      view = <section className="guest-report-page guest-lost-report" aria-labelledby="guest-page-unavailable">
        <p className="guest-summary-kicker">Page unavailable</p>
        <h1 id="guest-page-unavailable" tabIndex={-1}>This report page is not part of this review.</h1>
        <button type="button" className="guest-primary-button" onClick={() => navigate({ ...route, view: "overview", check: "" }, { focus: "heading" })}>Return to Summary</button>
      </section>;
    } else {
      view = <LoadingState title="Preparing the report." message="The result is being validated before it is shown." />;
    }
  } else if (route.view === "entry") {
    if (auth.status === "checking") {
      view = <LoadingState title="Checking the sign-in service." message={auth.message} />;
    } else if (auth.status === "signingOut") {
      view = <LoadingState title="Signing out." message={auth.message} />;
    } else if (auth.status !== "authenticated") {
      view = <SignIn available={auth.status === "anonymous"} message={auth.message} onSignIn={signIn}
        onRetry={() => void refreshSession(true)} onOpenDemo={openDemo} />;
    } else {
      view = <PageEntry value={entryValue} setValue={setEntryValue} error={entryError} isAnalyzing={analyzing}
        onSubmit={onSubmitUrl} onOpenDemo={openDemo} />;
    }
  } else if (route.source === "demo" && demo.state === "loading") {
    view = <LoadingState title="Opening the Northstar example." message="Loading the local fixture files. No website request is made." />;
  } else if (route.source === "demo" && demo.state === "error") {
    view = <FixtureRecovery route={route} message={demo.message} onRetry={() => void loadDemo()} onChangePage={openEntry} />;
  } else if (!activeReport && route.source === "live" && auth.status === "checking") {
    view = <LoadingState title="Restoring the secure session." message="The live report is not stored; checking access before returning to URL entry." />;
  } else if (!activeReport && route.source === "live" && auth.status === "signingOut") {
    view = <LoadingState title="Signing out." message={auth.message} />;
  } else if (!activeReport && route.source === "live" && auth.status !== "authenticated") {
    view = <SignIn available={auth.status === "anonymous"} message={auth.message || "This live report is not stored. Sign in and run the analysis again."}
      onSignIn={signIn} onRetry={() => void refreshSession(true)} onOpenDemo={openDemo} />;
  } else if (!activeReport && route.source === "live") {
    view = <LostLiveReport onChangePage={openEntry} />;
  } else if (activeReport) {
    const finding = activeReport.analysis.checks.find((check) => check.id === route.check);
    const viewName: ViewName = route.view;
    const pageView = viewName === "overview" ? (
      <AnalysisOverview report={activeReport} reanalysisMessage={analysisMessage} isReanalyzing={analyzing}
        onReanalyze={reanalyze} onFindings={() => changeView(findingsParent(route))}
        onFinding={(id) => { const check = activeReport.analysis.checks.find((item) => item.id === id); if (check) openFinding(check, false); }} />
    ) : viewName === "findings" ? (
      <Findings report={activeReport} route={route} onRouteChange={navigate} onOpenFinding={openFinding} />
    ) : viewName === "detail" && finding ? (
      <FindingDetail report={activeReport} route={route} finding={finding} onBack={returnToFindings}
        onSelect={(check) => navigate({ ...route, check: check.id }, { replace: true, focus: "heading" })} />
    ) : viewName === "detail" ? (
      <section className="view state-view" aria-labelledby="missing-finding-title">
        <p className="eyebrow">Finding unavailable</p>
        <h1 id="missing-finding-title" tabIndex={-1}>This finding is not in the current report.</h1>
        <p className="entry-intro">The route does not identify a check in this in-memory response.</p>
        <button className="button-link" type="button" onClick={() => changeView(findingsParent(route))}>Return to findings</button>
      </section>
    ) : (
      <section className="view state-view" aria-labelledby="unknown-view-title">
        <p className="eyebrow">Report view unavailable</p>
        <h1 id="unknown-view-title" tabIndex={-1}>Choose a report view.</h1>
        <button className="button-link" type="button" onClick={() => changeView({ ...route, view: "overview" })}>Open overview</button>
      </section>
    );
    view = (
      <>
        <ReportContext report={activeReport} onChangePage={openEntry} />
        <ReportNavigation route={route} navigate={navigate} openFindingCount={findingsViewModel(activeReport).openCount} />
        {pageView}
      </>
    );
  } else {
    view = <LoadingState title="Opening the selected report." message="The report is being restored." />;
  }

  const isDemoRoute = route.source === "demo" && route.view !== "entry";
  const headerSource = auth.status === "checking" ? "Checking session"
    : auth.status === "signingOut" ? "Signing out"
    : isDemoRoute ? demo.state === "error" ? "Example unavailable" : "Fictional example"
      : route.view === "entry" ? auth.status === "authenticated" ? "Protected analysis" : "Sign in"
        : route.source === "live" ? "Live analysis" : "Report unavailable";

  if (guestJourney) {
    return (
      <div className="guest-app" onPointerMove={(event) => {
        if (event.pointerType === "mouse" || event.pointerType === "pen") {
          guestPointerPosition.current = { x: event.clientX, y: event.clientY };
        }
      }}>
        <a className="skip-link" href="#main-content" tabIndex={0}>Skip to page content</a>
        <GuestNavigation
          route={route}
          openCount={activeReport ? findingsViewModel(activeReport).openCount : 0}
          hasReport={route.view !== "entry" && Boolean(activeReport)}
          onNavigate={navigate}
          onNewAudit={openGuestHome}
          onOperator={openOperatorEntry}
        >{view}</GuestNavigation>
        <footer className="guest-footer">
          <span>Guest reports stay in this tab until reload.</span>
          <span>Audits inspect the HTML returned by the server.</span>
        </footer>
      </div>
    );
  }

  return (
    <>
      <a className="skip-link" href="#main-content" tabIndex={0}>Skip to review</a>
      <Masthead source={headerSource} username={auth.status === "authenticated" ? auth.session.user.username : undefined}
        onOpenEntry={openEntry} onLogout={() => void signOut()} />
      <main id="main-content" className="page-shell" tabIndex={-1}>
        {globalMessage && <p className="report-error" role="alert">{globalMessage}</p>}
        {view}
      </main>
      <footer className="site-footer">
        <span>Evidence first. Interpretation labelled.</span>
        <span>{isDemoRoute ? "This local example makes no website or AI request." : "Live reports are in-memory only; deterministic analysis does not use AI."}</span>
      </footer>
    </>
  );
}
