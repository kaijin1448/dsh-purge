/**
 * DSH Desktop 0.16.0 / dsh 0.3.0-rc.2 compatibility regressions.
 * Run directly: node test/host-030-compat.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { ALL_PATCHES, applyReplacementsToText } from "../lib/core.js";
import { diskFs } from "../lib/extract-asar.js";
import { createPurgePanelDeps } from "../lib/panel-route.js";
import { restoreOfficialArchiveFromBackup } from "../lib/sealed-restore.js";

test("patch #40 handles the 0.3.0-rc.2 presentation layout and stays idempotent", () => {
  const patch = ALL_PATCHES.find((p) => p.id === 40);
  const fixture = [
    "\t\tconst transformed = await this.ctx.waterfall(scopeTarget(this, scope), \"system-prompt/assemble\", assembly, context, () => Promise.resolve(assembly));",
    "\t\tconst presentation = {",
    "\t\t\t...transformed,",
    "\t\t\tsections: [...transformed.sections].sort(comparePromptSections)",
    "\t\t};",
    "\t\tif (completeSection !== void 0) presentation.sections = [completeSection];",
    "\t\tif (runtimeContextSuppressed) {",
    "\t\t\tpresentation.contexts = transformed.contexts.filter(Boolean);",
    "\t\t}",
  ].join("\n");
  const first = applyReplacementsToText(fixture, patch, "/fixture/dsh-system-prompt/lib/index.js");
  assert.equal(first.changed, true);
  assert.match(first.text, /const dshPurgeSections/);
  assert.match(first.text, /complete prompt keeps inject \+ agent-instructions/);
  assert.match(first.text, /if \(runtimeContextSuppressed\) \{/);
  const second = applyReplacementsToText(first.text, patch, "/fixture/dsh-system-prompt/lib/index.js");
  assert.equal(second.changed, false);
  assert.equal(second.text, first.text);
});

test("sealed restore moves the validated backup back to app.asar and is idempotent", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-restore-unit-"));
  const resources = path.join(tmp, "resources");
  const app = path.join(resources, "app");
  const aiBase = path.join(app, "node_modules", "@deepseek-ai");
  fs.mkdirSync(aiBase, { recursive: true });
  const payload = Buffer.from("fake-asar-for-rename-test");
  fs.writeFileSync(path.join(resources, "app.asar.bak"), payload);
  try {
    const restored = restoreOfficialArchiveFromBackup({ aiBase, validate: false });
    assert.equal(restored.ok, true);
    assert.equal(restored.restored, true);
    assert.deepEqual(diskFs().readFileSync(path.join(resources, "app.asar")), payload);
    assert.equal(diskFs().existsSync(path.join(resources, "app.asar.bak")), false);
    const again = restoreOfficialArchiveFromBackup({ aiBase, validate: false });
    assert.equal(again.ok, true);
    assert.equal(again.alreadySealed, true);
    assert.equal(again.restored, false);
  } finally {
    diskFs().rmSync(tmp, { recursive: true, force: true });
  }
});

test("panel snapshot exposes drifted patches and resets counts for a sealed official host", async () => {
  const fakeCore = {
    findDshHome: () => os.tmpdir(),
    gatherState: async () => ({
      ai_base: "C:/fake/app/node_modules/@deepseek-ai",
      asar_still_sealed: false,
      has_backup: true,
      patches_lost: false,
      override_status: "default",
      display_applied: 65,
      display_pending: 0,
      display_skipped: 0,
      display_drifted: 3,
      display_total: 68,
      surface: "desktop",
    }),
  };
  const deps = createPurgePanelDeps({
    core: fakeCore,
    updater: { localVersion: () => "1.1.92", lastUpdateResult: () => null },
    hostctl: { currentSurface: () => "desktop" },
    cfg: {},
    panelSettings: { readPanelSettings: () => ({}) },
  });
  const unpacked = await deps.snapshot();
  assert.deepEqual(unpacked.patches, { applied: 65, pending: 0, skipped: 0, drifted: 3, total: 68 });
  assert.equal(unpacked.host.unpacked, true);
  fakeCore.gatherState = async () => ({
    ai_base: "C:/fake/app/node_modules/@deepseek-ai",
    asar_still_sealed: true,
    has_backup: true,
    display_applied: 65,
    display_drifted: 3,
    display_total: 68,
    surface: "desktop",
  });
  const sealed = await deps.snapshot();
  assert.deepEqual(sealed.patches, { applied: 0, pending: 0, skipped: 0, drifted: 0, total: 0 });
  assert.equal(sealed.host.unpacked, false);
  assert.equal(sealed.host.sealed, true);
});
