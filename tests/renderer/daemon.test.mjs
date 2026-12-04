// Daemon tests: no browser is launched here. The live proof that a
// daemon render matches a cold render frame for frame is test B in the
// run folder (units/U2), not this suite.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  parseDaemonArgs,
  daemonStateDir,
  daemonStatePath,
  daemonProfileDir,
  readDaemonState,
  connectDaemon,
  probeDaemonHttp,
  daemonOn,
  DAEMON_PORT_FIRST,
  DAEMON_PORT_LAST,
} from "../../src/renderer/daemon.mjs";

test("daemon CLI args: start, stop, status, restart, _serve parse; anything else is an error", () => {
  for (const cmd of ["start", "stop", "status", "restart", "_serve"]) {
    assert.equal(parseDaemonArgs([cmd]).command, cmd);
  }
  assert.equal(parseDaemonArgs(["bogus"]).command, null);
  assert.match(parseDaemonArgs(["bogus"]).error, /unknown daemon command/);
  assert.equal(parseDaemonArgs([]).command, null);
});

test("daemon state lives under ~/.cache/headless-motion/daemon", () => {
  assert.match(daemonStateDir(), /\.cache\/headless-motion\/daemon$/);
  assert.equal(daemonStatePath(), `${daemonStateDir()}/daemon.json`);
  assert.equal(daemonProfileDir(), `${daemonStateDir()}/profile`);
  assert.ok(DAEMON_PORT_FIRST >= 1024 && DAEMON_PORT_LAST > DAEMON_PORT_FIRST);
});

test("daemonOn follows HME_DAEMON=1 only", () => {
  const prev = process.env.HME_DAEMON;
  try {
    process.env.HME_DAEMON = "1";
    assert.equal(daemonOn(), true);
    process.env.HME_DAEMON = "0";
    assert.equal(daemonOn(), false);
    delete process.env.HME_DAEMON;
    assert.equal(daemonOn(), false);
  } finally {
    if (prev === undefined) delete process.env.HME_DAEMON;
    else process.env.HME_DAEMON = prev;
  }
});

test("probeDaemonHttp returns null when nothing answers on the port", async () => {
  // Port 59999 is not a daemon port; nothing should answer there.
  const result = await probeDaemonHttp(59999, 2000);
  assert.equal(result, null);
});

test("readDaemonState is null and connectDaemon fails DAEMON_UNAVAILABLE when no daemon runs", { skip: existsSync(daemonStatePath()) ? "a daemon state file exists; the no-daemon case cannot be tested while it does" : false }, async () => {
  assert.equal(readDaemonState(), null);
  await assert.rejects(
    () => connectDaemon(),
    (e) => e.code === "DAEMON_UNAVAILABLE" && /start the daemon/.test(e.message),
  );
});
