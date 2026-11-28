#!/usr/bin/env node
// Runs the whole stack locally: Azurite (Blob + Queue), the engine API and worker, and the web app.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const engine = join(root, "services/engine");

if (!existsSync(join(root, "apps/web/.env.local")) || !existsSync(join(engine, ".env"))) {
  console.error("Missing env files. Run `pnpm setup:dev` first.");
  process.exit(1);
}

const colors = ["\x1b[36m", "\x1b[35m", "\x1b[33m", "\x1b[32m"];
const children = [];

function run(name, command, args, options = {}) {
  const color = colors[children.length % colors.length];
  const child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
  const prefix = `${color}${name.padEnd(7)}\x1b[0m │ `;
  const pipe = (stream, out) => {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) out.write(prefix + line + "\n");
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("exit", (code) => {
    console.log(`${prefix}exited with ${code}`);
    shutdown(code ?? 1);
  });
  children.push(child);
  return child;
}

let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

function waitForPort(port) {
  return new Promise((resolve) => {
    const attempt = () => {
      const socket = connect(port, "127.0.0.1", () => {
        socket.end();
        resolve();
      });
      socket.on("error", () => setTimeout(attempt, 200));
    };
    attempt();
  });
}

const python = { cwd: engine, env: { ...process.env, PYTHONPATH: "src" } };
const azuriteDir = join(root, ".local/azurite");
mkdirSync(azuriteDir, { recursive: true });

run("storage", join(root, "node_modules/.bin/azurite"), [
  "--silent",
  "--skipApiVersionCheck",
  "--loose",
  "--location",
  azuriteDir,
  "--blobHost",
  "127.0.0.1",
  "--queueHost",
  "127.0.0.1",
  "--tableHost",
  "127.0.0.1",
]);
await Promise.all([waitForPort(10000), waitForPort(10001)]);
const setup = spawnSync(
  "uv",
  ["run", "python", "-m", "stepwise_engine.cli", "dev-setup", "--origin", "http://localhost:3100"],
  {
    ...python,
    stdio: "inherit",
  },
);
if (setup.status !== 0) shutdown(1);

// --ci: no file watching. In CI nothing edits the code, and a reload (the API restarts when
// Python writes its bytecode cache) can cut off a request in the middle of a test.
const ci = process.argv.includes("--ci");
run(
  "engine",
  "uv",
  ["run", "python", "-m", "stepwise_engine.cli", "serve", ...(ci ? [] : ["--reload"])],
  python,
);
// The worker restarts on code changes, like the API (watchfiles ships with uvicorn[standard]).
run(
  "worker",
  "uv",
  ci
    ? ["run", "python", "-m", "stepwise_engine.cli", "worker"]
    : ["run", "watchfiles", "--filter", "python", "python -m stepwise_engine.cli worker", "src"],
  python,
);
run("web", "pnpm", ["--filter", "@stepwise/web", "dev"], { cwd: root });
