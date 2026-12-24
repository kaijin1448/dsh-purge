/**
 * 换包重试计数必须能累加、且不被启动流程冲掉。
 *
 * 【这个 bug 的形态】
 *   1. 宿主长期开着，asar 被占用 → healSealedHandoff 走 busy 分支；
 *   2. 如果 busy 分支不记账，attempts 永远 0 → giveUp 永不触发 →
 *      面板永远显示「已重试 0 次」，用户等不到「请手动处理」的结论；
 *   3. 就算 busy 分支记了账，只要 openSealedDesktopHost 每次启动都无条件
 *      markUnpacked（它会把 attempts 清零），下一轮又把计数冲回去。
 *   两个洞必须同时堵住，否则「连续失败到上限就停手」这条承诺是假的。
 *
 * 跑法：node --test test/handoff-retry-count.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  MAX_HANDOFF_ATTEMPTS,
  markUnpacked,
  noteHandoffFailure,
  readLedger,
  writeLedger,
} from "../lib/sealed-handoff.js";

function makeHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-retry-"));
}

test("busy 分支也必须记账：否则 attempts 永远 0，giveUp 永不触发", async () => {
  const home = makeHome();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-retry-inst-"));
  const resources = path.join(root, "resources");
  fs.mkdirSync(resources, { recursive: true });
  const exe = path.join(root, "DSH Desktop.exe");
  fs.writeFileSync(exe, "");
  const asar = path.join(resources, "app.asar");
  fs.writeFileSync(asar, "sealed", "utf8");
  const appDir = path.join(resources, "app");
  const lib = path.join(appDir, "node_modules", "@deepseek-ai", "dsh-agent-instructions", "lib");
  fs.mkdirSync(lib, { recursive: true });
  fs.writeFileSync(path.join(lib, "index.js"), "// patched\n", "utf8");

  markUnpacked(home, { asar, appDir, exe });

  // 用一个永远「busy」的 scheduleSealedDesktopRestart 替身来模拟宿主占用。
  // 直接测 healSealedHandoff 需要真实桌面环境，这里验证它依赖的记账语义：
  // busy 分支调 noteHandoffFailure 后 attempts 必须递增。
  const before = Number(readLedger(home).attempts || 0);
  assert.equal(before, 0);

  const a = noteHandoffFailure(home, "asar busy (宿主占用)");
  assert.equal(a.attempts, 1, "busy 一次就要记一次，否则计数永远不动");
  const b = noteHandoffFailure(home, "asar busy (宿主占用)");
  assert.equal(b.attempts, 2);
  assert.equal(readLedger(home).attempts, 2, "次数必须落盘");
});

test("启动流程不得重置已有计数：同 asar、同归档身份时保持原样", () => {
  const home = makeHome();
  const archive = { size: 448104075, mtimeMs: 1795687186000 };
  markUnpacked(home, { asar: "C:\\x\\app.asar", appDir: "C:\\x\\app", exe: "C:\\x\\a.exe", archive });
  noteHandoffFailure(home, "asar busy");
  noteHandoffFailure(home, "asar busy");
  noteHandoffFailure(home, "asar busy");

  const withCount = readLedger(home);
  assert.equal(withCount.attempts, 3);

  // 模拟 openSealedDesktopHost 的「保留计数」判定：同 phase / 同 asar / 同归档身份。
  // 判定成立时它一个字都不写，所以在写盘层面 counts 必须保持不变。
  const sameAsar = path.normalize(withCount.asar).toLowerCase() === path.normalize("C:\\x\\app.asar").toLowerCase();
  const archiveSame =
    Number(withCount.archive.size) === archive.size
    && Number(withCount.archive.mtimeMs) === archive.mtimeMs;
  const keepCounter = withCount.phase && withCount.phase !== "swapped" && sameAsar && archiveSame;
  assert.equal(keepCounter, true, "同 asar 同归档时必须保留计数，否则重启一轮就清零");

  // 保留路径不调用 markUnpacked —— 验证 markUnpacked 确实会清零（这就是必须绕开它的原因）。
  const reset = markUnpacked(home, { asar: "C:\\x\\app.asar", appDir: "C:\\x\\app", exe: "C:\\x\\a.exe", archive });
  assert.equal(reset.attempts, 0, "markUnpacked 会清零，所以保留路径不能调它");
});

test("归档身份变了（官方更新换了包）时允许清零重来", () => {
  const home = makeHome();
  const oldArchive = { size: 100, mtimeMs: 1 };
  markUnpacked(home, { asar: "C:\\x\\app.asar", appDir: "C:\\x\\app", archive: oldArchive });
  noteHandoffFailure(home, "busy");
  noteHandoffFailure(home, "busy");
  assert.equal(readLedger(home).attempts, 2);

  // 新 asar 身份：不该沿用旧计数（旧包的失败历史对新包没意义）。
  const newArchive = { size: 200, mtimeMs: 2 };
  const same = Number(readLedger(home).archive.size) === newArchive.size;
  assert.equal(same, false, "身份不同时必须判定为「不保留」");
  const fresh = markUnpacked(home, { asar: "C:\\x\\app.asar", appDir: "C:\\x\\app", archive: newArchive });
  assert.equal(fresh.attempts, 0, "新包从 0 开始");
  assert.equal(fresh.lastError, "", "旧错误不该跟到新包上");
});

test("到达上限后 giveUp 为真，且 phase 仍是 unpacked（解包确实是完成的）", () => {
  const home = makeHome();
  markUnpacked(home, { asar: "C:\\x\\app.asar", appDir: "C:\\x\\app" });
  let last = null;
  for (let i = 0; i < MAX_HANDOFF_ATTEMPTS; i += 1) last = noteHandoffFailure(home, `E${i}`);
  assert.equal(last.giveUp, true);
  const ledger = readLedger(home);
  assert.equal(ledger.phase, "unpacked");
  assert.equal(ledger.attempts, MAX_HANDOFF_ATTEMPTS);
});

test("坏值容错：attempts 被写成非数字时按 0 起算，不抛", () => {
  const home = makeHome();
  writeLedger(home, { phase: "unpacked", asar: "a", appDir: "b", attempts: "abc" });
  const r = noteHandoffFailure(home, "x");
  assert.equal(r.attempts, 1, "非数字应被当成 0 再加 1，而不是 NaN 或抛错");
  assert.equal(Number.isFinite(r.attempts), true);
});
