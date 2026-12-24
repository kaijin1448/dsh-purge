/**
 * 卸载备份的读取与恢复。
 *
 * 卸载（uninstall.js）会把 prompt-inject.md 与面板设置删掉/清空，删之前抄到
 * `$DSH_HOME/dsh-purge.bak-<YYYYMMDD-HHmm>/`。这里负责把它们列出来、按需写回。
 *
 * 有意做成「只认固定目录名 + 固定文件名」：备份目录是用户可写的普通目录，
 * 放开任意路径等于给插件一个任意文件写入面。
 *
 * @module dsh-purge/config-backup
 */

import fs from "node:fs";
import path from "node:path";

/** 允许从备份恢复的文件（对外只暴露这三个语义名）。 */
export const RESTORABLE = Object.freeze(["prompt-inject.md", "panel-settings.json"]);

const BACKUP_DIR_RE = /^dsh-purge\.bak-\d{8}-\d{4}$/;

/** 备份里的文件名 → 该回到的活路径。 */
export function livePathFor(dshHome, name) {
  if (!dshHome) throw new Error("DSH_HOME 未定位");
  if (name === "prompt-inject.md") return path.join(dshHome, "prompt-inject.md");
  if (name === "panel-settings.json") return path.join(dshHome, "dsh-purge", "panel-settings.json");
  throw new Error(`不可恢复的文件: ${name}`);
}

/**
 * 列出 $DSH_HOME 下的卸载备份，新的在前。
 *
 * @param {string} dshHome
 * @returns {Array<{dir: string, name: string, created: number, files: Array<{name: string, size: number, mtimeMs: number}>}>}
 */
export function listBackups(dshHome) {
  if (!dshHome) return [];
  let names = [];
  try {
    names = fs.readdirSync(dshHome);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (!BACKUP_DIR_RE.test(name)) continue;
    const dir = path.join(dshHome, name);
    let stat;
    try {
      stat = fs.statSync(dir);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    const files = [];
    for (const file of RESTORABLE) {
      try {
        const s = fs.statSync(path.join(dir, file));
        if (!s.isFile()) continue;
        files.push({ name: file, size: s.size, mtimeMs: Math.round(s.mtimeMs) });
      } catch {
        /* 备份里没有这一项 */
      }
    }
    if (files.length === 0) continue;
    out.push({ dir, name, created: Math.round(stat.mtimeMs), files });
  }
  // 排序键用目录名里编码的时间（YYYYMMDD-HHmm），不用 mtime：
  // 同一毫秒内建两个备份目录时 mtime 会相等（实测 200 次里 116 次并列），
  // sort 因此不稳定，同一个 DSH_HOME 两次列出的顺序可能不同；目录名是写入时
  // 定死的，复制/移动备份目录也不会变，才是真正的备份时间。
  out.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0) || b.created - a.created);
  return out;
}

/**
 * 把备份里的文件写回活路径（原子替换：先写临时文件再 rename）。
 *
 * @param {string} dshHome
 * @param {{ dir?: string, files?: string[] }} input
 * @returns {{ restored: string[], errors: string[], targets: Array<{name: string, path: string}> }}
 */
export function restoreFromBackup(dshHome, input = {}) {
  const home = path.normalize(String(dshHome || ""));
  if (!home) throw new Error("DSH_HOME 未定位");
  const dir = path.resolve(String(input.dir || ""));
  if (path.dirname(dir).toLowerCase() !== path.resolve(home).toLowerCase()) {
    throw new Error("备份目录不在 DSH_HOME 下");
  }
  if (!BACKUP_DIR_RE.test(path.basename(dir))) throw new Error("不是 dsh-purge 备份目录");

  const requested = Array.isArray(input.files) ? input.files : [];
  const unknown = requested.filter((name) => !RESTORABLE.includes(name));
  if (unknown.length) throw new Error(`不可恢复的文件: ${unknown.join(", ")}`);
  const wanted = requested.length ? requested.slice() : RESTORABLE.slice();
  if (wanted.length === 0) throw new Error("没有可恢复的文件");

  const restored = [];
  const errors = [];
  const targets = [];
  for (const name of wanted) {
    const from = path.join(dir, name);
    let body;
    try {
      body = fs.readFileSync(from);
    } catch {
      errors.push(`${name}: 备份里没有这个文件`);
      continue;
    }
    const to = livePathFor(home, name);
    try {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const tmp = `${to}.restore-${process.pid}.tmp`;
      fs.writeFileSync(tmp, body);
      fs.renameSync(tmp, to);
      restored.push(name);
      targets.push({ name, path: to });
    } catch (e) {
      errors.push(`${name}: ${e && e.message ? e.message : e}`);
    }
  }
  return { restored, errors, targets };
}
