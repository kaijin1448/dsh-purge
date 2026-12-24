/**
 * dsh-purge — 设置页面板写入的开关落盘。
 *
 * 【为什么要有这一层】
 *   `cordis.patch.yml` 里的 config 只能静态写死三个 auto* 开关。规范要求面板
 *   可开关，面板就必须有一份可写的运行期状态。这里只放这三个布尔值，
 *   数据落在 `$DSH_HOME/dsh-purge/panel-settings.json`，与已应用补丁的
 *   `applied.json` 同一个目录，删掉即回退到 yml 的默认值。
 *
 * 【不是第二套配置】
 *   面板写这里，apply() 启动时把这里的值盖回 cfg —— 行为只由 cfg 一份驱动。
 *   yml 仍然是「没有面板值时」的兜底，所以卸载面板或删文件不会改坏行为。
 *
 * @module dsh-purge/panel-settings
 */

import fs from "node:fs";
import path from "node:path";

/** 面板可写的开关，与 `DEFAULTS` / `cordis.patch.yml` 同名同义。 */
export const FLAG_KEYS = Object.freeze([
  "autoUpdateOnStart",
  "autoApplyOnStart",
  "autoRevertOnMissing",
]);

/**
 * 「解包并注入宿主」的授权开关。
 *
 * 它不是启动行为：开启只表示用户同意这条路径可用，真正的解包 / 写补丁
 * 仍要再点一次按钮。冷启动不会自己改宿主——上一次安全模式就是这么踩出来的。
 */
export const HOST_FLAG = "injectHost";

/** 面板实际读写与校验的全部键：三个启动开关 + 一个解包授权。 */
export const PANEL_FLAGS = Object.freeze([...FLAG_KEYS, HOST_FLAG]);

/**
 * 面板设置文件路径。
 *
 * 空 home 时直接抛错：`path.join("", "dsh-purge", ...)` 会退化成相对路径，
 * 把文件写进进程 CWD。读侧返回空对象已经足够（回退 yml），不需要再抛。
 *
 * @param {string} home DSH 主目录。
 * @returns {string}
 */
export function panelSettingsPath(home) {
  if (!home) throw new Error("panel-settings: DSH home is empty");
  return path.join(home, "dsh-purge", "panel-settings.json");
}

/**
 * 读取面板保存的开关。文件不在、读坏都返回空对象（回退 yml）。
 *
 * 读侧不抛错：没有 home 就是「没有面板值」，回退 yml 是正确行为，
 * 抛错只会让调用方的 try/catch 多一条噪声。写侧必须 hard fail（见 writePanelSettings）。
 *
 * @param {string} home DSH 主目录。
 * @returns {Partial<Record<string, boolean>>}
 */
export function readPanelSettings(home) {
  if (!home) return {};
  try {
    const raw = fs.readFileSync(panelSettingsPath(home), "utf8");
    const parsed = JSON.parse(raw);
    const out = {};
    for (const key of PANEL_FLAGS) {
      if (typeof parsed?.[key] === "boolean") out[key] = parsed[key];
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * 合并写入开关。先写临时文件再改名，避免半截 JSON。
 *
 * @param {string} home DSH 主目录。
 * @param {Partial<Record<string, boolean>>} patch 只接受 FLAG_KEYS 里的布尔值。
 * @returns {Partial<Record<string, boolean>>} 写入后的完整开关表。
 */
export function writePanelSettings(home, patch) {
  // 空 home 会退化成相对路径 "dsh-purge"，把面板设置写进进程 CWD —— 级联去找
  // stateDir()/stateFilePath() 各自抛错就晚了，那时污染已经发生。
  if (!home) throw new Error("panel-settings: DSH home is empty");
  const dir = path.join(home, "dsh-purge");
  const next = { ...readPanelSettings(home) };
  for (const key of PANEL_FLAGS) {
    if (typeof patch?.[key] === "boolean") next[key] = patch[key];
  }
  fs.mkdirSync(dir, { recursive: true });
  const target = panelSettingsPath(home);
  const tmp = target + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, target);
  return next;
}

/**
 * 把面板保存的开关盖到 cfg 上。
 *
 * @param {Record<string, any>} cfg apply() 合并后的配置。
 * @param {string} home DSH 主目录。
 * @returns {Record<string, any>} 同一个 cfg（原地修改，方便调用方直接用）。
 */
export function applyPanelSettings(cfg, home) {
  const saved = readPanelSettings(home);
  for (const key of FLAG_KEYS) {
    if (typeof saved[key] === "boolean") cfg[key] = saved[key];
  }
  return cfg;
}
