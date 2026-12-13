import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout } from "node:timers/promises";

const python = process.env.SPHEREX_PYTHON ?? (
  process.platform === "win32" ? "backend/.venv/Scripts/python.exe" : "backend/.venv/bin/python"
);
if (!process.env.SPHEREX_PYTHON && !existsSync(python)) {
  console.error("Set up backend/.venv and install requirements.txt first. See README.md.");
  process.exit(1);
}

const children = [];
const stopping = new AbortController();

function stop(code) {
  if (stopping.signal.aborted) return;
  process.exitCode = code;
  stopping.abort();
  for (const child of children) child.kill();
}

function launch(command, args) {
  const child = spawn(command, args, { stdio: "inherit" });
  children.push(child);
  child.on("error", (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on("exit", (code) => stop(code ?? 1));
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const api = "http://127.0.0.1:8000/healthz";
const occupied = await fetch(api, { signal: AbortSignal.timeout(500) }).catch(() => null);
if (occupied) {
  console.error("Port 8000 already has an HTTP server. Stop it before running npm run dev.");
  process.exit(1);
}

launch(python, ["-B", "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000"]);

try {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && !stopping.signal.aborted) {
    const response = await fetch(api, {
      signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(500)]),
    }).catch(() => null);
    if (response?.ok) {
      launch(process.execPath, ["node_modules/vite/bin/vite.js", ...process.argv.slice(2)]);
      break;
    }
    await setTimeout(200, undefined, { signal: stopping.signal });
  }
  if (!stopping.signal.aborted && children.length === 1) {
    console.error("FastAPI did not become ready within 30 seconds.");
    stop(1);
  }
} catch (error) {
  if (!stopping.signal.aborted) {
    console.error(error.message);
    stop(1);
  }
}
