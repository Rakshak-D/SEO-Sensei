// Start the API and the web app together for local work: npm run studio
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(web, "..");
const python = [join(root, ".venv/Scripts/python.exe"), join(root, ".venv/bin/python")].find(existsSync);
if (!python) {
  console.error("No .venv found. Create it first: see \"Local startup\" in README.md.");
  process.exit(1);
}

// Loopback only. These values never apply to a container or a deployment.
const settings = {
  APP_ENV: "development",
  GUEST_AUDITS_ENABLED: "true",
  GUEST_CRAWL_ENABLED: "true",
  GUEST_AI_ENABLED: "true",
  GUEST_APP_ORIGIN: "https://localhost:5173",
  GUEST_TURNSTILE_TEST_MODE: "true",
  TRUSTED_PROXY_NETWORKS: "127.0.0.1/32",
  GUEST_CRAWL_MAX_PAGES: process.env.GUEST_CRAWL_MAX_PAGES ?? "60",
  GUEST_CRAWLS_PER_VISITOR_PER_HOUR: "60",
  GUEST_AI_PER_VISITOR_PER_HOUR: "100",
};

const children = [
  spawn(python, ["-m", "uvicorn", "backend.app.main:app", "--host", "127.0.0.1", "--port", "8000", "--no-proxy-headers", "--reload", "--reload-dir", "backend"], {
    cwd: root, stdio: "inherit", env: { ...process.env, ...settings },
  }),
  spawn(process.execPath, [join(web, "node_modules/vite/bin/vite.js"), "--port", "5173", "--strictPort"], {
    cwd: web, stdio: "inherit",
  }),
];

let closing = false;
function stop(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
