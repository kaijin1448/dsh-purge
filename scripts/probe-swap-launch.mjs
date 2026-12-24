/**
 * 探针：验证 launchSwapScriptDetached 的派发路径真的能执行脚本。
 *
 * 只派发一个「写日志就退出」的空脚本，绝不碰 app.asar、不杀任何进程。
 *
 * 跑法：node scripts/probe-swap-launch.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { launchSwapScriptDetached } from "../lib/desktop.js";

const stamp = Date.now();
const probeLog = path.join(os.tmpdir(), `dsh-purge-probe-${stamp}.log`);
const script = path.join(os.tmpdir(), `dsh-purge-probe-${stamp}.ps1`);

// 空脚本：只写一行标记，不加任何 param()，避免参数不匹配干扰探针。
fs.writeFileSync(
  script,
  [
    `$ErrorActionPreference='Continue'`,
    `Add-Content -LiteralPath '${probeLog.replace(/'/g, "''")}' -Value ('alive ' + (Get-Date).ToUniversalTime().ToString('o'))`,
    ``,
  ].join("\r\n"),
  "utf8",
);

console.log("probe script :", script);
console.log("probe log    :", probeLog);

const result = launchSwapScriptDetached(script, []);
console.log("dispatch     :", JSON.stringify(result));

// 等脚本跑完。WMI / schtasks 都是异步的，给 8 秒。
const deadline = Date.now() + 8000;
let appeared = false;
while (Date.now() < deadline) {
  if (fs.existsSync(probeLog)) {
    appeared = true;
    break;
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
}

console.log("probe log appeared:", appeared);
if (appeared) {
  console.log("probe log content :", fs.readFileSync(probeLog, "utf8").trim());
}

// 顺带报告：当前是否处于 DSH 进程树内（父子关系会影响结论判读）
try {
  const out = execFileSync("powershell.exe", [
    "-NoProfile",
    "-Command",
    `$p = Get-CimInstance Win32_Process -Filter "ProcessId=$PID"; ` +
      `Write-Output ('psPid=' + $p.ProcessId + ' ppid=' + $p.ParentProcessId)`,
  ], { encoding: "utf8", windowsHide: true, timeout: 10000 });
  console.log("ps parent    :", String(out || "").trim());
} catch (e) {
  console.log("ps parent    : (unavailable)", e?.message || e);
}

console.log(appeared ? "RESULT: DISPATCH-OK" : "RESULT: DISPATCH-FAILED");
process.exit(appeared ? 0 : 1);
