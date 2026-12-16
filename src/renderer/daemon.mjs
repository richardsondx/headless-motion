// Browser daemon (U2): one persistent Chromium for many renders.
//
// The renderer launches Chromium once per render today, which costs 11 to
// 23 s of launch plus ready time on every render (combined-plan.md item 2).
// This module keeps one Chromium alive across renders and hands it to the
// renderer over CDP, so a render pays only a fresh page plus setContent.
//
// How it works:
//   node src/renderer/daemon.mjs start    launch Chromium (if not already
//                                         running) and write the state file
//   node src/renderer/daemon.mjs stop     close the browser, stop the daemon
//   node src/renderer/daemon.mjs status   say whether the daemon answers
//   HME_DAEMON=1 node src/renderer/cli.mjs render ...   use the daemon
//
// The daemon supervisor (_serve) owns the Playwright browser object and
// the state file (~/.cache/headless-motion/daemon/daemon.json). A render
// connects with chromium.connectOverCDP(wsEndpoint) and creates FRESH
// pages (fresh contexts) for its scene, exactly as a cold render does;
// it closes only those contexts at the end and never closes the shared
// browser. A stale page can therefore never leak DOM, fonts, or GSAP
// state into the next scene: there is no reused page, only a reused
// browser process. The frame-hash check in test B is the proof.
//
// Failure mode: if the daemon is not running, or the connect fails, the
// render fails loudly as BROWSER_LAUNCH. There is deliberately NO silent
// cold fallback: a fallback would hide a dead daemon and corrupt any
// cold-versus-daemon comparison. A cold render is still the default
// whenever HME_DAEMON is not "1".
//
// This file is a Node-side harness, never in the pixel path: it holds no
// scene, seeks no frame, and writes nothing the render report hashes.
// It is listed in lint-determinism.mjs HARNESS_FILES for that reason
// (it needs a sleep for its poll loops, like cli.mjs and retry.mjs).
import { spawn, execFile } from "node:child_process";
import { existsSync, readFileSync, renameSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, dirname } from "node:path";
import { createConnection } from "node:net";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { writeFileRetryAsync, mkdirRetryAsync, sleep } from "./retry.mjs";

// Mirror of render.mjs: same launch flags, so a daemon render runs the
// same Chromium with the same flags as a cold render. Kept as a copy,
// not an import, because render.mjs imports this module for
// connectDaemon and an import the other way would be a cycle.
export const DAEMON_CHROME_ARGS = ["--disable-gpu", "--disable-partial-raster", "--font-render-hinting=none", "--force-color-profile=srgb", "--disable-lcd-text", "--hide-scrollbars", "--no-sandbox", "--force-device-scale-factor=1"];
export const DAEMON_PORT_FIRST = 9222;
export const DAEMON_PORT_LAST = 9231;
export const DAEMON_ENV_VAR = "HME_DAEMON";

export function daemonStateDir() {
  return resolve(homedir(), ".cache", "headless-motion", "daemon");
}

export function daemonStatePath() {
  return resolve(daemonStateDir(), "daemon.json");
}

export function daemonProfileDir() {
  return resolve(daemonStateDir(), "profile");
}

/** Newest cached full Chromium, or undefined when the cache is empty. */
export function findChrome() {
  const base = resolve(homedir(), ".cache", "ms-playwright");
  if (!existsSync(base)) return undefined;
  const dirs = readdirSync(base).filter((d) => d.startsWith("chromium-")).sort().reverse();
  for (const d of dirs) {
    const cand = resolve(base, d, "chrome-linux64", "chrome");
    if (existsSync(cand)) return cand;
  }
  return undefined;
}

export function daemonOn() {
  return process.env[DAEMON_ENV_VAR] === "1";
}

export function readDaemonState() {
  const path = daemonStatePath();
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    if (!parsed || typeof parsed !== "object" || typeof parsed.wsEndpoint !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeDaemonState(state) {
  await mkdirRetryAsync(daemonStateDir(), { recursive: true });
  const tmp = resolve(daemonStateDir(), `daemon.json.tmp-${process.pid}`);
  await writeFileRetryAsync(tmp, JSON.stringify(state, null, 2) + "\n");
  renameSync(tmp, daemonStatePath());
}

// Probe the DevTools HTTP endpoint. Returns the parsed /json/version
// body, or null when nothing answers there.
export async function probeDaemonHttp(httpPort, timeoutMs = 5000) {
  try {
    const res = await fetch(`http://127.0.0.1:${httpPort}/json/version`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// Is a TCP port free to listen on? A refused connection means free;
// anything else (accepted, or an error other than refused) means busy.
function portFree(port) {
  return new Promise((resolveFree) => {
    const sock = createConnection({ host: "127.0.0.1", port });
    sock.on("connect", () => { sock.destroy(); resolveFree(false); });
    sock.on("error", (e) => { sock.destroy(); resolveFree(e.code === "ECONNREFUSED"); });
  });
}

async function pickPort() {
  for (let port = DAEMON_PORT_FIRST; port <= DAEMON_PORT_LAST; port++) {
    if (await portFree(port)) return port;
  }
  throw new Error(`no free daemon port in ${DAEMON_PORT_FIRST}-${DAEMON_PORT_LAST}`);
}

// Kill any Chromium still holding this daemon's profile directory, for
// the case where the supervisor died without closing the browser (for
// example SIGKILL). The pattern is the profile path, which appears in
// the browser's own command line and in no other process here.
function killProfileChromium() {
  return new Promise((resolveKill) => {
    execFile("pkill", ["-f", `--user-data-dir=${daemonProfileDir()}`], () => resolveKill());
  });
}

/**
 * Connect to the running daemon browser. Throws an object
 * {code: "DAEMON_UNAVAILABLE"|"DAEMON_PROBE"|"DAEMON_CONNECT", message}
 * when there is no daemon to connect to. Callers (render.mjs) turn this
 * into a BROWSER_LAUNCH failure; there is no cold fallback.
 */
export async function connectDaemon() {
  const state = readDaemonState();
  if (!state) throw { code: "DAEMON_UNAVAILABLE", message: "no daemon state file; start the daemon first: node src/renderer/daemon.mjs start" };
  const version = await probeDaemonHttp(state.httpPort);
  if (!version || typeof version.webSocketDebuggerUrl !== "string") {
    throw { code: "DAEMON_PROBE", message: `daemon state exists but nothing answers on port ${state.httpPort}; the daemon is stale, stop and restart it` };
  }
  try {
    const browser = await chromium.connectOverCDP(version.webSocketDebuggerUrl);
    return browser;
  } catch (e) {
    throw { code: "DAEMON_CONNECT", message: `connectOverCDP failed: ${String(e.message || e)}` };
  }
}

// Supervisor: launch Chromium, publish the state file, and stay alive
// until the browser disconnects or the process gets SIGTERM/SIGINT.
// This function never returns while the daemon is up.
export async function serveDaemon() {
  const httpPort = await pickPort();
  const chromePath = process.env.CHROME_PATH || findChrome();
  // Playwright refuses --user-data-dir in launch() args, so the daemon
  // uses launchPersistentContext with the profile dir as its first
  // argument. The default context it creates is never used by a render:
  // renders create fresh contexts through browser.newPage(), so nothing
  // stored in the default context (cookies, storage) can leak into a
  // scene. The profile dir pins the browser process for cleanup: the
  // stop path kills Chromium by this path when the supervisor dies
  // without closing the browser.
  const args = [...DAEMON_CHROME_ARGS, `--remote-debugging-port=${httpPort}`];
  let context;
  let launchErr = null;
  for (let attempt = 0; attempt < 3 && !context; attempt++) {
    try {
      context = await chromium.launchPersistentContext(daemonProfileDir(), { executablePath: chromePath, args, headless: true });
    } catch (e) {
      launchErr = e;
      if (attempt < 2) await sleep(2000);
    }
  }
  if (!context) throw new Error(`daemon browser launch failed: ${String(launchErr?.message || launchErr)}`);
  const browser = context.browser();
  if (!browser) {
    await context.close().catch(() => {});
    throw new Error("daemon browser launch failed: persistent context has no browser");
  }
  const version = await probeDaemonHttp(httpPort, 15000);
  if (!version || typeof version.webSocketDebuggerUrl !== "string") {
    await browser.close().catch(() => {});
    throw new Error(`daemon browser launched but /json/version never answered on port ${httpPort}`);
  }
  await writeDaemonState({
    wsEndpoint: version.webSocketDebuggerUrl,
    httpPort,
    browserVersion: version.Browser || null,
    chromeVersion: browser.version(),
    daemonPid: process.pid,
    profileDir: daemonProfileDir(),
  });
  let closing = false;
  const shutdown = async (code) => {
    if (closing) return;
    closing = true;
    await browser.close().catch(() => {});
    try {
      rmSync(daemonStatePath(), { force: true });
    } catch { /* best effort */ }
    process.exit(code);
  };
  process.on("SIGTERM", () => { shutdown(0); });
  process.on("SIGINT", () => { shutdown(0); });
  browser.on("disconnected", () => {
    // The browser died under us. Clear the state so the next start
    // does not mistake it for a live daemon, then exit nonzero.
    try {
      rmSync(daemonStatePath(), { force: true });
    } catch { /* best effort */ }
    process.exit(1);
  });
  // Stay alive. The process exits only through shutdown or disconnect.
  await new Promise(() => {});
}

export function parseDaemonArgs(argv) {
  const cmd = argv[0] || "";
  if (["start", "stop", "status", "restart", "_serve"].includes(cmd)) return { command: cmd };
  return { command: null, error: `unknown daemon command "${cmd}", use start, stop, status, or restart` };
}

async function waitForState(predicate, attempts, delayMs) {
  for (let i = 0; i < attempts; i++) {
    if (predicate(readDaemonState())) return true;
    await sleep(delayMs);
  }
  return predicate(readDaemonState());
}

async function waitForPidExit(pid, attempts, delayMs) {
  for (let i = 0; i < attempts; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await sleep(delayMs);
  }
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
}

export async function startDaemon() {
  const existing = readDaemonState();
  if (existing) {
    const live = await probeDaemonHttp(existing.httpPort);
    if (live) {
      console.log(`daemon already running: pid ${existing.daemonPid} port ${existing.httpPort} chrome ${existing.chromeVersion || "?"}`);
      return 0;
    }
    console.log("stale daemon state found (nothing answers); clearing it and starting fresh");
    try {
      rmSync(daemonStatePath(), { force: true });
    } catch { /* best effort */ }
    await killProfileChromium();
  }
  const here = fileURLToPath(import.meta.url);
  const child = spawn(process.execPath, [here, "_serve"], { detached: true, stdio: "ignore" });
  child.unref();
  const ready = await waitForState((s) => {
    if (!s) return false;
    return true;
  }, 60, 1000);
  if (!ready) {
    console.error("daemon did not write its state file within 60 s");
    return 1;
  }
  const state = readDaemonState();
  const live = await probeDaemonHttp(state.httpPort);
  if (!live) {
    console.error(`daemon wrote state but nothing answers on port ${state.httpPort}`);
    return 1;
  }
  console.log(`daemon started: pid ${state.daemonPid} port ${state.httpPort} chrome ${state.chromeVersion || "?"}`);
  return 0;
}

export async function stopDaemon() {
  const state = readDaemonState();
  if (!state) {
    console.log("daemon not running (no state file)");
    await killProfileChromium();
    return 0;
  }
  const live = await probeDaemonHttp(state.httpPort);
  if (!live && state.daemonPid) {
    console.log("daemon state is stale (nothing answers); clearing it");
    try {
      rmSync(daemonStatePath(), { force: true });
    } catch { /* best effort */ }
    await killProfileChromium();
    return 0;
  }
  if (state.daemonPid) {
    try {
      process.kill(state.daemonPid, "SIGTERM");
    } catch {
      // Already gone; fall through to cleanup.
    }
    const exited = await waitForPidExit(state.daemonPid, 10, 1000);
    if (!exited) {
      console.error(`daemon pid ${state.daemonPid} ignored SIGTERM; sending SIGKILL`);
      try {
        process.kill(state.daemonPid, "SIGKILL");
      } catch { /* already gone */ }
      await waitForPidExit(state.daemonPid, 5, 1000);
    }
  }
  await killProfileChromium();
  try {
    rmSync(daemonStatePath(), { force: true });
  } catch { /* best effort */ }
  console.log("daemon stopped");
  return 0;
}

export async function statusDaemon() {
  const state = readDaemonState();
  if (!state) {
    console.log("daemon not running (no state file)");
    return 1;
  }
  const live = await probeDaemonHttp(state.httpPort);
  if (!live) {
    console.log(`daemon NOT RUNNING: stale state (pid ${state.daemonPid}, port ${state.httpPort}, nothing answers)`);
    return 1;
  }
  console.log(`daemon running: pid ${state.daemonPid} port ${state.httpPort} chrome ${state.chromeVersion || "?"} browser ${live.Browser || "?"}`);
  return 0;
}

async function main(argv) {
  const { command, error } = parseDaemonArgs(argv);
  if (!command) {
    console.error(error);
    console.error("usage: node src/renderer/daemon.mjs start|stop|status|restart");
    return 2;
  }
  if (command === "_serve") {
    await serveDaemon();
    return 0;
  }
  if (command === "start") return startDaemon();
  if (command === "stop") return stopDaemon();
  if (command === "status") return statusDaemon();
  if (command === "restart") {
    const code = await stopDaemon();
    if (code !== 0) return code;
    return startDaemon();
  }
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2));
}
