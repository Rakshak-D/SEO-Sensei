import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { Agent, request } from "node:https";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";

const [caFile, apiContainer, outputFile, mode] = process.argv.slice(2);
if (!caFile || !/^[0-9a-f]{12,64}$/.test(apiContainer ?? "") || !outputFile || ![undefined, "smoke"].includes(mode)) {
  throw new Error("Usage: node measure_phase2d_load.mjs <caddy-ca> <api-container-id> <new-result.json> [smoke]");
}
const agent = new Agent({ ca: readFileSync(caFile), keepAlive: true, maxSockets: 20 });
const appHost = "seo-sensei.localhost";
const apiHost = "seo-sensei-api.localhost";
const fixture = "http://phase2d-load.test:8129";
const exec = promisify(execFile);

function call(host, path, { payload, headers } = {}) {
  const started = performance.now();
  const body = payload && JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: "127.0.0.1", servername: host, port: 8443, agent, path,
      method: body ? "POST" : "GET",
      headers: {
        host: `${host}:8443`,
        "accept-encoding": "gzip",
        ...(body && { "content-type": "application/json", "content-length": Buffer.byteLength(body) }),
        ...headers,
      },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => {
        try {
          const wire = Buffer.concat(chunks);
          const json = res.headers["content-encoding"] === "gzip" ? gunzipSync(wire) : wire;
          resolve({ status: res.statusCode, headers: res.headers, data: JSON.parse(json),
            wireBytes: wire.length, jsonBytes: json.length, ms: performance.now() - started });
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on("error", reject);
    req.setTimeout(20_000, () => req.destroy(new Error("Local request timed out")));
    req.end(body || undefined);
  });
}

function latency(samples) {
  if (!samples.length) return null;
  const ordered = [...samples].sort((left, right) => left - right);
  const point = (fraction) => +ordered[Math.ceil(fraction * ordered.length) - 1].toFixed(2);
  return { p50: point(0.5), p95: point(0.95), p99: point(0.99), max: point(1) };
}

function successfulAudit(response, url) {
  return response.status === 200 && response.data.final_url === url && response.data.checks?.length === 23
    && Number.isInteger(response.data.deterministic_score?.overall_score) && response.data.fetch?.status_code === 200;
}

function audit(url) {
  return call(apiHost, "/analyse-url", {
    headers: { authorization: "Bearer phase2d-integration-only-token" },
    payload: { url, include_ai_recommendations: false },
  });
}

async function measure(concurrency, seconds, fixturePath = "/audit") {
  const url = fixture + fixturePath;
  const started = performance.now();
  const deadline = started + seconds * 1000;
  const attempts = [];
  const readiness = [];
  const dockerSamples = [];
  const workers = Array.from({ length: concurrency }, async () => {
    while (performance.now() < deadline) {
      try {
        const response = await audit(url);
        if (successfulAudit(response, url)) {
          attempts.push({ status: 200, ms: response.ms, fetchMs: response.data.fetch.elapsed_time * 1000,
            htmlBytes: response.data.fetch.bytes_read, jsonBytes: response.jsonBytes, wireBytes: response.wireBytes });
        } else {
          attempts.push({ status: response.status === 200 ? "invalid_report" : String(response.status) });
        }
      } catch (error) {
        attempts.push({ status: error.code || error.name });
      }
    }
  });
  let missedReadinessSamples = 0;
  const readinessProbe = (async () => {
    for (let second = 0; second < seconds; second++) {
      const scheduled = started + second * 1000;
      const remaining = scheduled - performance.now();
      if (remaining > 0) await delay(remaining);
      const dispatched = performance.now();
      if (dispatched >= scheduled + 1000) {
        missedReadinessSamples++;
        continue;
      }
      try {
        const result = await call(apiHost, "/ready");
        readiness.push({
          ms: result.ms,
          scheduledMs: performance.now() - scheduled,
          ok: result.status === 200 && result.data.status === "ok",
        });
      } catch {
        readiness.push({ ok: false });
      }
    }
  })();
  const resourceProbe = (async () => {
    while (performance.now() < deadline) {
      const { stdout } = await exec("docker", ["stats", "--no-stream", "--format", "{{.CPUPerc}} {{.MemUsage}}", apiContainer],
        { timeout: 7000 });
      dockerSamples.push(stdout.trim());
      await delay(Math.min(4000, Math.max(0, deadline - performance.now())));
    }
  })();
  const workerTime = Promise.all(workers).then(() => (performance.now() - started) / 1000);
  const [elapsedSeconds] = await Promise.all([workerTime, readinessProbe, resourceProbe]);
  const successful = attempts.filter((sample) => sample.status === 200);
  const failures = attempts.filter((sample) => sample.status !== 200);
  const successfulReadiness = readiness.filter((sample) => sample.ok);
  return {
    fixturePath, concurrency, windowSeconds: seconds, elapsedSeconds: +elapsedSeconds.toFixed(2),
    requests: attempts.length, successful: successful.length,
    successfulPerSecond: +(successful.length / elapsedSeconds).toFixed(2),
    errors: Object.fromEntries(Object.entries(Object.groupBy(failures, (sample) => sample.status))
      .map(([status, samples]) => [status, samples.length])),
    latencyMs: latency(successful.map((sample) => sample.ms)),
    fetchMs: latency(successful.map((sample) => sample.fetchMs)),
    sizesBytes: successful.length ? { sourceHtml: successful[0].htmlBytes,
      reportJson: successful[0].jsonBytes, responseWire: successful[0].wireBytes } : null,
    readiness: {
      plannedSamples: seconds,
      samples: readiness.length,
      missed: missedReadinessSamples,
      failures: readiness.length - successfulReadiness.length,
      latencyMs: latency(successfulReadiness.map((sample) => sample.ms)),
      scheduledLatencyMs: latency(successfulReadiness.map((sample) => sample.scheduledMs)),
    },
    dockerApiSamples: dockerSamples,
  };
}

async function guestBurst() {
  const url = fixture + "/admission";
  const visitors = await Promise.all(Array.from({ length: 4 }, async () => {
    const session = await call(appHost, "/api/guest/v1/session");
    const cookie = session.headers["set-cookie"]?.[0]?.split(";", 1)[0];
    if (session.status !== 200 || !cookie || !session.data.csrf_token || session.data.bot_check_required !== false) {
      throw new Error("Disposable guest setup failed.");
    }
    return { cookie, "x-csrf-token": session.data.csrf_token, origin: `https://${appHost}:8443` };
  }));
  const submit = (headers) => call(appHost, "/api/guest/v1/analyse-url", { headers, payload: { url } });
  const results = await Promise.all(visitors.map(submit));
  const rejected = results.findIndex((response) => response.status === 429);
  const retryAfterSeconds = results.filter((response) => response.status === 429)
    .map((response) => Number(response.headers["retry-after"]));
  const retryDelay = Math.max(...retryAfterSeconds);
  let recovered = false;
  if (rejected >= 0 && retryDelay > 0 && retryDelay <= 5) {
    await delay(retryDelay * 1000);
    recovered = successfulAudit(await submit(visitors[rejected]), url);
  }
  return {
    statuses: results.map((response) => response.status).sort(),
    validReports: results.filter((response) => successfulAudit(response, url)).length,
    retryAfterSeconds,
    rejectedVisitorRecovered: recovered,
  };
}

const phases = mode === "smoke" ? [[1, 2], [2, 2, "/large"]]
  : [[1, 15], [4, 60], [8, 90], [4, 30, "/large"]];
try {
  const guest = await guestBurst();
  const results = [];
  for (const phase of phases) {
    const result = await measure(...phase);
    results.push(result);
    console.info(JSON.stringify({ ...result, dockerApiSamples: result.dockerApiSamples.length }));
  }
  const lexicalUrl = fixture + "/lexical";
  const lexicalResponse = await audit(lexicalUrl);
  const signals = lexicalResponse.data.lexical_signals;
  const lexical = {
    status: lexicalResponse.status,
    validReport: successfulAudit(lexicalResponse, lexicalUrl),
    visibleWords: signals?.visible_word_count,
    solarCount: signals?.frequent_terms?.find(({ term }) => term === "solar")?.count,
    termLengths: signals?.frequent_terms?.map(({ term }) => [...term].length),
  };
  writeFileSync(outputFile, JSON.stringify({ node: process.version, guest, phases: results, lexical }, null, 2) + "\n", { flag: "wx" });
  if (guest.statuses.join(",") !== "200,200,429,429" || guest.validReports !== 2
    || !guest.rejectedVisitorRecovered || guest.retryAfterSeconds.some((seconds) => !(seconds > 0))
    || !lexical.validReport || lexical.visibleWords !== 100_003 || lexical.solarCount !== 100_001
    || lexical.termLengths?.join(",") !== "5,80"
    || results.some((phase) => !phase.successful || Object.keys(phase.errors).length || !phase.readiness.samples
      || phase.readiness.failures || !phase.dockerApiSamples.length)) {
    process.exitCode = 1;
  }
} finally {
  agent.destroy();
}
