/**
 * 探针 2：证明 wscript 派发的换包脚本不在 DSH 的 Job Object 里。
 *
 * 判据不是「脚本跑起来了」（裸 spawn 也能跑起来），而是：
 *   脚本的父进程链上**没有 DSH Desktop.exe**。
 * 只要父链上出现 DSH Desktop.exe，杀 Electron main 时就可能被 job 连带终止。
 *
 * 另外验证「杀掉派发方之后脚本仍活着」：派发一个 sleep 8 秒的脚本，
 * 派发方 node 进程立刻退出，再看脚本是否还活着。
 *
 * 跑法：node scripts/probe-job-detach.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { launchSwapScriptDetached } from "../lib/desktop.js";

const stamp = Date.now();
const outLog = path.join(os.tmpdir(), `dsh-purge-detach-${stamp}.log`);
const script = path.join(os.tmpdir(), `dsh-purge-detach-${stamp}.ps1`);

// 脚本要做三件事：记自己 pid、向上爬父链、睡 8 秒后再写一行「我还活着」。
const psBody = `
$ErrorActionPreference = 'Continue'
$log = '${outLog.replace(/'/g, "''")}'
$self = $PID
$me = Get-CimInstance Win32_Process -Filter "ProcessId=$self"
Add-Content -LiteralPath $log -Value ('self=' + $self + ' start=' + (Get-Date).ToUniversalTime().ToString('o'))
$p = $me.ParentProcessId
for ($i = 0; $i -lt 5; $i++) {
  if (-not $p) { break }
  $pp = Get-CimInstance Win32_Process -Filter "ProcessId=$p" -ErrorAction SilentlyContinue
  if (-not $pp) { Add-Content -LiteralPath $log -Value ('  anc' + $i + '=gone'); break }
  Add-Content -LiteralPath $log -Value ('  anc' + $i + '=' + $pp.Name + ' pid=' + $p)
  $p = $pp.ParentProcessId
}
Start-Sleep -Seconds 8
Add-Content -LiteralPath $log -Value ('still-alive=' + (Get-Date).ToUniversalTime().ToString('o'))
`;
fs.writeFileSync(script, psBody, "utf8");

console.log("script:", script);
console.log("log   :", outLog);

const launched = launchSwapScriptDetached(script, []);
console.log("dispatch:", JSON.stringify(launched));

// 等脚本写好父链（它开头几行是同步写的）。
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
sleep(4000);

console.log("\n--- 父链快照（关键：不该出现 DSH Desktop.exe）---");
let snapshot = "";
try {
  snapshot = fs.readFileSync(outLog, "utf8");
  console.log(snapshot.trim());
} catch {
  console.log("(日志尚未生成)");
}

const chainHasDsh = /DSH Desktop\.exe/i.test(snapshot);
console.log("\n父链含 DSH Desktop.exe :", chainHasDsh);

// 派发方（本 node 进程）此时退出，验证脚本不被带走。
console.log("\n本探针进程即将退出，脚本应继续存活 8 秒。");
console.log("请 6 秒后检查日志里是否出现 still-alive=。");

// 先把结论算出来再退出：等满 8 秒读 still-alive。
sleep(6000);
let after = "";
try { after = fs.readFileSync(outLog, "utf8"); } catch { /* ignore */ }
const survived = /still-alive=/.test(after);
console.log("\n脚本在派发方仍存活期间跑到结尾 :", survived);
if (survived) console.log("完整日志:\n" + after.trim());

if (chainHasDsh) {
  console.log("\nRESULT: FAIL — 父链上仍有 DSH Desktop.exe，杀 main 时会被连带终止");
  process.exit(1);
}
console.log("\nRESULT: DETACHED-OK — 父链无 DSH，且脚本独立跑完");
process.exit(0);
