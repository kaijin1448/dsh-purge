/**
 * dsh-purge — 真正把官方封包换回来。
 *
 * 运行中的解包版从 resources/app 启动，原版 app.asar 被换包脚本改名成了
 * resources/app.asar.bak。旧的 /dsh-purge/revert 只还原被补丁改过的文件并清戳，
 * 没有把 bak 换回 asar，所以重启后仍加载解包目录，面板却显示“已还原官方包”。
 *
 * 本模块只负责可验证的换回动作：确认备份是有效的 asar 且版本与当前解包目录一致，
 * 然后在同目录原子改名回 app.asar。解包目录由重启助手在应用退出后清理，避免删除
 * 正在运行的 Electron 所映射的 .node 文件。
 */
import fs from "node:fs";
import path from "node:path";
import { readAsarFile } from "./official-baseline.js";
import { diskFs, invalidateAsarProbes } from "./extract-asar.js";

function fileStat(fp) {
  // Electron 的 fs 会把有效 app.asar 当虚拟目录；磁盘文件身份必须走 original-fs。
  try { return diskFs().statSync(fp); } catch { return null; }
}

function jsonFromAsar(asarPath, rel) {
  const buf = readAsarFile(asarPath, rel);
  if (!buf) return null;
  try { return JSON.parse(buf.toString("utf8")); } catch { return null; }
}

/** 从 aiBase / exe 定位官方 resources 布局；不存在的路径也返回，调用方按布尔检查。 */
export function officialRestorePaths({ aiBase = "", exe = "" } = {}) {
  let appDir = "";
  if (aiBase) {
    let dir = path.resolve(String(aiBase));
    for (let i = 0; i < 12; i += 1) {
      if (path.basename(dir).toLowerCase() === "app") { appDir = dir; break; }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  if (!appDir && exe) appDir = path.join(path.dirname(path.resolve(String(exe))), "resources", "app");
  const resources = appDir ? path.dirname(appDir) : "";
  return {
    appDir,
    resources,
    asar: resources ? path.join(resources, "app.asar") : "",
    backup: resources ? path.join(resources, "app.asar.bak") : "",
  };
}

/**
 * 把 app.asar.bak 原子改名回 app.asar。
 * @param {{aiBase?:string, exe?:string, validate?:boolean, dryRun?:boolean}} [options]
 */
export function restoreOfficialArchiveFromBackup({ aiBase = "", exe = "", validate = true, dryRun = false } = {}) {
  const paths = officialRestorePaths({ aiBase, exe });
  const { appDir, asar, backup } = paths;
  if (!asar || !backup) return { ok: false, error: "无法定位官方 resources 目录" };

  const sealed = fileStat(asar);
  if (sealed?.isFile()) {
    // 已经存在官方封包：不覆盖。若解包目录只是残留，重启助手会清掉它。
    return { ok: true, alreadySealed: true, restored: false, asar, backup, appDir, size: sealed.size };
  }
  const src = fileStat(backup);
  if (!src?.isFile()) return { ok: false, error: `官方备份不存在：${backup}`, asar, backup, appDir };
  if (!src.size) return { ok: false, error: "官方备份是 0 字节文件", asar, backup, appDir };

  let archiveVersion = "";
  let desktopVersion = "";
  if (validate) {
    if (!fileStat(path.join(appDir, "package.json"))?.isFile()) {
      return { ok: false, error: `解包目录缺少 package.json，无法核对版本：${appDir}`, asar, backup, appDir };
    }
    const pkgInArchive = jsonFromAsar(backup, "node_modules/@deepseek-ai/dsh/package.json");
    const pkgOnDisk = jsonFromAsar(backup, "package.json");
    let desktopOnDisk = null;
    try { desktopOnDisk = JSON.parse(fs.readFileSync(path.join(appDir, "package.json"), "utf8")); } catch { /* handled below */ }
    if (!pkgInArchive?.version || !desktopOnDisk?.version) {
      return { ok: false, error: "官方备份不是可读取的 asar 归档", asar, backup, appDir };
    }
    archiveVersion = String(pkgInArchive.version);
    desktopVersion = String(desktopOnDisk.version);
    // 用同一份备份里的 dsh 版本核对磁盘上的解包版；桌面壳版本也从归档核对一次。
    let savedDesktopVersion = String(pkgOnDisk?.version || "");
    if (!savedDesktopVersion) return { ok: false, error: "官方备份缺少桌面壳 package.json", asar, backup, appDir };
    let diskDsh = null;
    try { diskDsh = JSON.parse(fs.readFileSync(path.join(appDir, "node_modules", "@deepseek-ai", "dsh", "package.json"), "utf8")); } catch { /* handled below */ }
    if (!diskDsh?.version) return { ok: false, error: "解包目录缺少 @deepseek-ai/dsh，无法核对版本", asar, backup, appDir };
    if (String(diskDsh.version) !== archiveVersion || desktopVersion !== savedDesktopVersion) {
      return {
        ok: false,
        error: `官方备份与解包目录版本不一致（备份 dsh ${archiveVersion} / desktop ${savedDesktopVersion}；磁盘 dsh ${diskDsh.version} / desktop ${desktopVersion}）`,
        asar, backup, appDir, archiveVersion, desktopVersion,
      };
    }
  }
  if (dryRun) {
    return { ok: true, dryRun: true, restored: false, willRestore: true, asar, backup, appDir, size: src.size, archiveVersion, desktopVersion };
  }

  // 同一目录里的 rename 是原子的；杀毒/索引短暂占位时重试，失败不改动 backup。
  let lastError = null;
  for (let i = 0; i < 20; i += 1) {
    try {
      diskFs().renameSync(backup, asar);
      invalidateAsarProbes();
      const out = fileStat(asar);
      if (!out?.isFile() || out.size !== src.size) {
        // 理论上 rename 不会半截；若不匹配，尽力把原件改回备份名。
        try { if (out?.isFile()) diskFs().renameSync(asar, backup); invalidateAsarProbes(); } catch { /* keep the error below */ }
        return { ok: false, error: "换回后的 app.asar 大小与官方备份不一致", asar, backup, appDir };
      }
      return { ok: true, restored: true, alreadySealed: false, asar, backup, appDir, size: out.size, archiveVersion, desktopVersion };
    } catch (e) {
      lastError = e;
      const until = Date.now() + 150;
      while (Date.now() < until) { /* short retry backoff; this runs once during an explicit revert */ }
    }
  }
  return { ok: false, error: `官方 asar 换回失败：${lastError?.message || lastError || "unknown"}`, asar, backup, appDir };
}
