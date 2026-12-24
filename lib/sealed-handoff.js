/**
 * dsh-purge — 密封包换包交接单（sealed handoff ledger）
 *
 * 【要解决的问题】
 *   官方桌面宿主把应用代码封在 `resources/app.asar` 里。dsh-purge 把补丁写进
 *   解开的 `resources/app/`，但宿主只要还在读 asar，那些补丁就是死代码。
 *   唯一正确的终态是：**asar 被挪走，宿主从解开的目录加载**。
 *
 *   旧实现把「挪走 asar」完全交给一个 detach 出去的 PowerShell / WScript 脚本，
 *   脚本要等宿主退出后才动手，而宿主退出到脚本执行之间没有任何持久化状态。
 *   结果是一旦宿主在这个窗口里被别的东西重启（崩溃保护、兼容性告警、用户手点、
 *   官方更新器），脚本进程随之消亡 → asar 永远留在原地 → 补丁全部失效，
 *   而面板上还显示 `69/72 applied`。这就是 1.1.87/1.1.92 的现场。
 *
 * 【这一层的职责】
 *   1. 解包成功后，**立刻**把「解包已完成、asar 待移交」写进交接单（可跨重启）。
 *   2. 每次启动都读交接单：只要 asar 还在、解开的目录可用，
 *      就说明这是一次「换包未完成」的重启 —— 再交接一次。
 *   3. 换包真完成后（asar 不在），把交接单标成 done，不再重复动作。
 *   4. 提供**终态判据**给面板与 settle：判据是「asar 还在吗」，
 *      而不是「patch 文件写了没有」。两者分离，避免误判互相污染。
 *
 * 【为什么不写进 applied.json】
 *   `applied.json` 记的是「补丁写进宿主了」，与「宿主读哪一份」正交。
 *   解包成功但换包失败时，补丁确实写进去了 —— 把它算成失败会让 settle
 *   触发 autoRevertOnMissing 清戳（真实发生过的数据损坏）。
 *   所以换包进度单独一份文件，任何一侧失败都不影响另一侧的事实。
 *
 * @module dsh-purge/sealed-handoff
 */

import fs from "node:fs";
import path from "node:path";

/** 交接单文件名。放在 `$DSH_HOME/dsh-purge/` 下，与 applied.json 同目录。 */
const LEDGER_NAME = "sealed-handoff.json";

/** 换包态：解包完成、asar 尚待移交。宿主每次启动都会重试移交。 */
export const PHASE_UNPACKED = "unpacked";

/** 换包态：asar 已挪走，宿主已从解开目录加载。终态。 */
export const PHASE_SWAPPED = "swapped";

/** 换包态：解包在途（还没提交完）。进程半路死掉时用它判断要不要重来。 */
export const PHASE_EXTRACTING = "extracting";

/** 移交连续失败超过这个次数就停下并如实报错，不再无限重试。 */
export const MAX_HANDOFF_ATTEMPTS = 8;

/**
 * 交接单路径。
 *
 * @param {string} home DSH 主目录。
 * @returns {string}
 */
export function ledgerPath(home) {
  if (!home) throw new Error("sealed-handoff: DSH home is empty");
  return path.join(home, "dsh-purge", LEDGER_NAME);
}

/**
 * 读交接单。文件不在、读坏、字段不合法都返回空对象（当作没有交接）。
 *
 * 读侧永远不抛：一个坏掉的 JSON 不该让宿主起不来。
 *
 * @param {string} home DSH 主目录。
 * @returns {Record<string, any>}
 */
export function readLedger(home) {
  if (!home) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(ledgerPath(home), "utf8"));
    if (!raw || typeof raw !== "object") return {};
    if (typeof raw.phase !== "string") return {};
    return raw;
  } catch {
    return {};
  }
}

/**
 * 原子写交接单。先写临时文件再改名，半截 JSON 不会出现。
 *
 * @param {string} home DSH 主目录。
 * @param {Record<string, any>} next 完整交接单内容。
 * @returns {Record<string, any>} 写入后的内容。
 */
export function writeLedger(home, next) {
  if (!home) throw new Error("sealed-handoff: DSH home is empty");
  const dir = path.join(home, "dsh-purge");
  fs.mkdirSync(dir, { recursive: true });
  const target = ledgerPath(home);
  const tmp = target + ".tmp-" + process.pid;
  const body = { ...next, updatedAt: new Date().toISOString() };
  fs.writeFileSync(tmp, JSON.stringify(body, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, target);
  return body;
}

/**
 * 记一笔「解包完成，asar 待移交」。
 *
 * 只记不带猜测的字段：asar 路径、解开的目录、归档身份（大小 + mtime）、次数清零。
 * 归档身份是给「官方更新换了新 asar」用的 —— 身份变了就不该再沿用旧交接单。
 *
 * @param {string} home DSH 主目录。
 * @param {{asar: string, appDir: string, exe?: string, archive?: {size:number, mtimeMs:number}|null}} info
 * @returns {Record<string, any>}
 */
export function markUnpacked(home, info = {}) {
  const asar = String(info.asar || "");
  const appDir = String(info.appDir || "");
  if (!asar || !appDir) throw new Error("sealed-handoff: asar / appDir required");
  return writeLedger(home, {
    phase: PHASE_UNPACKED,
    asar,
    appDir,
    exe: String(info.exe || ""),
    archive: info.archive || null,
    attempts: 0,
    lastError: "",
    unpackedAt: new Date().toISOString(),
  });
}

/**
 * 记一笔「正在解包」。用于进程在解包中途被杀时，下次启动能认出这是残留而不是成品。
 *
 * @param {string} home DSH 主目录。
 * @param {{asar: string, appDir: string}} info
 * @returns {Record<string, any>}
 */
export function markExtracting(home, info = {}) {
  return writeLedger(home, {
    phase: PHASE_EXTRACTING,
    asar: String(info.asar || ""),
    appDir: String(info.appDir || ""),
    exe: String(info.exe || ""),
    attempts: 0,
    lastError: "",
    extractingAt: new Date().toISOString(),
  });
}

/**
 * 记一笔移交成功。终态：宿主已从解开目录加载，不再需要任何换包动作。
 *
 * @param {string} home DSH 主目录。
 * @param {{asar?: string, appDir?: string, archive?: any}} info
 * @returns {Record<string, any>}
 */
export function markSwapped(home, info = {}) {
  const prev = readLedger(home);
  return writeLedger(home, {
    phase: PHASE_SWAPPED,
    asar: String(info.asar || prev.asar || ""),
    appDir: String(info.appDir || prev.appDir || ""),
    exe: String(info.exe || prev.exe || ""),
    archive: info.archive || prev.archive || null,
    attempts: 0,
    lastError: "",
    swappedAt: new Date().toISOString(),
  });
}

/**
 * 记一次移交失败。次数累加到上限后 `giveUp` 为真，调用方应停止自动重试并如实报错。
 *
 * @param {string} home DSH 主目录。
 * @param {string} error 失败原因原文。
 * @returns {{attempts: number, giveUp: boolean, ledger: Record<string, any>}}
 */
export function noteHandoffFailure(home, error) {
  const prev = readLedger(home);
  // 坏值容错：`Number("abc")` 是 NaN，NaN + 1 还是 NaN，计数会永久卡死，
  // giveUp 永不触发。这里显式兜成有限整数。
  const raw = Number(prev.attempts);
  const attempts = (Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0) + 1;
  const ledger = writeLedger(home, {
    ...prev,
    // 失败不改变 phase：解包仍是完成的，重的只是「移走 asar」这一步。
    phase: prev.phase === PHASE_SWAPPED ? PHASE_UNPACKED : (prev.phase || PHASE_UNPACKED),
    attempts,
    lastError: String(error || "unknown"),
    lastAttemptAt: new Date().toISOString(),
  });
  return { attempts, giveUp: attempts >= MAX_HANDOFF_ATTEMPTS, ledger };
}

/**
 * 交接单是否要求「继续把 asar 移交掉」。
 *
 * 判据只有三条，全部可观测：
 *   1. 交接单存在且 phase 不是 swapped；
 *   2. 记下的 asar 路径此刻**仍然是文件**（还没挪走）；
 *   3. 记下的 appDir 里有 `@deepseek-ai`（解开的目录真的可用，挪走 asar 后宿主能起）。
 *
 * 第 3 条是关键的安全阀：解开目录坏了还把 asar 挪走 = 宿主起不来。
 *
 * @param {{ledger: Record<string, any>, isAsarFile: (p: string) => boolean, hasAiBase: (dir: string) => boolean}} input
 * @returns {{needed: boolean, reason: string}}
 */
export function shouldContinueHandoff({ ledger, isAsarFile, hasAiBase } = {}) {
  const l = ledger || {};
  if (!l.phase) return { needed: false, reason: "no-ledger" };
  if (l.phase === PHASE_SWAPPED) return { needed: false, reason: "already-swapped" };
  if (!l.asar) return { needed: false, reason: "no-asar" };
  let asarThere = false;
  try {
    asarThere = Boolean(isAsarFile(l.asar));
  } catch {
    asarThere = false;
  }
  if (!asarThere) return { needed: false, reason: "asar-gone" };
  if (!l.appDir) return { needed: false, reason: "no-app-dir" };
  let usable = false;
  try {
    usable = Boolean(hasAiBase(l.appDir));
  } catch {
    usable = false;
  }
  if (!usable) return { needed: false, reason: "app-dir-unusable" };
  return { needed: true, reason: "pending" };
}

/**
 * 面板/状态输出用的一句话摘要。
 *
 * @param {Record<string, any>} ledger
 * @returns {{phase: string, pending: boolean, attempts: number, lastError: string, asar: string}}
 */
export function describeLedger(ledger) {
  const l = ledger || {};
  return {
    phase: typeof l.phase === "string" ? l.phase : "",
    pending: Boolean(l.phase) && l.phase !== PHASE_SWAPPED,
    attempts: Number(l.attempts || 0),
    lastError: String(l.lastError || ""),
    asar: String(l.asar || ""),
  };
}
