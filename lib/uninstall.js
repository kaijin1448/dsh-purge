import fs from "node:fs";
import os from "node:os";
import { promises as fsp } from "node:fs";
import path from "node:path";
import * as core from "./core.js";
import * as hostctl from "./host.js";
import * as rules from "./rules.js";
import * as updater from "./update.js";
import { clearDrillGrant } from "./drill-grant.js";
import { clearOwnedSelectedDefault, removeStaleAgentPresetDir } from "./preset-default.js";
import { listProfileDirs, removeProfileBodyInsert } from "./profile-insert.js";
import * as stateReset from "./state-reset.js";
import { restoreOfficialArchiveFromBackup } from "./sealed-restore.js";

export function wasApplied(state) {
  if (!state) return false;
  if (state.has_backup) return true;
  if (Number(state.patches_applied) > 0) return true;
  return [state.shim_cmd, state.shim_ps1, state.shim_bin].includes("patched");
}

export function shouldDeletePluginTree(dir) {
  if (!dir) return false;
  let real;
  try {
    real = fs.realpathSync(dir);
  } catch {
    real = path.resolve(dir);
  }
  const n = real.replace(/[/\\]+/g, "/").toLowerCase();
  // npm link / file: 安装的 realpath 会指到用户源码目录；只认安装树路径，
  // 不按末段名字猜，避免卸载时把源码仓库整棵删掉。
  return n.includes("/node_modules/dsh-purge");
}

function isPurgeBundleItem(item) {
  if (typeof item === "string") return item === "dsh-purge" || item.startsWith("dsh-purge@");
  const id = item && (item.id || item.name);
  return id === "dsh-purge";
}

function stripBundleList(list) {
  if (!Array.isArray(list)) return { list, changed: false };
  const next = list.filter((item) => !isPurgeBundleItem(item));
  return { list: next, changed: next.length !== list.length };
}

export function stripPluginFromPackage(pkg) {
  if (!pkg || typeof pkg !== "object") return false;
  let changed = false;
  for (const key of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    if (pkg[key] && Object.prototype.hasOwnProperty.call(pkg[key], "dsh-purge")) {
      delete pkg[key]["dsh-purge"];
      changed = true;
    }
  }
  for (const key of ["bundles", "plugins"]) {
    const top = stripBundleList(pkg[key]);
    if (top.changed) {
      pkg[key] = top.list;
      changed = true;
    }
    const nested = pkg.dsh && pkg.dsh.profile ? pkg.dsh.profile[key] : null;
    const nest = stripBundleList(nested);
    if (nest.changed) {
      pkg.dsh.profile[key] = nest.list;
      changed = true;
    }
  }
  const desktop = pkg.dsh && pkg.dsh.desktop;
  if (desktop && typeof desktop === "object") {
    if (Array.isArray(desktop.disabled)) {
      const disabled = stripBundleList(desktop.disabled);
      if (disabled.changed) {
        desktop.disabled = disabled.list;
        changed = true;
      }
    }
    const projectionPlugins = desktop.generationProjection && desktop.generationProjection.plugins;
    if (
      projectionPlugins &&
      typeof projectionPlugins === "object" &&
      Object.prototype.hasOwnProperty.call(projectionPlugins, "dsh-purge")
    ) {
      delete projectionPlugins["dsh-purge"];
      changed = true;
    }
  }
  if (
    pkg.pnpm &&
    typeof pkg.pnpm === "object" &&
    pkg.pnpm.overrides &&
    typeof pkg.pnpm.overrides === "object" &&
    Object.prototype.hasOwnProperty.call(pkg.pnpm.overrides, "dsh-purge")
  ) {
    delete pkg.pnpm.overrides["dsh-purge"];
    changed = true;
  }
  return changed;
}

function readJson(fp) {
  try {
    return JSON.parse(fs.readFileSync(fp, "utf8"));
  } catch {
    return null;
  }
}

function writeJson(fp, value) {
  core.atomicWriteSync(fp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function pkgMentionsPurge(pkg) {
  if (!pkg) return false;
  if (pkg.dependencies?.["dsh-purge"] || pkg.devDependencies?.["dsh-purge"] || pkg.optionalDependencies?.["dsh-purge"]) return true;
  if (pkg.pnpm?.overrides && Object.prototype.hasOwnProperty.call(pkg.pnpm.overrides, "dsh-purge")) return true;
  if (pkg.dsh?.desktop?.generationProjection?.plugins && Object.prototype.hasOwnProperty.call(pkg.dsh.desktop.generationProjection.plugins, "dsh-purge")) return true;
  for (const key of ["bundles", "plugins"]) {
    if (Array.isArray(pkg[key]) && pkg[key].some(isPurgeBundleItem)) return true;
    const nested = pkg.dsh && pkg.dsh.profile ? pkg.dsh.profile[key] : null;
    if (Array.isArray(nested) && nested.some(isPurgeBundleItem)) return true;
  }
  return false;
}

export function listInstalledProfiles(dshHome = core.findDshHome()) {
  const root = path.join(dshHome, "profiles");
  if (!fs.existsSync(root)) return [];
  let names = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (name === ".generations" || name === "node_modules" || name === "staging") continue;
    const dir = path.join(root, name);
    try { if (!fs.statSync(dir).isDirectory()) continue; } catch { continue; }
    const pkgPath = path.join(dir, "package.json");
    const pkg = readJson(pkgPath);
    const nm = path.join(dir, "node_modules", "dsh-purge");
    if (!pkgMentionsPurge(pkg) && !fs.existsSync(nm)) continue;
    const spec = pkg?.dependencies?.["dsh-purge"] || pkg?.devDependencies?.["dsh-purge"] || "";
    out.push({ name, dir, spec: String(spec || ""), pkgPath, hasModule: fs.existsSync(nm) });
  }
  return out;
}

async function unlinkIfExists(fp) {
  try {
    await fsp.unlink(fp);
    return true;
  } catch (e) {
    if (e && e.code === "ENOENT") return false;
    throw e;
  }
}

async function rmIfExists(fp) {
  try {
    await fsp.rm(fp, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

async function removeOverride(dshHome) {
  const fp = core.findOverrideFile(dshHome);
  const ok = await unlinkIfExists(fp);
  return { path: fp, removed: ok };
}

async function resetRules(dshHome) {
  const reset = await rules.resetToOriginal(dshHome);
  const dir = rules.rulesDir(dshHome);
  const removedDir = await rmIfExists(dir);
  return { ...reset, rules_dir: dir, rules_dir_removed: removedDir };
}

function collectCleanupDirs(profiles, dshHome) {
  const seen = new Set();
  const cleanup = [];
  const remember = (dir) => {
    if (!dir) return;
    const abs = path.resolve(dir);
    const key = abs.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    cleanup.push(abs);
  };

  for (const p of profiles) {
    const nm = path.join(p.dir, "node_modules", "dsh-purge");
    if (!fs.existsSync(nm)) continue;
    let real = nm;
    try { real = fs.realpathSync(nm); } catch { /* keep nm */ }
    if (shouldDeletePluginTree(real)) {
      // 链接本身和真实目标都登记（realpath 去重不能吞掉链接路径本身，否则会留下悬空 junction）
      remember(nm);
      remember(real);
      // 若位于 DSH Desktop 的 .generations/live/<gen>/node_modules/dsh-purge 布局，
      // 把该插件独立的 generation 目录整体交给退出后 helper 清理，防止插件管理器从 generation 复活它。
      const genRoot = path.dirname(path.dirname(path.dirname(real)));
      if (
        path.basename(real).toLowerCase() === "dsh-purge"
        && path.basename(path.dirname(real)).toLowerCase() === "node_modules"
        && path.basename(genRoot).toLowerCase().startsWith("dsh-purge+")
      ) {
        remember(genRoot);
      }
    }
  }

  const dataDir = path.join(dshHome, "dsh-purge");
  remember(dataDir);

  const root = updater.pluginRoot();
  if (shouldDeletePluginTree(root)) remember(root);

  return cleanup;
}

function isPurgeGenerationId(v) {
  const s = typeof v === "string" ? v : (v && (v.id || v.name || v.generationId));
  return typeof s === "string" && (s === "dsh-purge" || s.startsWith("dsh-purge+"));
}

/**
 * DSH Desktop 的 generation 管理器按 profiles/.generations/desired.json 投影 package.json 与链接。
 * 只删 package.json 不删 desired.json，重启后 dsh-purge 会被原样投影回来（卸载“复活”的根因）。
 */
export function cleanGenerationRegistry(dshHome, report = {}) {
  report.removedGenerations = report.removedGenerations || [];
  report.cleanupExtra = report.cleanupExtra || [];
  report.warnings = report.warnings || [];
  const roots = [];
  const pushRoot = (r) => {
    if (r && !roots.some((x) => path.resolve(x).toLowerCase() === path.resolve(r).toLowerCase())) roots.push(r);
  };
  pushRoot(path.join(dshHome, "profiles"));
  pushRoot(path.join(os.homedir(), ".dsh", "profiles"));

  const extraCleanup = [];
  for (const profRoot of roots) {
    const genBase = path.join(profRoot, ".generations");
    const desiredPath = path.join(genBase, "desired.json");
    if (fs.existsSync(desiredPath)) {
      try {
        const list = JSON.parse(fs.readFileSync(desiredPath, "utf8"));
        if (Array.isArray(list)) {
          const next = list.filter((item) => !isPurgeGenerationId(item));
          const removedIds = list.filter(isPurgeGenerationId).map((v) => String(typeof v === "string" ? v : (v.id || v.name || v.generationId)));
          if (next.length !== list.length) {
            writeJson(desiredPath, next);
            report.removedGenerations.push(...removedIds);
          }
          for (const id of removedIds) {
            for (const bucket of ["live", "staging", "trash"]) {
              const dir = path.join(genBase, bucket, id);
              if (fs.existsSync(dir)) extraCleanup.push(dir);
            }
          }
        }
      } catch (e) {
        report.warnings.push(`desired.json: ${e && e.message ? e.message : e}`);
      }
    }
    // desired.json 缺项或已删，但目录还叫 dsh-purge+*：一并收进退出后清理，杜绝残留复活源。
    for (const bucket of ["live", "staging"]) {
      const bdir = path.join(genBase, bucket);
      if (!fs.existsSync(bdir)) continue;
      try {
        for (const name of fs.readdirSync(bdir)) {
          if (name === "dsh-purge" || name.toLowerCase().startsWith("dsh-purge+")) {
            extraCleanup.push(path.join(bdir, name));
          }
        }
      } catch { /* ignore */ }
    }
  }
  for (const dir of extraCleanup) {
    if (!report.cleanupExtra) report.cleanupExtra = [];
    if (!report.cleanupExtra.some((c) => path.resolve(c).toLowerCase() === path.resolve(dir).toLowerCase())) {
      report.cleanupExtra.push(dir);
    }
  }
}

/** 只删除 profile 下的 junction/symlink 链接本身，绝不触碰它指向的源码或 generation 目录。 */
function removeProfileLink(nm) {
  if (!nm || !fs.existsSync(nm)) return false;
  try {
    if (!fs.lstatSync(nm).isSymbolicLink()) return false;
    fs.rmdirSync(nm);
    return true;
  } catch {
    return false;
  }
}

function unregisterProfiles(profiles) {
  const stripped = [];
  const errors = [];
  for (const p of profiles) {
    try {
      const pkg = readJson(p.pkgPath) || {};
      if (stripPluginFromPackage(pkg)) {
        writeJson(p.pkgPath, pkg);
        stripped.push(p.name);
      }
    } catch (e) {
      errors.push({ profile: p.name, error: String(e && e.message ? e.message : e) });
    }
  }
  return { stripped, errors };
}

export async function uninstallPurge(options = {}) {
  const onStage = typeof options.onStage === "function" ? options.onStage : () => {};
  onStage("locate");
  const state = await core.gatherState();
  const applied = wasApplied(state);
  const dshHome = state.dsh_home || core.findDshHome();
  const report = {
    ok: true,
    applied,
    reverted: false,
    needRestart: true,
    patches: null,
    shim: null,
    flash: null,
    override: null,
    rules: null,
    presetDefault: null,
    stateReset: null,
    asarRestore: null,
    asarRestored: false,
    removeAppDir: false,
    exe: state.desktop_exe || "",
    profiles: [],
    profilePatches: [],
    stripped: [],
    removedJunctions: [],
    removedGenerations: [],
    cleanupExtra: [],
    drillGrantCleared: false,
    cleanup: [],
    errors: [],
    warnings: [],
  };

  // 卸载必须彻底：任何单步失败只记录告警，绝不提前 return 导致插件注册残留、封包不还原、重启清理不触发。
  const syncStep = (name, fn) => {
    try { return fn(); } catch (e) {
      report.warnings.push(`${name}: ${e && e.message ? e.message : e}`);
      return null;
    }
  };
  const asyncStep = async (name, fn) => {
    try { return await fn(); } catch (e) {
      report.warnings.push(`${name}: ${e && e.message ? e.message : e}`);
      return null;
    }
  };

  // 1. 撤补丁：覆盖所有探测到的宿主目录；无 .bak 的文件由 revertAll 的 official-baseline 兜底恢复。
  onStage("revert");
  const bases = [];
  const pushBase = (b) => {
    if (!b) return;
    const key = path.normalize(b).toLowerCase();
    if (!bases.some((x) => path.normalize(x).toLowerCase() === key)) bases.push(b);
  };
  pushBase(state.ai_base);
  syncStep("enumerate hosts", () => core.enumeratePatchAiBases({ discover: true }).forEach(pushBase));
  const allRev = { reverted: [], skipped: [], poisoned: [], errors: [] };
  for (const b of bases) {
    const r = await asyncStep(`revert patches (${b})`, () => core.revertAll(b));
    if (r) {
      allRev.reverted.push(...(r.reverted || []));
      allRev.skipped.push(...(r.skipped || []));
      allRev.poisoned.push(...(r.poisoned || []));
      for (const e of r.errors || []) allRev.errors.push(e);
      if ((r.reverted || []).length) report.reverted = true;
    }
  }
  report.patches = { reverted: allRev.reverted, skipped: allRev.skipped, poisoned: allRev.poisoned, errors: allRev.errors };
  if (allRev.errors.length) {
    report.warnings.push(`revert patches: ${allRev.errors.length} 个文件报错（已跳过中止，继续完整卸载）`);
  }

  // 2. 启动器、闪窗、提示词覆盖文件、规则、预设默认
  onStage("shim");
  report.shim = await asyncStep("revert shims", () => core.revertAllShims());
  report.flash = syncStep("revert cmd flash", () => core.revertCmdFlash(state.ai_base || undefined, dshHome || undefined));
  if (state.shim_cmd === "patched" || state.shim_ps1 === "patched" || state.shim_bin === "patched") report.reverted = true;
  onStage("flash");
  report.override = await asyncStep("remove override", () => removeOverride(dshHome));
  if (report.override && report.override.removed) report.reverted = true;
  report.rules = await asyncStep("reset rules", () => resetRules(dshHome));
  syncStep("clear preset default", () => {
    report.presetDefault = clearOwnedSelectedDefault({ dshHome });
    removeStaleAgentPresetDir(dshHome, "redteam");
  });

  // 3. 先落「已还原」tombstone、清掉已应用戳并关掉 autoApplyOnStart，防止退出前或重启时被自动重打。
  onStage("state-reset");
  syncStep("state reset", () => {
    report.stateReset = stateReset.resetApplyState(dshHome, { asarRestored: false, reason: "uninstall" });
  });

  // 4. 把官方 app.asar.bak 换回 app.asar：卸载后宿主回到官方封包，不再停在「插件根已解开」。
  onStage("asar-restore");
  syncStep("restore official app.asar", () => {
    const r = restoreOfficialArchiveFromBackup({ aiBase: state.ai_base || "", exe: state.desktop_exe || "" });
    report.asarRestore = r;
    if (r && r.ok && (r.restored || r.alreadySealed)) {
      report.asarRestored = true;
      stateReset.writeRevertedMarker(dshHome, { asarRestored: true, reason: "uninstall" });
    }
  });
  // removeAppDir 仅在官方 app.asar 已在盘上时交给 desktop helper 二次核验路径后清理 resources/app。
  report.removeAppDir = Boolean(report.asarRestored);

  // 5. 注销 profile 中的依赖/bundles/pnpm overrides/generationProjection，清理 insert 行并当场摘掉链接。
  onStage("cleanup");
  const profiles = syncStep("list profiles", () => listInstalledProfiles(dshHome)) || [];
  report.profiles = profiles.map((p) => p.name);
  syncStep("unregister profiles", () => {
    const unreg = unregisterProfiles(profiles);
    report.stripped = unreg.stripped;
    for (const x of unreg.errors) report.warnings.push(`unregister ${x.profile}: ${x.error}`);
  });
  // 兜底再扫一遍所有 profile 目录，确保 unregisterProfiles 中途失败后其余 profile 也不漏。
  for (const dir of listProfileDirs(dshHome)) {
    syncStep(`package strip (${dir})`, () => {
      const pkgPath = path.join(dir, "package.json");
      const pkg = readJson(pkgPath);
      if (pkg && stripPluginFromPackage(pkg)) writeJson(pkgPath, pkg);
    });
    syncStep(`body insert (${dir})`, () => {
      const result = removeProfileBodyInsert(dir);
      if (result && result.changed) {
        report.profilePatches.push({ dir, path: result.path, backup: result.backup || null });
      }
    });
    syncStep(`unlink node_modules (${dir})`, () => {
      if (removeProfileLink(path.join(dir, "node_modules", "dsh-purge"))) {
        report.removedJunctions.push(path.join(dir, "node_modules", "dsh-purge"));
      }
    });
  }
  syncStep("clear drill grant", () => {
    report.drillGrantCleared = clearDrillGrant(dshHome);
  });

  // 清掉 DSH Desktop 的 desired.json 里的 dsh-purge 记录（否则重启会被重新投影进 package.json）。
  syncStep("generation desired.json", () => cleanGenerationRegistry(dshHome, report));

  // 收集退出后清理目录（在摘掉 junction 之后，collectCleanupDirs 只收真实存在的 generation 目录与 state 目录；
  // 因此先并入上面收集的 profile 原始 node_modules 路径以保证残留链接也能清掉）。
  const cleanup = syncStep("collect cleanup", () => collectCleanupDirs(profiles, dshHome)) || [];
  for (const dir of report.cleanupExtra) {
    if (!cleanup.some((c) => path.resolve(c).toLowerCase() === path.resolve(dir).toLowerCase())) cleanup.push(dir);
  }
  for (const p of profiles) {
    const nm = path.join(p.dir, "node_modules", "dsh-purge");
    if (!cleanup.some((c) => path.resolve(c).toLowerCase() === path.resolve(nm).toLowerCase())) cleanup.push(nm);
  }
  report.cleanup = cleanup;
  onStage("done");
  return report;
}

export function scheduleCleanupRestart(opts = {}) {
  hostctl.scheduleCleanupRestart(opts);
}
