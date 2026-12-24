/**
 * 卸载收尾的回归测试：官方态还原 + 配置备份 + 计划任务清理。
 *
 * 全程在临时目录里跑，不碰真实安装、不执行 schtasks。
 * 跑法：node test/uninstall.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  backupUserConfig,
  deleteSwapTasks,
  planSealedRestore,
  applySealedRestore,
  stripPluginFromPackage,
  listInstalledProfiles,
  pendingCleanupPath,
  runPendingCleanup,
  writePendingCleanup,
  collectFullCleanupDirs,
  SWAP_TASK_NAMES,
} from "../lib/uninstall.js";
import { uninstallCleanupScriptText } from "../lib/desktop.js";
import { listProfileDirs, removeProfileBodyInsert } from "../lib/profile-insert.js";

function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("stripPluginFromPackage 同时清掉 generationProjection 里的死记录", () => {
  const pkg = {
    dependencies: { "dsh-purge": "1.1.74", other: "1.0.0" },
    pnpm: { overrides: { "dsh-purge": "1.1.74", other: "1.0.0" } },
    dsh: {
      profile: { bundles: ["dsh-purge", "other"] },
      desktop: {
        disabled: ["dsh-purge", "keep"],
        generationProjection: {
          version: 1,
          plugins: { "dsh-purge": { generationId: "dsh-purge+1.1.74+abc" }, other: { generationId: "x" } },
        },
      },
    },
  };
  assert.equal(stripPluginFromPackage(pkg), true);
  assert.equal(pkg.dependencies["dsh-purge"], undefined);
  assert.equal(pkg.dependencies.other, "1.0.0");
  assert.deepEqual(pkg.dsh.profile.bundles, ["other"]);
  assert.deepEqual(pkg.dsh.desktop.disabled, ["keep"]);
  assert.equal(pkg.dsh.desktop.generationProjection.plugins["dsh-purge"], undefined);
  assert.ok(pkg.dsh.desktop.generationProjection.plugins.other);
  assert.equal(pkg.pnpm.overrides["dsh-purge"], undefined);
  assert.equal(pkg.pnpm.overrides.other, "1.0.0");
});

test("profile 残留扫描不依赖 listInstalledProfiles：只剩 insert 的 profile 也会被清理", () => {
  const home = tmp("dsh-purge-uninst-home-");
  const profileDir = path.join(home, "profiles", "desktop");
  fs.mkdirSync(profileDir, { recursive: true });
  const fp = path.join(profileDir, "cordis.patch.yml");
  const residual = [
    "- insert:",
    "    - id: dsh-purge",
    "      name: dsh-purge",
    "      inject: [ systemPrompt, tools ]",
    "",
  ].join("\n");
  fs.writeFileSync(fp, residual, "utf8");
  // package.json 不再提到 dsh-purge、node_modules 也没有 → listInstalledProfiles 会跳过
  fs.writeFileSync(path.join(profileDir, "package.json"), JSON.stringify({ name: "profile" }), "utf8");
  assert.deepEqual(listInstalledProfiles(home), []);
  const dirs = listProfileDirs(home);
  assert.deepEqual(dirs, [profileDir]);
  const results = dirs.map((dir) => removeProfileBodyInsert(dir));
  assert.equal(results[0].changed, true);
  assert.ok(results[0].backup && fs.existsSync(results[0].backup));
  assert.equal(fs.readFileSync(fp, "utf8"), "[]\n");
  assert.doesNotMatch(fs.readFileSync(fp, "utf8"), /dsh-purge/);
});

test("planSealedRestore：asar 缺失但有 .bak 时换回来，解包目录与 junction 交给 cleanup", () => {
  const root = tmp("dsh-purge-uninst-");
  const resources = path.join(root, "resources");
  fs.mkdirSync(path.join(resources, "app"), { recursive: true });
  fs.mkdirSync(path.join(root, ".build", "office-runtime"), { recursive: true });
  fs.writeFileSync(path.join(resources, "app.asar.bak"), "asar");

  const plan = planSealedRestore({ resourcesDir: resources });
  assert.equal(plan.ok, true);
  assert.equal(plan.actions.filter((a) => a.kind === "renameAsar").length, 1);

  const result = applySealedRestore(plan);
  assert.equal(result.renamed, true);
  assert.equal(fs.existsSync(path.join(resources, "app.asar")), true);
  assert.equal(fs.existsSync(path.join(resources, "app.asar.bak")), false);
  assert.deepEqual(result.cleanup.sort(), [
    path.join(resources, "app"),
    path.join(root, ".build", "office-runtime"),
  ].sort());
});

test("planSealedRestore：已经是官方封装形态时什么都不做", () => {
  const root = tmp("dsh-purge-uninst-");
  const resources = path.join(root, "resources");
  fs.mkdirSync(resources, { recursive: true });
  fs.writeFileSync(path.join(resources, "app.asar"), "asar");
  const plan = planSealedRestore({ resourcesDir: resources });
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.actions, []);
  assert.deepEqual(applySealedRestore(plan).cleanup, []);
});

test("planSealedRestore：没有 resources 目录时返回不适用", () => {
  assert.equal(planSealedRestore({ resourcesDir: "" }).ok, false);
});

test("backupUserConfig 把注入文件与面板设置抄到 dsh-purge.bak-<ts>", () => {
  const home = tmp("dsh-purge-home-");
  fs.writeFileSync(path.join(home, "prompt-inject.md"), "inject body", "utf8");
  fs.mkdirSync(path.join(home, "dsh-purge"), { recursive: true });
  fs.writeFileSync(path.join(home, "dsh-purge", "panel-settings.json"), '{"autoApplyOnStart":true}', "utf8");

  const result = backupUserConfig(home, new Date(2026, 9, 21, 12, 30));
  assert.equal(result.dir, path.join(home, "dsh-purge.bak-20261021-1230"));
  assert.deepEqual(result.copied.sort(), ["panel-settings.json", "prompt-inject.md"]);
  assert.equal(fs.readFileSync(path.join(result.dir, "prompt-inject.md"), "utf8"), "inject body");
  assert.match(fs.readFileSync(path.join(result.dir, "panel-settings.json"), "utf8"), /autoApplyOnStart/);
});

test("deleteSwapTasks：存在就删，不存在记为 missing", () => {
  const executed = [];
  const present = new Set([SWAP_TASK_NAMES[0]]);
  const run = (cmd, args) => {
    executed.push(args.join(" "));
    if (args[0] === "/query") {
      if (!present.has(args[2])) throw new Error("not found");
      return "";
    }
    if (args[0] === "/delete") present.delete(args[2]);
    return "";
  };
  if (process.platform !== "win32") {
    const skipped = deleteSwapTasks(run);
    assert.equal(skipped.skipped, true);
    return;
  }
  const result = deleteSwapTasks(run);
  assert.deepEqual(result.deleted, [SWAP_TASK_NAMES[0]]);
  assert.deepEqual(result.missing, [SWAP_TASK_NAMES[1]]);
  assert.deepEqual(result.errors, []);
  assert.ok(executed.some((line) => line.startsWith("/delete /tn dsh-purge-asar-swap")));
});

test("pending cleanup：写完下次启动能清掉解包目录，并自己删清单", () => {
  const home = tmp("dsh-purge-pending-");
  const appDir = path.join(home, "resources", "app");
  fs.mkdirSync(appDir, { recursive: true });
  fs.writeFileSync(path.join(appDir, "x.js"), "// x", "utf8");
  const junction = path.join(home, "resources", ".build", "office-runtime");
  fs.mkdirSync(junction, { recursive: true });

  const written = writePendingCleanup(home, [appDir, junction]);
  assert.equal(written.length, 2);
  assert.equal(fs.existsSync(pendingCleanupPath(home)), true);

  const cleaned = runPendingCleanup(home);
  assert.deepEqual(cleaned.errors, []);
  assert.equal(cleaned.removed.length, 2);
  assert.equal(fs.existsSync(appDir), false);
  assert.equal(fs.existsSync(junction), false);
  assert.equal(fs.existsSync(pendingCleanupPath(home)), false, "清单用完要删掉");
});

test("pending cleanup：重复写入会合并去重", () => {
  const home = tmp("dsh-purge-pending-");
  writePendingCleanup(home, [path.join(home, "a")]);
  const merged = writePendingCleanup(home, [path.join(home, "a"), path.join(home, "b")]);
  assert.equal(merged.length, 2);
});

test("full 模式额外清 redteam 与历史卸载备份", () => {
  const home = tmp("dsh-purge-full-");
  fs.mkdirSync(path.join(home, "redteam"), { recursive: true });
  fs.writeFileSync(path.join(home, "redteam", "x.json"), "{}", "utf8");
  fs.mkdirSync(path.join(home, "dsh-purge.bak-20261021-1239"), { recursive: true });
  fs.mkdirSync(path.join(home, "dsh-purge.bak-not-a-stamp"), { recursive: true });
  const dirs = collectFullCleanupDirs(home).map((d) => path.basename(d)).sort();
  assert.deepEqual(dirs, ["dsh-purge.bak-20261021-1239", "redteam"]);
});

test("非 full 模式不动 redteam 与备份（collectFullCleanupDirs 不由它调用）", () => {
  const home = tmp("dsh-purge-full-");
  fs.mkdirSync(path.join(home, "redteam"), { recursive: true });
  assert.equal(collectFullCleanupDirs(home).length, 1);
  // 目录名不符合 dsh-purge.bak-<stamp> 的一律不碰
  assert.equal(collectFullCleanupDirs(home).filter((d) => d.includes("bak")).length, 0);
});

test("卸载清场脚本是纯 ASCII 且会等进程退出、删清单、删自己的任务", () => {
  const ps = uninstallCleanupScriptText();
  assert.deepEqual([...ps].filter((ch) => ch.codePointAt(0) > 127), []);
  assert.match(ps, /Get-CimInstance Win32_Process/);
  assert.match(ps, /if \(\$holding\.Count -gt 0\) \{ exit 0 \}/, "进程还在就先退出，交给每分钟重跑");
  assert.match(ps, /Remove-Item -LiteralPath \$p -Recurse -Force/);
  assert.match(ps, /if \(\$left -eq 0\) \{/, "删干净才自删任务");
  assert.match(ps, /schtasks\.exe \/delete \/tn \$TaskName \/f/);
});
