/**
 * 换包交接单（sealed handoff ledger）单元测试。
 *
 * 锁死四件事：
 *   1. 解包后交接单必须是 pending，且 shouldContinueHandoff 判为「需要继续」；
 *   2. asar 真被挪走后交接单收口成 swapped，不再重复动作；
 *   3. 解开目录不可用（没有 @deepseek-ai）时绝不判为「可以挪 asar」；
 *   4. 移交失败计数能累加、到上限给出放弃信号、坏值不产生 NaN。
 *
 * 跑法：node --test test/sealed-handoff.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  MAX_HANDOFF_ATTEMPTS,
  PHASE_SWAPPED,
  PHASE_UNPACKED,
  describeLedger,
  ledgerPath,
  markExtracting,
  markSwapped,
  markUnpacked,
  noteHandoffFailure,
  readLedger,
  shouldContinueHandoff,
  writeLedger,
} from "../lib/sealed-handoff.js";

function makeHome() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-handoff-"));
  const home = path.join(root, "home");
  fs.mkdirSync(home, { recursive: true });
  return { root, home };
}

/** 造一个「解开的宿主目录」：有没有 dsh-agent-instructions/lib 决定它可不可用。 */
function makeAppDir(root, { withAiBase = true } = {}) {
  const appDir = path.join(root, "resources", "app");
  fs.mkdirSync(appDir, { recursive: true });
  const ai = path.join(appDir, "node_modules", "@deepseek-ai");
  fs.mkdirSync(ai, { recursive: true });
  if (withAiBase) {
    const lib = path.join(ai, "dsh-agent-instructions", "lib");
    fs.mkdirSync(lib, { recursive: true });
    fs.writeFileSync(path.join(lib, "index.js"), "// patched host\n", "utf8");
  }
  return appDir;
}

function makeAsar(root) {
  const asar = path.join(root, "resources", "app.asar");
  fs.mkdirSync(path.dirname(asar), { recursive: true });
  fs.writeFileSync(asar, "fake-asar-bytes", "utf8");
  return asar;
}

/** 生产代码 isAiBase 的等价判据：目录里真有 dsh-agent-instructions/lib。 */
function hasAiBase(dir) {
  try {
    return fs.existsSync(path.join(dir, "node_modules", "@deepseek-ai", "dsh-agent-instructions", "lib"));
  } catch {
    return false;
  }
}

function isAsarFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

test("解包完成 → 交接单 pending，且判定为需要继续换包", () => {
  const { root, home } = makeHome();
  const appDir = makeAppDir(root);
  const asar = makeAsar(root);

  assert.deepEqual(readLedger(home), {}, "初始不该有交接单");

  markUnpacked(home, { asar, appDir, exe: "DSH Desktop.exe", archive: { size: 14, mtimeMs: 1 } });

  const ledger = readLedger(home);
  assert.equal(ledger.phase, PHASE_UNPACKED);
  assert.equal(ledger.asar, asar);
  assert.equal(ledger.appDir, appDir);
  assert.equal(ledger.attempts, 0);

  const verdict = shouldContinueHandoff({ ledger, isAsarFile, hasAiBase });
  assert.equal(verdict.needed, true, "asar 还在 + 解包目录可用 → 必须继续换包");
  assert.equal(verdict.reason, "pending");
});

test("asar 已被挪走 → 交接单收口 swapped，不再重复动作", () => {
  const { root, home } = makeHome();
  const appDir = makeAppDir(root);
  const asar = makeAsar(root);

  markUnpacked(home, { asar, appDir });
  fs.renameSync(asar, `${asar}.bak`);

  const verdict = shouldContinueHandoff({ ledger: readLedger(home), isAsarFile, hasAiBase });
  assert.equal(verdict.needed, false);
  assert.equal(verdict.reason, "asar-gone", "asar 不在了就是换包成功，不是待办");

  markSwapped(home, { asar, appDir });
  const done = readLedger(home);
  assert.equal(done.phase, PHASE_SWAPPED);
  assert.equal(shouldContinueHandoff({ ledger: done, isAsarFile, hasAiBase }).needed, false);
  assert.equal(describeLedger(done).pending, false);
});

test("解开目录不可用 → 绝不判为可以挪 asar（否则宿主起不来）", () => {
  const { root, home } = makeHome();
  const appDir = makeAppDir(root, { withAiBase: false });
  const asar = makeAsar(root);

  markUnpacked(home, { asar, appDir });

  const verdict = shouldContinueHandoff({ ledger: readLedger(home), isAsarFile, hasAiBase });
  assert.equal(verdict.needed, false, "解包目录没有 dsh-agent-instructions/lib，挪走 asar 等于让宿主无法启动");
  assert.equal(verdict.reason, "app-dir-unusable");
});

test("没有交接单 / 没有 asar 路径 → 不动作", () => {
  const { root } = makeHome();
  const appDir = makeAppDir(root);
  assert.equal(shouldContinueHandoff({ ledger: {}, isAsarFile, hasAiBase }).reason, "no-ledger");
  const ledger = { phase: PHASE_UNPACKED, appDir };
  assert.equal(shouldContinueHandoff({ ledger, isAsarFile, hasAiBase }).reason, "no-asar");
});

test("解包在途被中断 → 记录 extracting，仍要求继续", () => {
  const { root, home } = makeHome();
  const appDir = makeAppDir(root);
  const asar = makeAsar(root);

  markExtracting(home, { asar, appDir });
  const ledger = readLedger(home);
  assert.equal(ledger.phase, "extracting");
  assert.equal(shouldContinueHandoff({ ledger, isAsarFile, hasAiBase }).needed, true);
});

test("移交连续失败会累加次数并在上限处给出放弃信号", () => {
  const { root, home } = makeHome();
  const appDir = makeAppDir(root);
  const asar = makeAsar(root);
  markUnpacked(home, { asar, appDir });

  let last = null;
  for (let i = 1; i <= MAX_HANDOFF_ATTEMPTS; i += 1) {
    last = noteHandoffFailure(home, `EBUSY #${i}`);
    assert.equal(last.attempts, i);
  }
  assert.equal(last.giveUp, true, "到上限必须给出放弃信号，避免无限重启循环");
  const ledger = readLedger(home);
  assert.equal(ledger.phase, PHASE_UNPACKED, "失败不该改 phase：解包仍是完成的");
  assert.match(ledger.lastError, /EBUSY #/);
});

test("坏掉的交接单读成空对象，不让宿主起不来", () => {
  const { home } = makeHome();
  fs.mkdirSync(path.join(home, "dsh-purge"), { recursive: true });
  fs.writeFileSync(ledgerPath(home), "{ this is not json", "utf8");
  assert.deepEqual(readLedger(home), {});
});

test("写入是原子的：不留半截 JSON，也不留 tmp 残骸", () => {
  const { root, home } = makeHome();
  const appDir = makeAppDir(root);
  const asar = makeAsar(root);
  markUnpacked(home, { asar, appDir });

  const dir = path.join(home, "dsh-purge");
  const leftovers = fs.readdirSync(dir).filter((n) => n.includes(".tmp-"));
  assert.deepEqual(leftovers, [], `不该留下临时文件，实际 ${leftovers.join(",")}`);
  const parsed = JSON.parse(fs.readFileSync(ledgerPath(home), "utf8"));
  assert.equal(parsed.phase, PHASE_UNPACKED);
});

test("phase 非 swapped 即 pending，swapped 才算完成", () => {
  assert.equal(describeLedger({ phase: PHASE_UNPACKED }).pending, true);
  assert.equal(describeLedger({ phase: "extracting" }).pending, true);
  assert.equal(describeLedger({ phase: PHASE_SWAPPED }).pending, false);
  assert.equal(describeLedger({}).pending, false);
});

test("writeLedger 拒绝空 home，避免写进进程 CWD", () => {
  assert.throws(() => writeLedger("", { phase: PHASE_UNPACKED }), /DSH home is empty/);
  assert.throws(() => markUnpacked("", { asar: "a", appDir: "b" }), /DSH home is empty/);
});

test("attempts 被写成非数字时按 0 起算，不产生 NaN", () => {
  const { home } = makeHome();
  writeLedger(home, { phase: PHASE_UNPACKED, asar: "a", appDir: "b", attempts: "abc" });
  const r = noteHandoffFailure(home, "x");
  assert.equal(r.attempts, 1, "非数字应被当成 0 再加 1，而不是 NaN 永久卡死");
  assert.equal(Number.isFinite(r.attempts), true);
});
