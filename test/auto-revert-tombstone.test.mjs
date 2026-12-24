/**
 * 自动 tombstone 不得阻止换包自愈。
 *
 * 【真实事故链条，逐环可查】
 *   1. 解包成功，补丁写进 resources/app，但 app.asar 没被挪走；
 *   2. settle 看到 `desktopAsarStillSealed()` 为真 →
 *      `patchesLostAfterHostReset()` 判「补丁丢了」→ `autoRevertOnMissing` 触发；
 *   3. 于是写出 `reverted-at.json`（reason=`settle.autoRevertOnMissing`）
 *      并删掉四份 applied 戳；
 *   4. 之后每次启动 `revertedMoreRecentThanInstall()` 恒为 true（没有戳可比，
 *      `if (!stampMs) return true`）→ settle 第一行就 `return "skip:reverted"`；
 *   5. 换包自愈永远跑不到，asar 永久留在封包态，补丁永久失效。
 *
 *   现场证据：`$DSH_HOME/dsh-purge/reverted-at.json` 的 reason 正是
 *   `settle.autoRevertOnMissing`。
 *
 * 修复：自动路径写的 tombstone（reason 以 `settle.` 开头）不算「用户还原过」，
 * 既不能当闸门，也必须在 settle 开头被清掉。
 *
 * 跑法：node --test test/auto-revert-tombstone.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  STATE_FILE_NAMES,
  clearRevertedMarker,
  isAutoRevertedMarker,
  readRevertedMarker,
  revertedMoreRecentThanInstall,
  stateFilePath,
  writeRevertedMarker,
} from "../lib/state-reset.js";

function makeHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-tomb-"));
}

test("isAutoRevertedMarker：只有 settle.* 才算自动，用户还原不算", () => {
  assert.equal(isAutoRevertedMarker({ reason: "settle.autoRevertOnMissing" }), true);
  assert.equal(isAutoRevertedMarker({ reason: "settle.anything" }), true);
  assert.equal(isAutoRevertedMarker({ reason: "http.revert" }), false, "HTTP 用户点击不是自动");
  assert.equal(isAutoRevertedMarker({}), false);
  assert.equal(isAutoRevertedMarker(null), false);
});

test("没有任何 applied 戳时，自动 tombstone 不得当作「用户还原过」", () => {
  const home = makeHome();
  writeRevertedMarker(home, { reason: "settle.autoRevertOnMissing" });

  // 这是本事故的真实现场：四份戳被删光了，只剩 marker。
  // 旧实现会因为 `if (!stampMs) return true` 而永远 skip:reverted。
  assert.equal(
    revertedMoreRecentThanInstall(home),
    false,
    "自动写的 tombstone 不是用户意图，不该把自愈永久挡死",
  );
});

test("用户主动还原的 marker 仍然生效（不能被修复放大成「永不自愈」的反向 bug）", () => {
  const home = makeHome();
  // 造一份 applied 戳，时间早于 marker。
  const appliedPath = stateFilePath(home, "applied");
  fs.mkdirSync(path.dirname(appliedPath), { recursive: true });
  fs.writeFileSync(appliedPath, JSON.stringify({ version: "1.0.0", sha: "a".repeat(40) }), "utf8");
  const past = Date.now() - 60_000;
  fs.utimesSync(appliedPath, new Date(past), new Date(past));

  writeRevertedMarker(home, { reason: "http.revert" });
  assert.equal(
    revertedMoreRecentThanInstall(home),
    true,
    "用户点「还原官方包」必须继续拦自动路径，否则还原等于没还原",
  );
});

test("自动 tombstone 被清掉之后闸门自然失效", () => {
  const home = makeHome();
  writeRevertedMarker(home, { reason: "settle.autoRevertOnMissing" });
  assert.equal(revertedMoreRecentThanInstall(home), false);

  // settle 开头的清理动作。
  clearRevertedMarker(home);
  assert.equal(readRevertedMarker(home), null, "marker 应已删除");
  assert.equal(revertedMoreRecentThanInstall(home), false);
});

test("marker 字段名与状态文件名保持单一来源", () => {
  // 改名会让 marker 读写漂移到不同文件 —— 这是本模块头部注释里明确禁止的。
  assert.equal(STATE_FILE_NAMES.revertedMarker, "reverted-at.json");
  const home = makeHome();
  writeRevertedMarker(home, { reason: "settle.x" });
  assert.equal(
    fs.existsSync(path.join(home, "dsh-purge", STATE_FILE_NAMES.revertedMarker)),
    true,
  );
});
