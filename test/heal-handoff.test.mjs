/**
 * healSealedHandoff 端到端测试：真的会挪 asar 吗？
 *
 * 这是本修复的核心断言。上一版把换包交给一个 detach 脚本，脚本没跑成时
 * 没有任何人能发现；healSealedHandoff 是那条缺失的重试路径，它必须：
 *   - 在交接单 pending + 解包目录可用时，真的把 app.asar 改名；
 *   - 改名成功后把交接单收口成 swapped；
 *   - 解包目录不可用时一步都不动。
 *
 * 用临时安装树（假 exe + 假 resources），不碰真实安装。
 * 跑法：node --test test/heal-handoff.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  PHASE_SWAPPED,
  PHASE_UNPACKED,
  PHASE_EXTRACTING,
  markExtracting,
  markUnpacked,
  readLedger,
} from "../lib/sealed-handoff.js";

/**
 * 造一棵「密封桌面」安装树：exe + resources/app.asar + resources/app。
 *
 * 注意：生产代码判定「解开的目录可用」用的是 `isAiBase()`，它的判据是
 * `<aiBase>/dsh-agent-instructions/lib` 目录存在。fixture 必须照这个真实判据造，
 * 否则测的是假命题。
 */
function makeInstall({ withAiBase = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-heal-"));
  const exe = path.join(root, "DSH Desktop.exe");
  const resources = path.join(root, "resources");
  const home = path.join(root, "home");
  fs.mkdirSync(resources, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(exe, "");
  const asar = path.join(resources, "app.asar");
  fs.writeFileSync(asar, "sealed-archive-bytes", "utf8");
  const appDir = path.join(resources, "app");
  const aiBase = path.join(appDir, "node_modules", "@deepseek-ai");
  if (withAiBase) {
    const instructions = path.join(aiBase, "dsh-agent-instructions", "lib");
    fs.mkdirSync(instructions, { recursive: true });
    fs.writeFileSync(path.join(instructions, "index.js"), "// patched host\n", "utf8");
  } else {
    // 目录在、@deepseek-ai 在，但没有 dsh-agent-instructions/lib —— 正是「解包不完整」的现场。
    fs.mkdirSync(aiBase, { recursive: true });
    fs.writeFileSync(path.join(aiBase, "placeholder.txt"), "incomplete extraction\n", "utf8");
  }
  return { root, exe, resources, home, asar, appDir, aiBase };
}

/** 在受控的进程环境下跑一段代码，结束后还原。 */
async function withInstallEnv(install, fn) {
  const prevResources = process.resourcesPath;
  const prevExec = process.execPath;
  const prevEnv = { ...process.env };
  process.resourcesPath = install.resources;
  process.execPath = install.exe;
  process.env.DSH_SURFACE = "desktop";
  process.env.DSH_HOME = install.home;
  delete process.env.DSH_BASE;
  try {
    return await fn();
  } finally {
    process.resourcesPath = prevResources;
    process.execPath = prevExec;
    process.env = prevEnv;
  }
}

test("healSealedHandoff：交接单 pending + 目录可用 → 真的把 asar 改名并收口 swapped", async () => {
  const install = makeInstall();
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    markUnpacked(install.home, { asar: install.asar, appDir: install.appDir, exe: install.exe });

    assert.equal(fs.existsSync(install.asar), true, "前置：asar 应还在");

    const result = core.healSealedHandoff({ home: install.home });

    assert.equal(result.needed, true, `应该判定需要换包，实际 ${JSON.stringify(result)}`);
    assert.equal(result.renamed, true, `应该真的改名成功，实际 ${JSON.stringify(result)}`);
    assert.equal(fs.existsSync(install.asar), false, "asar 必须已被挪走");
    assert.equal(fs.existsSync(`${install.asar}.bak`), true, "asar 应改名为 .bak 而不是删除");

    const ledger = readLedger(install.home);
    assert.equal(ledger.phase, PHASE_SWAPPED, "成功后交接单必须收口，否则每次启动都重复判定");
  });
});

test("healSealedHandoff：解包目录不可用 → 一步都不动，asar 原地保留", async () => {
  const install = makeInstall({ withAiBase: false });
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    markUnpacked(install.home, { asar: install.asar, appDir: install.appDir, exe: install.exe });

    const result = core.healSealedHandoff({ home: install.home });

    assert.equal(result.needed, false);
    assert.equal(result.reason, "app-dir-unusable");
    assert.equal(fs.existsSync(install.asar), true, "目录不可用时绝不能挪 asar，否则宿主起不来");
    assert.equal(readLedger(install.home).phase, PHASE_UNPACKED, "交接单保持原样等下次");
  });
});

test("healSealedHandoff：dryRun 只算不动手", async () => {
  const install = makeInstall();
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    markUnpacked(install.home, { asar: install.asar, appDir: install.appDir, exe: install.exe });

    const result = core.healSealedHandoff({ home: install.home, dryRun: true });
    assert.equal(result.needed, true, "dryRun 仍要如实报「需要换包」");
    assert.equal(fs.existsSync(install.asar), true, "dryRun 不许动文件");
  });
});

test("healSealedHandoff：asar 已不在 → 识别为换包已完成，不再动作", async () => {
  const install = makeInstall();
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    markUnpacked(install.home, { asar: install.asar, appDir: install.appDir, exe: install.exe });
    // 模拟外部脚本已经跑过。
    fs.renameSync(install.asar, `${install.asar}.bak`);

    const result = core.healSealedHandoff({ home: install.home });
    assert.equal(result.needed, false);
    assert.equal(result.reason, "asar-gone");
    assert.equal(readLedger(install.home).phase, PHASE_SWAPPED, "asar 已挪走就该把单子收口");
  });
});

test("sealedHandoffStatus：如实报 phase / pending / sealed / ready", async () => {
  const install = makeInstall();
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    markUnpacked(install.home, { asar: install.asar, appDir: install.appDir, exe: install.exe });

    const status = core.sealedHandoffStatus(install.home);
    assert.equal(status.phase, PHASE_UNPACKED);
    assert.equal(status.pending, true);
    assert.equal(status.sealed, true, "asar 还在 → sealed 必须为真，这是「补丁此刻不生效」的判据");
    assert.equal(status.ready, true, "解包目录可用");
    assert.equal(status.asar, install.asar);

    fs.renameSync(install.asar, `${install.asar}.bak`);
    const after = core.sealedHandoffStatus(install.home);
    assert.equal(after.sealed, false, "asar 挪走后 sealed 必须转假");
  });
});

test("sealedHandoffStatus：asar 已挪走时 pending 必须是 false（文件系统才是权威）", async () => {
  // 回归一个会造成假警报的 bug：describeLedger 只按 phase !== "swapped" 判 pending，
  // 它不知道文件系统成了什么样。换包成功后 phase 仍停在 unpacked（只有
  // healSealedHandoff 那条路会收口），于是面板永远显示「换包未完成」，
  // 而宿主其实早就从 resources/app 加载、补丁已生效。假警报比没警报更糟。
  const install = makeInstall();
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    markUnpacked(install.home, { asar: install.asar, appDir: install.appDir, exe: install.exe });
    // 只挪文件，不改交接单 —— 模拟「换包由外部脚本完成，交接单没来得及收口」。
    fs.renameSync(install.asar, `${install.asar}.bak`);

    assert.equal(readLedger(install.home).phase, PHASE_UNPACKED, "前置：交接单仍是 unpacked");

    const status = core.sealedHandoffStatus(install.home);
    assert.equal(status.sealed, false, "asar 不在了");
    assert.equal(status.pending, false, "asar 不在 = 换包真完成，不能报 pending");
    assert.equal(status.phase, PHASE_SWAPPED, "查询时应把交接单收口成 swapped");
    assert.equal(readLedger(install.home).phase, PHASE_SWAPPED, "收口必须落盘，避免每次重算");
  });
});

test("定位参数必须透传：外部进程（非桌面壳）也要能判出封包态", async () => {
  // 回归一个真实踩过的坑：inferInterruptedHandoff / sealedHandoffStatus 内部
  // 调 sealedAsarHandoff() 时漏传 execPath / resourcesPath，于是只有在
  // 「本进程正好是桌面壳」时才判得出来；自检脚本、测试、任何外部 node 进程
  // 一律判成「未封包」，自愈永远不触发而没人发现。
  const install = makeInstall();
  const prevResources = process.resourcesPath;
  const prevExec = process.execPath;
  const prevEnv = { ...process.env };
  // 故意不让本进程看起来像桌面壳。
  process.resourcesPath = path.join(path.sep, "nonexistent-resources");
  process.execPath = process.platform === "win32" ? "C:\\Windows\\System32\\node.exe" : "/usr/bin/node";
  process.env.DSH_HOME = install.home;
  delete process.env.DSH_SURFACE;
  try {
    const core = await import("../lib/core.js");
    const locate = {
      execPath: install.exe,
      resourcesPath: install.resources,
      surface: "desktop",
    };
    // 解开目录里得有我们打过的痕，否则 app-dir-unpatched 安全阀会挡住（那是正确行为）。
    const promptFile = path.join(install.aiBase, "dsh-system-prompt", "lib", "index.js");
    fs.mkdirSync(path.dirname(promptFile), { recursive: true });
    fs.writeFileSync(
      promptFile,
      "// [dsh-purge] identity stripped\n// [dsh-purge] complete prompt keeps inject\n// system-prompt/assemble\n",
      "utf8",
    );

    // 不带 locate：环境不成立，判为 not-sealed（这是正确行为，不是 bug）。
    const without = core.inferInterruptedHandoff({ home: install.home });
    assert.equal(without.interrupted, false);

    // 带 locate：必须能认出「asar 还在 + 解开目录可用」。
    const withLocate = core.inferInterruptedHandoff({ home: install.home, ...locate });
    assert.equal(
      withLocate.interrupted,
      true,
      `透传 exe/resourcesPath 后必须判出换包未完成，实际 ${JSON.stringify(withLocate)}`,
    );

    const status = core.sealedHandoffStatus(install.home, locate);
    assert.equal(status.sealed, true, "sealedHandoffStatus 也必须接受并透传定位参数");
  } finally {
    process.resourcesPath = prevResources;
    process.execPath = prevExec;
    process.env = prevEnv;
  }
});

test("没有交接单时从磁盘现状反推：asar 还在 + 目录可用 + 有清洗标记 → 判为未完成", async () => {
  // 升级上来的机器没有交接单（本版才引入），但现状就是换包未完成。
  // 只信交接单等于对存量故障视而不见。
  const install = makeInstall();
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    // 关键：不写交接单。只把解开目录做成「已被 dsh-purge 清洗过」的样子。
    const promptFile = path.join(install.aiBase, "dsh-system-prompt", "lib", "index.js");
    fs.mkdirSync(path.dirname(promptFile), { recursive: true });
    fs.writeFileSync(
      promptFile,
      "// [dsh-purge] identity stripped\n// [dsh-purge] complete prompt keeps inject\n// system-prompt/assemble\n",
      "utf8",
    );

    const locate = { execPath: install.exe, resourcesPath: install.resources, surface: "desktop" };
    const status = core.sealedHandoffStatus(install.home, locate);
    assert.equal(status.sealed, true);
    assert.equal(status.inferred, true, "没有交接单时应走 inferred 分支");
    assert.equal(status.pending, true, "推断出的未完成态必须报 pending，否则面板又是假绿");
  });
});

test("healSealedHandoff：extracting + 完整 appDir → 提升 unpacked 并完成换包", async () => {
  const install = makeInstall();
  // 完整宿主目录：package.json 的 main 指向真实入口。
  fs.writeFileSync(path.join(install.appDir, "package.json"), JSON.stringify({ name: "dsh-desktop", main: "./out/main/index.js" }), "utf8");
  fs.mkdirSync(path.join(install.appDir, "out", "main"), { recursive: true });
  fs.writeFileSync(path.join(install.appDir, "out", "main", "index.js"), "// host entry\n", "utf8");
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    markExtracting(install.home, { asar: install.asar, appDir: install.appDir, exe: install.exe });
    const result = core.healSealedHandoff({ home: install.home });
    assert.equal(result.needed, true, JSON.stringify(result));
    assert.equal(result.renamed, true, JSON.stringify(result));
    assert.equal(fs.existsSync(install.asar), false, "完整目录才允许挪走 asar");
    assert.equal(readLedger(install.home).phase, PHASE_SWAPPED);
  });
});

test("healSealedHandoff：extracting + 半成品 appDir（缺 package.json）→ 绝不换包", async () => {
  const install = makeInstall();
  // 默认 fixture 没有 package.json / out 入口，正是“只有 node_modules”的半成品。
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    markExtracting(install.home, { asar: install.asar, appDir: install.appDir, exe: install.exe });
    const result = core.healSealedHandoff({ home: install.home });
    assert.equal(result.needed, true, JSON.stringify(result));
    assert.equal(result.reason, "extraction-interrupted");
    assert.equal(result.incomplete, true);
    assert.notEqual(result.renamed, true);
    assert.equal(fs.existsSync(install.asar), true, "半成品目录下 asar 必须原样保留");
    assert.equal(readLedger(install.home).phase, PHASE_EXTRACTING);
  });
});

test("inferInterruptedHandoff：extracting 即使目录不完整也算未完成，不许 autoRevert", async () => {
  const install = makeInstall({ withAiBase: false });
  await withInstallEnv(install, async () => {
    const core = await import("../lib/core.js");
    markExtracting(install.home, { asar: install.asar, appDir: install.appDir, exe: install.exe });
    const locate = { execPath: install.exe, resourcesPath: install.resources, surface: "desktop" };
    const inferred = core.inferInterruptedHandoff({ home: install.home, ...locate });
    assert.equal(inferred.interrupted, true, JSON.stringify(inferred));
    assert.equal(inferred.reason, "extraction-interrupted");
  });
});
