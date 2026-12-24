/**
 * 换包脚本与计划任务引导脚本的形状测试。
 *
 * 两个真实踩过的坑固定在这里：
 * 1. PowerShell 5.1 用 -File 读脚本按 ANSI 解码 —— 脚本里出现非 ASCII 注释，
 *    整个脚本解析失败：spawn 成功、一行没执行、asar 永远没改名。
 * 2. 计划任务默认 DisallowStartIfOnBatteries=True —— 笔记本用电池时任务到点被跳过。
 *
 * 只做纯字符串断言，不注册任何真实任务、不跑 PowerShell。
 * 跑法：node test/desktop-scripts.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";

import { asarSwapScriptText, asarIdleScriptText, scheduledTaskBootstrap, swapLaunchOutcome, hiddenLauncherVbs } from "../lib/desktop.js";

const nonAscii = (text) => [...text].filter((ch) => ch.codePointAt(0) > 127);

test("换包 .ps1 是纯 ASCII（否则 PowerShell 5.1 解析失败）", () => {
  assert.deepEqual(nonAscii(asarSwapScriptText()), []);
  assert.deepEqual(nonAscii(asarIdleScriptText()), []);
});

test("换包 .ps1 会把拉起自己的计划任务删掉", () => {
  assert.match(asarSwapScriptText(), /schtasks\.exe \/delete \/tn 'dsh-purge-asar-swap' \/f/);
  assert.match(asarIdleScriptText(), /schtasks\.exe \/delete \/tn 'dsh-purge-asar-rename-idle' \/f/);
});

test("换包 .ps1 仍保留关键步骤：杀本安装进程 / robocopy 原生模块 / 改名 / 重启", () => {
  const ps = asarSwapScriptText();
  assert.match(ps, /Stop-HarnessInstall/);
  assert.match(ps, /robocopy\.exe \$unpacked \$appDir/);
  assert.match(ps, /Move-Item -LiteralPath \$AsarPath -Destination \$bak/);
  assert.match(ps, /Start-Process -FilePath \$ExePath/);
});

test("重启走 WMI，不挂在 PowerShell 控制台上（关窗口不会带走 DSH）", () => {
  for (const ps of [asarSwapScriptText(), asarIdleScriptText()]) {
    assert.match(ps, /Invoke-CimMethod -ClassName Win32_Process -MethodName Create/);
    assert.match(ps, /if \(-not \$relaunched\) \{ Start-Process -FilePath \$ExePath \}/);
  }
});

test("计划任务用 wscript 做壳，彻底不弹控制台窗口", () => {
  const vbs = "C:\\tmp\\dsh-purge-task-1.vbs";
  const boot = scheduledTaskBootstrap({
    scriptPath: "C:\\tmp\\swap.ps1",
    scriptArgs: ["-AsarPath", "C:\\a\\app.asar"],
    taskName: "dsh-purge-asar-swap",
    vbsPath: vbs,
    vbsText: hiddenLauncherVbs({ scriptPath: "C:\\tmp\\swap.ps1", scriptArgs: ["-AsarPath", "C:\\a\\app.asar"] }),
  });
  assert.match(boot, /System32\\wscript\.exe/);
  assert.match(boot, /\/\/nologo \/\/B/);
  assert.match(boot, /Set-Content -LiteralPath 'C:\\tmp\\dsh-purge-task-1\.vbs' -Value \$vbsText -Encoding ASCII/);
  assert.doesNotMatch(boot, /-Execute 'powershell\.exe'/, "有 wscript 壳时不再直接起 powershell");
});

test("VBS 壳以窗口样式 0 隐藏拉起 PowerShell，内容纯 ASCII", () => {
  const vbs = hiddenLauncherVbs({
    scriptPath: "C:\\tmp\\swap.ps1",
    scriptArgs: ["-WaitPid", "123", "-AsarPath", "C:\\a b\\app.asar"],
  });
  assert.deepEqual(nonAscii(vbs), []);
  assert.match(vbs, /CreateObject\("WScript\.Shell"\)/);
  assert.match(vbs, /, 0, False/, "0 = 隐藏窗口，False = 不等待");
  assert.match(vbs, /"C:\\a b\\app\.asar"/, "带空格的参数要加引号");
});

test("没给 VBS 时退回 powershell 直起，但仍带 -WindowStyle Hidden", () => {
  const boot = scheduledTaskBootstrap({
    scriptPath: "C:\\tmp\\swap.ps1",
    taskName: "dsh-purge-asar-swap",
  });
  assert.match(boot, /-WindowStyle Hidden/);
});

test("换包任务默认 0 延迟：不再把诊断页让出来", () => {
  const boot = scheduledTaskBootstrap({
    scriptPath: "C:\\tmp\\swap.ps1",
    taskName: "dsh-purge-asar-swap",
  });
  assert.match(boot, /AddSeconds\(0\)/);
  assert.doesNotMatch(boot, /AddSeconds\(2\)/);
});

test("已打补丁的宿主不再叠 robocopy 原生模块（否则会把补丁覆盖回原样）", () => {
  for (const ps of [asarSwapScriptText(), asarIdleScriptText()]) {
    assert.match(ps, /-and -not \$patched\)/);
    assert.match(ps, /index\.js\.dshpurge\.bak/);
  }
});

test("计划任务引导：电池可用 + 登录态 + 幂等注册", () => {
  const boot = scheduledTaskBootstrap({
    scriptPath: "C:\\Users\\x\\AppData\\Local\\Temp\\dsh-purge-asar-swap-1.ps1",
    scriptArgs: ["-WaitPid", "123", "-AsarPath", "C:\\a b\\app.asar", "-ExePath", "C:\\a b\\DSH Desktop.exe"],
    taskName: "dsh-purge-asar-swap",
  });
  assert.deepEqual(nonAscii(boot), [], "引导脚本也必须是纯 ASCII");
  assert.match(boot, /Register-ScheduledTask -TaskName 'dsh-purge-asar-swap'/);
  assert.match(boot, /-AllowStartIfOnBatteries/);
  assert.match(boot, /-DontStopIfGoingOnBatteries/);
  assert.match(boot, /-StartWhenAvailable/);
  assert.match(boot, /-Force/);
  assert.match(boot, /-LogonType Interactive/);
  // 带空格的路径必须被引号包住，否则 PowerShell 会把它拆成多个参数
  assert.match(boot, /"C:\\a b\\app\.asar"/);
  assert.match(boot, /"C:\\a b\\DSH Desktop\.exe"/);
  // 一次性任务：没有 RepetitionInterval
  assert.doesNotMatch(boot, /RepetitionInterval/);
});

test("计划任务引导：轮询型任务带 1 分钟节拍", () => {
  const boot = scheduledTaskBootstrap({
    scriptPath: "C:\\tmp\\idle.ps1",
    scriptArgs: ["-AsarPath", "C:\\a\\app.asar"],
    taskName: "dsh-purge-asar-rename-idle",
    repeatMinutes: 1,
  });
  assert.match(boot, /-RepetitionInterval \(New-TimeSpan -Minutes 1\)/);
});

test("换包启动失败时宿主保持运行（不许把 asar 没换的宿主杀掉）", () => {
  const none = swapLaunchOutcome({ task: false, wmi: false });
  assert.equal(none.ok, false);
  assert.equal(none.exit, false);
  assert.match(none.error, /未改名/);
  for (const input of [{ task: true }, { wmi: true }, { task: true, wmi: true }]) {
    const ok = swapLaunchOutcome(input);
    assert.equal(ok.ok, true);
    assert.equal(ok.exit, true);
  }
});

test("注册完立刻 Start 一次：一次性触发器落在过去时不会停在 267011", () => {
  const boot = scheduledTaskBootstrap({ scriptPath: "C:\tmp\swap.ps1", taskName: "dsh-purge-asar-swap" });
  assert.match(boot, /Start-ScheduledTask -TaskName 'dsh-purge-asar-swap'/);
});

test("轮询型任务的触发器留 5 秒余量，重复间隔才算得出来", () => {
  const boot = scheduledTaskBootstrap({
    scriptPath: "C:\tmp\idle.ps1",
    taskName: "dsh-purge-asar-rename-idle",
    repeatMinutes: 1,
  });
  assert.match(boot, /AddSeconds\(5\)/);
  assert.match(boot, /RepetitionInterval/);
});
