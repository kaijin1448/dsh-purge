/**
 * dsh-purge 设置页面板：宿主半侧的单测。
 *
 * 全程不 spawn 子进程、不碰真实 DSH_HOME 之外的路径：
 * - panel-settings 用临时目录验证落盘 / 回退 / 白名单；
 * - panel-route 用假 req/res 验证 200 / 400 / 405 / 500 四条路径。
 *
 * 跑法：node test/panel.test.mjs（直接执行，避免 node --test 为每个文件 spawn）。
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

import {
  FLAG_KEYS,
  PANEL_FLAGS,
  HOST_FLAG,
  panelSettingsPath,
  readPanelSettings,
  writePanelSettings,
  applyPanelSettings,
} from "../lib/panel-settings.js";
import { PANEL_PATH, createPanelHandler, createPurgePanelDeps } from "../lib/panel-route.js";

function tmpHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-panel-"));
}

function fakeRequest(method, body) {
  const text = body === undefined ? "" : JSON.stringify(body);
  const stream = Readable.from([Buffer.from(text, "utf8")]);
  return Object.assign(stream, { method });
}

function fakeResponse() {
  const res = {
    status: 0,
    headers: null,
    body: "",
    writeHead(status, headers) {
      res.status = status;
      res.headers = headers || {};
    },
    end(chunk) {
      res.body += chunk === undefined ? "" : String(chunk);
    },
  };
  return res;
}

test("PANEL_PATH 与客户端约定的字面量一致", () => {
  assert.equal(PANEL_PATH, "/dsh-purge/panel");
});

test("panel-settings：落盘 / 读取 / 白名单", () => {
  const home = tmpHome();
  assert.deepEqual(readPanelSettings(home), {}, "文件不存在时回退空对象");

  const saved = writePanelSettings(home, { autoUpdateOnStart: true, notAFlag: true });
  assert.deepEqual(saved, { autoUpdateOnStart: true }, "只写白名单里的键");
  assert.deepEqual(JSON.parse(fs.readFileSync(panelSettingsPath(home), "utf8")), { autoUpdateOnStart: true });

  writePanelSettings(home, { autoApplyOnStart: true });
  assert.deepEqual(readPanelSettings(home), { autoUpdateOnStart: true, autoApplyOnStart: true }, "合并不覆盖已有键");

  fs.writeFileSync(panelSettingsPath(home), "{broken", "utf8");
  assert.deepEqual(readPanelSettings(home), {}, "读坏时回退空对象");

  fs.rmSync(home, { recursive: true, force: true });
});

test("panel-settings：applyPanelSettings 只覆盖布尔值", () => {
  const home = tmpHome();
  writePanelSettings(home, { autoRevertOnMissing: true });
  const cfg = { autoUpdateOnStart: false, autoApplyOnStart: false, autoRevertOnMissing: false };
  applyPanelSettings(cfg, home);
  assert.equal(cfg.autoRevertOnMissing, true);
  assert.equal(cfg.autoUpdateOnStart, false);
  fs.rmSync(home, { recursive: true, force: true });
});

test("panel-settings：injectHost 落盘但不下发到 cfg", () => {
  const home = tmpHome();
  writePanelSettings(home, { injectHost: true });
  assert.deepEqual(readPanelSettings(home), { injectHost: true });
  const cfg = {};
  applyPanelSettings(cfg, home);
  assert.deepEqual(cfg, {}, "解包授权不是启动行为，不进 cfg");
  assert.ok(PANEL_FLAGS.includes(HOST_FLAG));
  assert.ok(!FLAG_KEYS.includes(HOST_FLAG));
  fs.rmSync(home, { recursive: true, force: true });
});

test("panel-route：接受 injectHost 写入", async () => {
  const calls = [];
  const handler = createPanelHandler({
    snapshot: () => ({}),
    saveFlags: (patch) => {
      calls.push(patch);
      return patch;
    },
  });
  const res = fakeResponse();
  await handler(fakeRequest("POST", { injectHost: true }), res);
  assert.equal(res.status, 200);
  assert.deepEqual(calls, [{ injectHost: true }]);
});

test("panel-route：GET 返回快照并带 flagKeys", async () => {
  const handler = createPanelHandler({
    snapshot: async () => ({ version: "9.9.9", flags: { autoUpdateOnStart: true } }),
    saveFlags: () => ({}),
  });
  const res = fakeResponse();
  await handler(fakeRequest("GET"), res);
  assert.equal(res.status, 200);
  const payload = JSON.parse(res.body);
  assert.equal(payload.ok, true);
  assert.equal(payload.version, "9.9.9");
  assert.deepEqual(payload.flagKeys, PANEL_FLAGS);
});

test("panel-route：POST 写入布尔开关", async () => {
  const calls = [];
  const handler = createPanelHandler({
    snapshot: () => ({}),
    saveFlags: (patch) => {
      calls.push(patch);
      return patch;
    },
  });
  const res = fakeResponse();
  await handler(fakeRequest("POST", { autoApplyOnStart: true, junk: 1 }), res);
  assert.equal(res.status, 200);
  assert.deepEqual(calls, [{ autoApplyOnStart: true }]);
  const payload = JSON.parse(res.body);
  assert.equal(payload.restartRequired, true);
});

test("panel-route：空 body 与非布尔值都返回 400", async () => {
  const handler = createPanelHandler({ snapshot: () => ({}), saveFlags: () => ({}) });
  for (const body of [{}, { autoApplyOnStart: "yes" }]) {
    const res = fakeResponse();
    await handler(fakeRequest("POST", body), res);
    assert.equal(res.status, 400);
    assert.equal(JSON.parse(res.body).ok, false);
  }
});

test("panel-route：快照抛错时返回 500", async () => {
  const handler = createPanelHandler({
    snapshot: () => {
      throw new Error("boom");
    },
    saveFlags: () => ({}),
  });
  const res = fakeResponse();
  await handler(fakeRequest("GET"), res);
  assert.equal(res.status, 500);
  assert.equal(JSON.parse(res.body).error, "boom");
});

test("panel-route：其它方法返回 405", async () => {
  const handler = createPanelHandler({ snapshot: () => ({}), saveFlags: () => ({}) });
  const res = fakeResponse();
  await handler(fakeRequest("PUT"), res);
  assert.equal(res.status, 405);
});

test("panel-route：action=restore 走备份恢复，不碰开关", async () => {
  const flagCalls = [];
  const seen = [];
  const handler = createPanelHandler({
    snapshot: () => ({}),
    saveFlags: (patch) => {
      flagCalls.push(patch);
      return patch;
    },
    restoreConfig: ({ dir, files }) => {
      seen.push({ dir, files });
      return { restored: ["prompt-inject.md"], errors: [], targets: [] };
    },
  });
  const res = fakeResponse();
  await handler(fakeRequest("POST", { action: "restore", dir: "C:/home/dsh-purge.bak-20261021-1200" }), res);
  assert.equal(res.status, 200);
  assert.equal(flagCalls.length, 0, "恢复动作不能顺带写开关");
  assert.equal(seen.length, 1);
  assert.match(seen[0].dir, /dsh-purge\.bak-/);
  const payload = JSON.parse(res.body);
  assert.equal(payload.ok, true);
  assert.deepEqual(payload.restored, ["prompt-inject.md"]);
});

test("panel-route：恢复有错误时返回 207 并带上原因", async () => {
  const handler = createPanelHandler({
    snapshot: () => ({}),
    saveFlags: () => ({}),
    restoreConfig: () => ({ restored: [], errors: ["prompt-inject.md: 备份里没有这个文件"], targets: [] }),
  });
  const res = fakeResponse();
  await handler(fakeRequest("POST", { action: "restore", dir: "C:/home/dsh-purge.bak-20261021-1200" }), res);
  assert.equal(res.status, 207);
  const payload = JSON.parse(res.body);
  assert.equal(payload.ok, false);
  assert.match(payload.note, /部分恢复失败/);
});

test("panel-route：快照把跳过数单独露出来（别让人以为没打上）", async () => {
  const core = {
    findDshHome: () => "/tmp/dsh-home",
    gatherState: async () => ({ ai_base: "/base", display_applied: 65, display_pending: 0, display_skipped: 7, display_total: 72 }),
    missingAiBaseMessage: () => "",
  };
  const deps = createPurgePanelDeps({
    core,
    updater: { localVersion: () => "1.1.84" },
    hostctl: { currentSurface: () => "desktop" },
    cfg: {},
    panelSettings: { readPanelSettings: () => ({}), writePanelSettings: () => ({}) },
  });
  const snap = await deps.snapshot();
  assert.equal(snap.patches.applied, 65);
  assert.equal(snap.patches.skipped, 7);
  assert.equal(snap.patches.total, 72);
});
