/**
 * Startup maintenance toggles regression tests.
 * Run directly: node test/auto-maintenance.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { autoUpdateIfNeeded, snapshotPluginDirs, rollbackPluginSnapshot } from "../lib/update.js";
import { autoRevertToCleanOfficial, hasMissingRequiredPatch } from "../lib/auto-revert.js";
import { STATE_FILE_NAMES, readRevertedMarker } from "../lib/state-reset.js";

test("autoUpdateIfNeeded: disabled does not probe; enabled reports up-to-date timestamp", async () => {
  let checks = 0;
  let applies = 0;
  const apply = async () => { applies += 1; };
  let r = await autoUpdateIfNeeded({
    flags: { autoUpdateOnStart: false, autoApplyOnStart: true },
    check: async () => { checks += 1; return { hasUpdate: true }; }, apply,
  });
  assert.equal(r.skipped, "disabled");
  assert.equal(checks, 0);
  assert.equal(applies, 0);
  r = await autoUpdateIfNeeded({
    flags: { autoUpdateOnStart: true, autoApplyOnStart: false },
    check: async () => { checks += 1; return { hasUpdate: false, remoteVersion: "1.1.92" }; }, apply,
  });
  assert.equal(r.ok, true);
  assert.equal(r.checked, true);
  assert.equal(r.skipped, "up-to-date");
  assert.ok(r.checkedAt);
  assert.equal(checks, 1);
  assert.equal(applies, 0);
});

test("autoUpdateIfNeeded: check-only never applies; both enabled stages with expected version", async () => {
  let applies = 0;
  const update = { hasUpdate: true, remoteVersion: "1.1.93", updateTarget: "master", channel: "stable" };
  let r = await autoUpdateIfNeeded({
    flags: { autoUpdateOnStart: true, autoApplyOnStart: false },
    check: async () => update,
    apply: async () => { applies += 1; return { ok: true, applied: true }; },
  });
  assert.equal(r.skipped, "auto-apply-disabled");
  assert.equal(r.available, true);
  assert.equal(applies, 0);
  let seen = null;
  r = await autoUpdateIfNeeded({
    flags: { autoUpdateOnStart: true, autoApplyOnStart: true },
    check: async () => update,
    jobs: [],
    apply: async (jobs, options) => { applies += 1; seen = options; return { ok: true, applied: true, restartAfter: true }; },
  });
  assert.equal(r.ok, true);
  assert.equal(r.applied, true);
  assert.equal(r.restartAfter, true);
  assert.equal(applies, 1);
  assert.equal(seen.auto, true);
  assert.equal(seen.expectedVersion, "1.1.93");
});

test("autoUpdateIfNeeded: check/apply failures are recorded without throwing or claiming success", async () => {
  const flags = { autoUpdateOnStart: true, autoApplyOnStart: true };
  let r = await autoUpdateIfNeeded({ flags, check: async () => { throw new Error("network down"); }, apply: async () => ({ ok: true }) });
  assert.equal(r.ok, false);
  assert.equal(r.skipped, "check-failed");
  assert.match(r.error, /network down/);
  r = await autoUpdateIfNeeded({
    flags, jobs: [],
    check: async () => ({ hasUpdate: true, remoteVersion: "1.1.93", updateTarget: "master" }),
    apply: async () => { throw new Error("checksum mismatch"); },
  });
  assert.equal(r.ok, false);
  assert.equal(r.applied, false);
  assert.equal(r.skipped, "apply-failed");
  assert.match(r.error, /checksum mismatch/);
});

test("staged update snapshot rolls back overwritten, deleted or newly added files", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-upd-rollback-"));
  try {
    fs.mkdirSync(path.join(dir, "lib"));
    fs.writeFileSync(path.join(dir, "package.json"), '{"name":"dsh-purge","version":"1.1.92"}');
    fs.writeFileSync(path.join(dir, "lib", "index.js"), "old-index");
    fs.writeFileSync(path.join(dir, "client.js"), "old-client");
    const snap = await snapshotPluginDirs([dir, dir]);
    fs.writeFileSync(path.join(dir, "lib", "index.js"), "new-index");
    fs.writeFileSync(path.join(dir, "package.json"), '{"name":"dsh-purge","version":"1.1.93"}');
    fs.writeFileSync(path.join(dir, "lib", "new-only.js"), "new-only");
    fs.rmSync(path.join(dir, "client.js"));
    const rb = await rollbackPluginSnapshot(snap);
    assert.equal(rb.ok, true);
    assert.equal(fs.readFileSync(path.join(dir, "lib", "index.js"), "utf8"), "old-index");
    assert.equal(fs.readFileSync(path.join(dir, "client.js"), "utf8"), "old-client");
    assert.match(fs.readFileSync(path.join(dir, "package.json"), "utf8"), /1\.1\.92/);
    assert.equal(fs.existsSync(path.join(dir, "lib", "new-only.js")), false);
    fs.rmSync(snap.root, { recursive: true, force: true });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("missing-patch detection catches mandatory partial loss and ignores optional drift", () => {
  const patches = [{ id: 1, optional: false }, { id: 2, optional: false }, { id: 3, optional: true }, { id: 4, optional: false }];
  const applies = (p) => p.id !== 4;
  const status = { 1: "applied", 2: "applied", 3: "drifted", 4: "pending" };
  assert.equal(hasMissingRequiredPatch(status, { patches, applies }), false);
  assert.equal(hasMissingRequiredPatch({ ...status, 2: "pending" }, { patches, applies }), true);
  assert.equal(hasMissingRequiredPatch({ ...status, 2: "drifted" }, { patches, applies }), true);
});

test("autoRevertOnMissing restores patched files, clears stamps, and marks archive restored", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "purge-autorevert-"));
  try {
    const home = path.join(tmp, "home");
    const aiBase = path.join(tmp, "resources", "app", "node_modules", "@deepseek-ai");
    const dir = path.join(aiBase, "dsh-system-prompt", "lib");
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(path.join(home, "dsh-purge"), { recursive: true });
    fs.writeFileSync(path.join(dir, "index.js"), "patched half state");
    fs.writeFileSync(path.join(dir, "index.js.dshpurge.bak"), "official original bytes");
    fs.writeFileSync(path.join(home, "dsh-purge", STATE_FILE_NAMES.applied), '{"version":"1.1.92","sha":"apply:1.1.92"}');
    fs.writeFileSync(path.join(home, "dsh-purge", STATE_FILE_NAMES.installedRev), "apply:1.1.92");
    const restored = await autoRevertToCleanOfficial({
      home, surface: "desktop",
      deps: { findAiBase: () => aiBase, restoreArchive: async () => ({ ok: true, restored: true, alreadySealed: false }) },
    });
    assert.equal(restored.ok, true);
    assert.equal(restored.detail.files, 1);
    assert.equal(fs.readFileSync(path.join(dir, "index.js"), "utf8"), "official original bytes");
    assert.equal(fs.existsSync(path.join(dir, "index.js.dshpurge.bak")), false);
    assert.equal(fs.existsSync(path.join(home, "dsh-purge", STATE_FILE_NAMES.applied)), false);
    const marker = readRevertedMarker(home);
    assert.equal(marker.reason, "settle.autoRevertOnMissing");
    assert.equal(marker.asarRestored, true);
    const failed = await autoRevertToCleanOfficial({
      home, surface: "desktop",
      deps: { findAiBase: () => aiBase, restoreArchive: async () => ({ ok: false, error: "app.asar restore failed" }) },
    });
    assert.equal(failed.ok, false);
    assert.match(failed.detail.archiveError, /failed/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
