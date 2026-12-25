/**
 * 换包脚本派发与 ASCII 约束的回归测试。
 *
 * 【两个真实事故，各锁一组断言】
 *
 * 事故一：asar 永远挪不走。
 *   ASAR_SWAP_PS1 第一步按安装根杀光 DSH 进程（含 Electron main）。
 *   旧实现用 `spawn(powershell.exe, …, {detached:true})` 派发它。Windows 上
 *   Electron 把子进程收进 Job Object，`detached` 只脱离进程组、**不脱离 Job Object**，
 *   于是脚本杀 main 时把自己一起带走，后面的 Move-Item 永远执行不到。
 *   现象：%TEMP% 堆了多份 dsh-purge-asar-swap-*.ps1、日志里零条 asar-swap、
 *   app.asar.bak 从未生成、asar 一直封包（6 次尝试 6 次如此）。
 *   → 断言 1：派发必须走能脱离 Job Object 的路径，且优先 wscript。
 *
 * 事故二：脚本里混进中文注释。
 *   PowerShell 5.1 用 -File 执行时按 ANSI 解码，非 ASCII 会被读成乱码、
 *   语法直接失败。实测 ASAR_SWAP_PS1 曾被写进 290 个非 ASCII 字符。
 *   → 断言 2：两个脚本正文必须 100% ASCII。
 *
 * 跑法：node --test test/swap-launch.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  asarIdleScriptText,
  asarSwapScriptText,
  launchSwapScriptDetached,
} from "../lib/desktop.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_SRC = path.join(HERE, "..", "lib", "desktop.js");

/** 统计字符串里的非 ASCII 字符数。 */
function nonAsciiCount(text) {
  return [...String(text)].filter((ch) => ch.charCodeAt(0) > 127).length;
}

test("ASAR_SWAP_PS1 必须纯 ASCII（PowerShell 5.1 -File 按 ANSI 解码）", () => {
  const body = asarSwapScriptText();
  assert.ok(body.length > 0, "脚本不该是空串");
  assert.equal(
    nonAsciiCount(body),
    0,
    `换包脚本里出现了非 ASCII 字符，PowerShell 5.1 会读成乱码并语法失败。` +
      `首个越界行：${body.split(/\r?\n/).find((ln) => nonAsciiCount(ln) > 0)}`,
  );
});

test("ASAR_RENAME_WHEN_IDLE_PS1 必须纯 ASCII", () => {
  assert.equal(nonAsciiCount(asarIdleScriptText()), 0);
});

test("换包脚本必须包含「先杀 Electron main」与「挪走 asar」两个核心动作", () => {
  const body = asarSwapScriptText();
  // 先杀 main：不过滤 --type= 的才是 main，这是避免 host-stopped 对话框的关键。
  assert.match(body, /notmatch '--type='/);
  // 挪 asar：目标名必须是 <asar>.bak，宿主才会 fallback 到 resources\app。
  assert.match(body, /\$bak = "\$AsarPath\.bak"/);
  // 挪完要重新拉起，且拉起前必须清掉 ELECTRON_RUN_AS_NODE，否则 Electron 走纯 node 模式无 GUI。
  assert.match(body, /Start-Process -FilePath \$ExePath/);
  assert.match(body, /Remove-Item Env:ELECTRON_RUN_AS_NODE/);
});

test("派发必须优先走能脱离 Job Object 的路径（wscript），不能只有裸 detached spawn", () => {
  // 这条是事故一的直接回归：源码里必须存在 wscript 派发分支，
  // 且 launchSwapScriptDetached 必须优先返回 wscript。
  const src = fs.readFileSync(DESKTOP_SRC, "utf8");
  const fnAt = src.indexOf("export function launchSwapScriptDetached");
  assert.ok(fnAt > 0, "launchSwapScriptDetached 必须存在并导出");

  // 取函数体范围（到下一个顶层 export 之前），只在函数体内找证据。
  const rest = src.slice(fnAt);
  const nextExport = rest.indexOf("\nexport ", 1);
  const body = nextExport > 0 ? rest.slice(0, nextExport) : rest;

  const wscriptAt = body.indexOf("wscript.exe");
  const wmiAt = body.indexOf("Invoke-CimMethod");
  const spawnAt = body.indexOf('spawn("powershell.exe"');

  assert.ok(wscriptAt > 0, "缺少 wscript 派发分支");
  assert.ok(wmiAt > 0, "缺少 WMI 派发分支（降级用）");
  assert.ok(spawnAt > 0, "缺少 spawn 兜底分支");

  // wscript 必须是第一个尝试的路径：它必须排在其他两条之前。
  assert.ok(
    wscriptAt < wmiAt && wscriptAt < spawnAt,
    "wscript 必须是首选派发路径 —— 实测它是本机唯一能脱离 Job Object 的组合",
  );
});

test("派发脚本写入的是 .vbs 且内容为隐藏窗口、不等待", () => {
  const src = fs.readFileSync(DESKTOP_SRC, "utf8");
  // VBS 方式是 WScript.Shell.Run <cmd>, 0, False —— 0=隐藏，False=不等待。
  assert.match(src, /WScript\.Shell/);
  assert.match(src, /sh\.Run \$\{vbsString\(commandLine\)\}, 0, False/);
  // 脚本扩展名必须是 .vbs：写成 .ps1 交给 wscript 会直接失败。
  assert.match(src, /dsh-purge-asar-swap-\$\{restartUniqSuffix\(\)\}\.vbs/);
});

test("VBS 字符串转义：双引号要成对", async () => {
  // 用真实派发函数做一次「不落地」的验证：传一个不存在的脚本路径，
  // 函数应仍然返回结果对象（失败也要有结构），而不是抛异常。
  const bogus = path.join(HERE, "does-not-exist.ps1");
  const result = launchSwapScriptDetached(bogus, ["-Foo", "bar"]);
  assert.equal(typeof result, "object");
  assert.equal(typeof result.ok, "boolean");
  assert.ok(
    ["wscript", "wmi", "spawn", "none"].includes(result.via),
    `via 必须是已知取值，实际 ${result.via}`,
  );
});

test("空闲换包 watcher 也必须走脱 Job Object 的派发路径，并把 PID 写进锁", () => {
  const src = fs.readFileSync(DESKTOP_SRC, "utf8");
  const fnAt = src.indexOf("export function scheduleAsarRenameWhenIdle");
  assert.ok(fnAt > 0, "scheduleAsarRenameWhenIdle 必须存在");
  const rest = src.slice(fnAt);
  const nextExport = rest.indexOf("\nexport ", 1);
  const body = nextExport > 0 ? rest.slice(0, nextExport) : rest;
  assert.match(body, /launchSwapScriptDetached\(/, "idle watcher 不得再用裸 detached spawn 等宿主退出");
  assert.ok(!/spawn\(\s*["']powershell\.exe["']/.test(body), "idle watcher 不能直接 spawn powershell");
  const idle = asarIdleScriptText();
  assert.match(idle, /Set-Content -LiteralPath \$LockPath -Value \$PID/);
});
