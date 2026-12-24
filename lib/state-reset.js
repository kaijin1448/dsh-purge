/**
 * dsh-purge — 「还原官方包」之后的运行期状态复位与 tombstone。
 *
 * 【为什么要有这一层】
 *   「还原官方包」原来只把 app.asar.bak 换回来，`applied.json` / `installed-rev`
 *   / `unpacked-asar.json` / `settle-restart.guard` 四份状态全留着。重启后
 *   `settleInstalledPatches()` 与 `ensureHostClean()` 看到旧戳就会立刻重新解包 +
 *   重打补丁 —— 用户点「还原」，结果是启动后又被洗回去。
 *
 * 【tombstone 语义】
 *   `reverted-at.json` 只表示「用户在某一时刻主动还原过」。它比 applied 戳新时，
 *   所有自动路径（启动 settle、重启门禁）都必须跳过；用户主动点「应用」并成功后
 *   由 `clearRevertedMarker()` 消掉。它不参与「宿主是不是干净」的判断。
 *
 * 【路径单一来源】
 *   四份状态文件的名字只在本文件的 `STATE_FILE_NAMES` 里出现一次；
 *   `reapply.js` / `core.js` 的路径函数都委托到 `stateFilePath(home, key)`，
 *   避免还原路径和写入路径各写一份字符串后漂移。
 *
 * @module dsh-purge/state-reset
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writePanelSettings } from "./panel-settings.js";

const PLUGIN_ROOT = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

/** 状态文件名，与 `$DSH_HOME/dsh-purge/<name>` 一一对应。 */
export const STATE_FILE_NAMES = Object.freeze({
  applied: "applied.json",
  installedRev: "installed-rev",
  unpackedAsar: "unpacked-asar.json",
  settleGuard: "settle-restart.guard",
  revertedMarker: "reverted-at.json",
});

/** 还原时要一起清掉的四份「已应用」状态。 */
export const APPLY_STATE_KEYS = Object.freeze(["applied", "installedRev", "unpackedAsar", "settleGuard"]);

/**
 * 插件版本。读不到就返回空串（marker 里留空比编一个版本安全）。
 *
 * @returns {string}
 */
export function pluginVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, "package.json"), "utf8"));
    return String(pkg.version || "");
  } catch {
    return "";
  }
}

/**
 * `$DSH_HOME/dsh-purge` 目录。
 *
 * @param {string} home DSH 主目录。
 * @returns {string}
 */
export function stateDir(home) {
  const h = String(home || "").trim();
  // 空 home 会退化成相对路径 "dsh-purge"，把状态写到进程的 CWD 下 —— 比不做更糟。
  if (!h) throw new Error("state-reset: DSH home is empty");
  return path.join(h, "dsh-purge");
}

/**
 * 单份状态文件的绝对路径。
 *
 * @param {string} home DSH 主目录。
 * @param {keyof STATE_FILE_NAMES} key 状态文件键。
 * @returns {string}
 */
export function stateFilePath(home, key) {
  const name = STATE_FILE_NAMES[key];
  if (!name) throw new Error(`unknown state file key: ${key}`);
  return path.join(stateDir(home), name);
}

/**
 * 四份已应用状态 + marker 的路径表。
 *
 * @param {string} home DSH 主目录。
 * @returns {Record<string, string>}
 */
export function stateFilePaths(home) {
  const out = {};
  for (const key of [...APPLY_STATE_KEYS, "revertedMarker"]) out[key] = stateFilePath(home, key);
  return out;
}

/**
 * marker 路径。
 *
 * @param {string} home DSH 主目录。
 * @returns {string}
 */
export function revertedMarkerPath(home) {
  return stateFilePath(home, "revertedMarker");
}

/** 原子写：tmp + rename（EBUSY / 半写都不会把 marker 写坏成不可解析）。 */
function atomicWriteJson(fp, value) {
  const dir = path.dirname(fp);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  try {
    fs.renameSync(tmp, fp);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw e;
  }
}

/**
 * 写「刚还原过」的 marker。
 *
 * @param {string} home DSH 主目录。
 * @param {{ at?: string, version?: string, asarRestored?: boolean, reason?: string }} [meta]
 * @returns {{ ok: boolean, path: string, marker: Record<string, any>, error?: string }}
 */
export function writeRevertedMarker(home, meta = {}) {
  let fp = "";
  const at = String(meta.at || "").trim() || new Date().toISOString();
  const marker = {
    at,
    version: String(meta.version || pluginVersion() || ""),
    asarRestored: meta.asarRestored === true,
  };
  if (meta.reason) marker.reason = String(meta.reason);
  try {
    fp = revertedMarkerPath(home);
    atomicWriteJson(fp, marker);
    return { ok: true, path: fp, marker };
  } catch (e) {
    return { ok: false, path: fp, marker, error: String(e && e.message ? e.message : e) };
  }
}

/**
 * 读 marker。文件不在 / 读坏 / 没有可用时间戳都返回 null。
 *
 * @param {string} home DSH 主目录。
 * @returns {{ at: string, version: string, asarRestored: boolean, reason?: string, atMs: number } | null}
 */
export function readRevertedMarker(home) {
  if (!home) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(revertedMarkerPath(home), "utf8"));
    const at = String(raw?.at || "");
    const atMs = Date.parse(at) || 0;
    if (!atMs) return null;
    return {
      at,
      version: String(raw?.version || ""),
      asarRestored: raw?.asarRestored === true,
      ...(raw?.reason ? { reason: String(raw.reason) } : {}),
      atMs,
    };
  } catch {
    return null;
  }
}

/**
 * 删掉 marker。用户主动应用成功、或下一次还原覆盖时调用。
 *
 * @param {string} home DSH 主目录。
 * @returns {{ cleared: boolean, path: string }}
 */
export function clearRevertedMarker(home) {
  if (!home) return { cleared: false, path: "" };
  const fp = revertedMarkerPath(home);
  try {
    if (fs.existsSync(fp)) {
      fs.unlinkSync(fp);
      return { cleared: true, path: fp };
    }
  } catch {
    /* 删不掉时下一次还原会覆盖，不影响判定 */
  }
  return { cleared: false, path: fp };
}

/** applied.json 里的 at 字段；读不到返回 0。 */
function appliedStampTime(home) {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFilePath(home, "applied"), "utf8"));
    return Date.parse(String(raw?.at || "")) || 0;
  } catch {
    return 0;
  }
}

/**
 * installed-rev 允许的「未来」容差。超过它，mtime 不再参与闸门比较。
 *
 * 为什么需要这一层：`installed-rev` 是纯文本 sha，没有 at 字段，时间只能读 mtime。
 * mtime 会被时钟回拨、FS 时间粒度、`touch -d` 改到未来。一旦它跳进未来，
 * `Math.max(applied, installedRev)` 会被抬到 marker 之后，闸门静默失效
 * —— 表现就是「还原过又被打回去」。
 *
 * 为什么取 2s 而不是 60s：审计的复现是把 mtime 拨到 +5s，闸门就失效了。
 * 60s 容差会把那个复现原样放过去。2s 足够覆盖真实抖动（NTFS 时间戳精度 100ns，
 * FAT 也只有 2s 粒度），又小于任何「人手 touch 一下」的量级。
 */
const MAX_TRUSTED_FUTURE_SKEW_MS = 2_000;

/**
 * installed-rev 的 mtime；文件不在、或 mtime 在未来（超容差）都返回 0。
 *
 * 返回 0 = 「这份戳不参与新鲜度比较」：marker 存在时闸门仍然生效。
 * 这是保守方向 —— 宁可多挡一次自动重打，也不要少挡。
 *
 * @param {string} home DSH 主目录。
 * @returns {number}
 */
function installedRevTime(home) {
  let ms = 0;
  try {
    ms = fs.statSync(stateFilePath(home, "installedRev")).mtimeMs || 0;
  } catch {
    return 0;
  }
  if (!ms) return 0;
  if (ms > Date.now() + MAX_TRUSTED_FUTURE_SKEW_MS) {
    // 不可信时间：丢弃，让上层退回 applied 的 at（或「两份戳都不在 → true」）。
    console.warn(
      `[dsh-purge] installed-rev mtime is in the future (${new Date(ms).toISOString()}), ignoring it for the revert gate`,
    );
    return 0;
  }
  return ms;
}

/**
 * 这条 tombstone 是不是自动路径自己写的（而非用户主动点「还原官方包」）。
 *
 * reason 以 settle. 开头的是自动路径写的 —— 例如 settle.autoRevertOnMissing
 * 是「补丁似乎丢了」的自动判断结果。那不是用户意图，不能当作
 * 「用户要求不要再动宿主」的闸门，否则一次误判就会让之后每次启动都跳过自愈，
 * 故障永久固化。真实事故：reverted-at.json 里 reason=settle.autoRevertOnMissing，
 * 宿主从此永远停在 asar 封包态。
 *
 * @param {{reason?: string}} marker
 * @returns {boolean}
 */
export function isAutoRevertedMarker(marker) {
  const reason = String(marker?.reason || "");
  return reason.startsWith("settle.");
}

/**
 * marker 是否比「已应用」状态更新（= 用户在最近一次打补丁之后还原过）。
 *
 * 两份戳都不在时返回 true：还原会删掉它们，这正是 marker 要保护的场景。
 * 但**自动路径写的 marker 不算**：它只表示「自动判断以为补丁丢了」，
 * 不是用户意图。缺这条排除，一次 autoRevertOnMissing 误判会把闸门永久锁死，
 * settle 每轮第一行就 return "skip:reverted"，换包自愈永远跑不到。
 *
 * @param {string} home DSH 主目录。
 * @returns {boolean}
 */
export function revertedMoreRecentThanInstall(home) {
  const marker = readRevertedMarker(home);
  if (!marker) return false;
  // 自动 tombstone 不得当闸门（见 isAutoRevertedMarker 的说明）。
  if (isAutoRevertedMarker(marker)) return false;
  const stampMs = Math.max(appliedStampTime(home), installedRevTime(home));
  if (!stampMs) return true;
  return marker.atMs > stampMs;
}

/**
 * 删除一份状态文件。不存在算成功。
 *
 * @param {string} fp 绝对路径。
 * @returns {"removed" | "absent" | string}
 */
function removeStateFile(fp) {
  try {
    if (!fs.existsSync(fp)) return "absent";
    fs.unlinkSync(fp);
    return "removed";
  } catch (e) {
    return `error:${e && e.message ? e.message : e}`;
  }
}

/**
 * 只删四份「已应用」状态，不碰 marker、不碰面板设置。
 *
 * @param {string} home DSH 主目录。
 * @returns {{ removed: Record<string, string>, errors: string[] }}
 */
export function clearApplyState(home) {
  const removed = {};
  const errors = [];
  let paths = null;
  try {
    paths = stateFilePaths(home);
  } catch (e) {
    for (const key of APPLY_STATE_KEYS) removed[key] = "absent";
    errors.push(`home: ${e && e.message ? e.message : e}`);
    return { removed, errors };
  }
  for (const key of APPLY_STATE_KEYS) {
    const status = removeStateFile(paths[key]);
    removed[key] = status;
    if (String(status).startsWith("error:")) errors.push(`${key}: ${status}`);
  }
  return { removed, errors };
}

/**
 * 还原官方包之后的完整状态复位：
 * 1) 写 reverted-at.json tombstone —— **必须最先做**；
 * 2) 删 applied.json / installed-rev / unpacked-asar.json / settle-restart.guard；
 * 3) 面板 autoApplyOnStart 置 false（其余键保留原值），touchPanel:false 时跳过。
 *
 * 【为什么顺序不能反】（原来先删后写，是个真 bug）
 *   闸门的判据是 `revertedMoreRecentThanInstall()`：marker 不存在 → 返回 false
 *   → 自动路径认为「没还原过」→ 启动照常全量重打补丁。
 *   如果先删四戳再写 marker，中间崩溃/断电会留下「四戳没了、marker 也没写」的
 *   状态：下次启动闸门失效，用户点的「还原」被原样洗回去。
 *   反过来先写 marker：中途崩溃时 marker 已在，四戳还在也只是「marker 比戳新」，
 *   `marker.atMs > stampMs` 仍为 true，闸门继续生效。
 *   代价是「marker 写了但四戳没删干净」——这是保守方向：宁可多挡一次自动重打，
 *   也不要少挡。
 *
 * 任一步失败都如实回报，不吞错误，也不因为某一步失败就中断其余步骤。
 *
 * @param {string} home DSH 主目录。
 * @param {{ asarRestored?: boolean, reason?: string, touchPanel?: boolean }} [meta]
 * @returns {{ ok: boolean, removed: Record<string, string>, marker: string, markerWritten: boolean, panel: Record<string, boolean>, errors: string[] }}
 */
export function resetApplyState(home, meta = {}) {
  const errors = [];
  // 顺序是语义的一部分：先落 tombstone，再动四戳。见上方注释。
  const written = writeRevertedMarker(home, {
    asarRestored: meta.asarRestored === true,
    reason: meta.reason,
  });
  if (!written.ok) errors.push(`marker: ${written.error || "write failed"}`);
  const cleared = clearApplyState(home);
  errors.push(...cleared.errors);
  let panel = {};
  if (meta.touchPanel !== false) {
    try {
      panel = writePanelSettings(home, { autoApplyOnStart: false });
    } catch (e) {
      errors.push(`panel-settings: ${e && e.message ? e.message : e}`);
    }
  }
  return {
    ok: errors.length === 0,
    removed: cleared.removed,
    marker: written.path,
    markerWritten: written.ok,
    panel,
    errors,
  };
}
