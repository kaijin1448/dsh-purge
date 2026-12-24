/**
 * 只读自检：拿当前这台机器的真实状态跑一遍判定，确认修复能认出「换包未完成」。
 *
 * 不挪 asar、不写交接单、不改任何状态 —— 全部 dryRun。
 *
 * 【为什么必须显式传 exe】
 *   `sealedAsarHandoff()` 先看 `process.execPath` 是不是桌面壳。本脚本由 node.exe
 *   运行，execPath 指向 node 本身 → 判定不出桌面形态 → 一律返回「不封包」。
 *   那是脚本环境的假象，不是机器真实状态。所以这里直接把真实 exe 传进去。
 *
 * 跑法：node scripts/selfcheck-handoff.mjs [--allow-write]
 *   不带 --allow-write 时绝不写盘（inferInterruptedHandoff 会补写交接单，故不调用它）。
 */
import fs from "node:fs";
import path from "node:path";
import * as core from "../lib/core.js";
import * as stateReset from "../lib/state-reset.js";

const allowWrite = process.argv.includes("--allow-write");
const home = core.findDshHome();
const line = (k, v) => console.log(`${String(k).padEnd(26)} ${v}`);

/** 在常见位置找官方桌面 exe；找不到就说找不到，不猜。 */
function findDesktopExe() {
  const install = path.join(
    process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || "", "AppData", "Local"),
    "Programs",
    "DSH Desktop",
    "DSH Desktop.exe",
  );
  return fs.existsSync(install) ? install : "";
}

const exe = findDesktopExe();
// 定位参数必须显式传：本脚本由 node.exe 跑，execPath/resourcesPath 都不是宿主的值。
const locate = exe
  ? { execPath: exe, resourcesPath: path.join(path.dirname(exe), "resources"), surface: "desktop" }
  : { surface: "desktop" };

console.log("=== 环境 ===");
line("DSH_HOME", home || "(未定位)");
line("桌面 exe", exe || "(未找到)");
line("模式", allowWrite ? "允许写盘" : "只读");

console.log("\n=== 宿主形态 ===");
let sealed = null;
try {
  sealed = core.desktopAsarStillSealed(locate);
} catch (e) {
  sealed = `error:${e.message}`;
}
line("asar 仍封包", sealed);

const handoff = core.sealedAsarHandoff(locate);
line("handoff.asar", handoff?.asar || "(无)");
line("handoff.exe", handoff?.exe || "(无)");
if (handoff?.asar) {
  line("asar 是否仍是文件", fs.existsSync(handoff.asar));
  const appDir = path.dirname(handoff.asar) + path.sep + "app";
  line("解开目录", fs.existsSync(appDir) ? appDir : "(不存在)");
  const aiLib = path.join(appDir, "node_modules", "@deepseek-ai", "dsh-agent-instructions", "lib");
  line("解开目录可用(判据)", fs.existsSync(aiLib) ? "是（有 dsh-agent-instructions/lib）" : "否");
}

console.log("\n=== 交接单 ===");
const status = core.sealedHandoffStatus(home, locate);
line("phase", status.phase || "(空)");
line("pending", status.pending);
line("sealed", status.sealed);
line("ready", status.ready);
line("inferred", status.inferred);
line("attempts", status.attempts);
line("lastError", status.lastError || "(无)");

console.log("\n=== 推断 ===");
let inferred = null;
if (allowWrite) {
  inferred = core.inferInterruptedHandoff({ home, ...locate });
  line("interrupted", inferred.interrupted);
  line("reason", inferred.reason);
} else {
  // 只读路径：不调用会写盘的 inferInterruptedHandoff，改用状态推断分支的结论。
  line("interrupted", status.sealed && status.ready && status.pending);
  line("reason", status.inferred ? "inferred(只读推断)" : "(需 --allow-write 才补写交接单)");
}

console.log("\n=== 自动 tombstone ===");
const marker = stateReset.readRevertedMarker(home);
if (!marker) {
  line("reverted-at.json", "(不存在)");
} else {
  line("at", marker.at);
  line("reason", marker.reason || "(无)");
  line("asarRestored", marker.asarRestored);
  line("isAuto", stateReset.isAutoRevertedMarker(marker));
  line("是否当闸门", stateReset.revertedMoreThanInstall
    ? stateReset.revertedMoreThanInstall(home)
    : stateReset.revertedMoreRecentThanInstall(home));
}

console.log("\n=== 结论 ===");
const pendingNow = status.pending || (status.sealed && status.ready);
if (status.sealed && pendingNow) {
  console.log("✦ 本机被判为「换包未完成」：asar 还在、解开目录可用。");
  console.log("  修复后每次宿主启动都会重试移交 asar；旧版本只有一句 `asar 仍封包`，无重试路径。");
  if (!allowWrite) console.log("  （本次只读，未补写交接单；加 --allow-write 才会落盘）");
} else if (status.sealed && !status.ready) {
  console.log("✗ 宿主仍封包，但解开目录不可用 —— 需先完整解包，安全阀会阻止挪 asar。");
} else if (!status.sealed) {
  console.log("· 未检测到封包态（或未能定位桌面 exe）。");
} else {
  console.log("· 状态不足以判定。");
}
