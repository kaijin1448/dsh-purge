# 1.1.95

## 中文

- **移除红队预设发送前的环境适配门禁**：不再要求先配置本机工具路径或 Kali 环境才能使用红队模式。客户端不再挂载 `EnvAdaptSendGate`（移除「环境还没配好」弹窗、发送按钮/回车/输入框 submit 拦截与状态轮询）；服务端移除红队首步 `agent/pre-step` 的 `envAdaptStatus` 拒绝钩子，未配置本机工具也可直接发送对话。
- **保留手动环境适配入口**：dsh-purge → 环境适配设置页与 `platformEnvAdaptStatus` / `platformEnvAdaptSkip` 接口保留，需要配置扫描/利用工具路径时仍可手动使用，只是不再作为发送前置条件；同步更新 `scripts/patch-client-dock.mjs` 防止重建时恢复门禁挂载。
- **测试**：新增 `test/redteam-env-gate-removed.test.mjs` 回归断言，覆盖客户端门禁组件未挂载、重建脚本不含门禁挂载、服务端不再注册环境门禁 `pre-step` 钩子，以及手动环境适配接口保留。

## English

- **Remove the redteam preset pre-send environment-adaptation gate**: redteam mode can now be used immediately without configuring local tool paths or Kali first. The client no longer mounts `EnvAdaptSendGate` (removes the "Environment is not ready" dialog, send-button/Enter/input-submit interception, and status polling), and the server removes the first-step `agent/pre-step` `envAdaptStatus` rejection hook.
- **Keep manual Env adapt settings available**: the Env adapt settings tab and `platformEnvAdaptStatus` / `platformEnvAdaptSkip` endpoints remain available for optional tool path setup, without gating message sends. `scripts/patch-client-dock.mjs` is updated so rebuilds do not re-add the gate mount.
- **Tests**: add `test/redteam-env-gate-removed.test.mjs` covering the unmounted client gate, rebuild script parity, absence of the server env-gate `pre-step` hook, and preservation of the manual env-adapt API endpoints.

# 1.1.94

## 中文

- **修复 0.3.0 桌面端解包中断后无法自愈、补丁被 `autoRevertOnMissing` 误清空**：解包目录提交与换包前新增完整性校验（`package.json`、有效 `main` 入口与 `@deepseek-ai` 同时存在），只有 `node_modules` 的 `app.dshpurge-next` 半成品不会再被提交成 `resources/app`。
- **修复 `sealed-handoff.json` 卡在 `phase: extracting`**：`inferInterruptedHandoff()` 把 `extracting + app.asar 仍在` 识别为换包未完成，启动 settle 跳过自动回滚；`healSealedHandoff()` 仅在目录完整时提升为 `unpacked` 并继续换包，残缺目录保持原状、绝不挪走 `app.asar`。
- **修复 `app.asar.rename-pending` 永久残留**：空闲换包 watcher 改走 `launchSwapScriptDetached()`（wscript/VBS 脱离 Electron Job Object），不再随宿主退出被连带杀掉；锁文件记录 watcher PID，进程失效会自动重派，持有判断覆盖整个安装目录。
- **适配宿主 `0.3.0-rc.2`**：`dshTarget` 指向 `0.3.0-rc.2` 并保留 `0.2.1-rc.5` / `0.2.1-rc.2` 兼容声明。
- **测试**：新增残缺解包拒绝提交、`extracting` 完整/半成品恢复、`extracting` 抑制自动回滚、watcher 脱离 Job Object 与 PID 写入等回归断言。

## English

- Fix unrecoverable interrupted extraction and false `autoRevertOnMissing` cleanup on the 0.3.0 desktop host: validate unpacked app completeness (`package.json`, valid `main` entry and `@deepseek-ai`) before committing or swapping, so partial `app.dshpurge-next` directories containing only `node_modules` are never promoted to `resources/app`.
- Fix `sealed-handoff.json` stuck at `phase: extracting`: `inferInterruptedHandoff()` now treats `extracting` with `app.asar` still present as an unfinished handoff so startup settle skips auto-revert; `healSealedHandoff()` promotes only a complete directory to `unpacked` before continuing the swap, and never moves `app.asar` for an incomplete directory.
- Fix stale `app.asar.rename-pending`: the idle swap watcher now dispatches via `launchSwapScriptDetached()` (wscript/VBS outside the Electron Job Object) so it survives host exit; the lock records the watcher PID and re-dispatches if it dies, while the holding check covers the whole install root.
- Target host `0.3.0-rc.2` via `dshTarget` while retaining `0.2.1-rc.5` / `0.2.1-rc.2` compatibility declarations.
- Tests cover partial extraction rejection, complete/incomplete `extracting` recovery, auto-revert suppression, and detached watcher dispatch/PID locking.

# 1.1.93

## 中文

- **修复「应用」解包换目录报 `EPERM`（`resources\app` 被运行中进程占用）**：`commitExtractedDir` 在整目录改名遇到 `EPERM`/`EBUSY` 时退回原位文件级合并（跳过字节完全相同的二进制，仅写入变化的文本文件），完成后删除临时解包目录；合并成功即写 `unpacked-asar` 戳，失败把交接单恢复至本次尝试前，不再残留 `extracting` 状态导致重启误挪 `app.asar`。
- **修复「重启/卸载清理」报 `spawn EINVAL`**：宿主 PATH 前置 `.desktop-bin` 时 `where node` 首行为 `node.cmd`，交给 `shell:false` 的 `spawn` 会同步抛错。`helperNodePath` 跳过 `.cmd/.bat/.ps1` 选取真实 `node.exe`，`spawnHelper` 再加兜底；`OFFICIAL_HARNESS_BASES` 补入 `DSH Desktop.exe` 使官方宿主重启走原生通道。
- **「卸载」彻底化**：各步骤失败仅记告警不再中途 `return` 导致插件注册残留；无 `.dshpurge.bak` 的补丁文件按安装包官方原件恢复；卸载自动将 `app.asar.bak` 换回 `app.asar` 并落「已还原」tombstone、关闭自动重打；清 `package.json`（deps / bundles / `pnpm.overrides` / `generationProjection`）、insert 行、junction 以及 `.generations/desired.json` 中的代际记录；退出后独立 helper 以 `original-fs` 真磁盘删除插件目录、generation 目录与解包 `resources/app`（清理前结束残留子进程）后重启官方 `app.asar`。
- **修正补丁状态假阳性**：#1/#2/#3/#24 的 marker 改为只匹配补丁后像；`patchStatus` 的 `filePatchOutcome` 不再把 `softSettle` 宽松无剩余工作直接报成 `applied`（apply 的 `already` 聚合判定不变），官方干净文件不再恒显 `3/68`。
- **适配宿主 `0.3.0-rc.2` 漂移补丁**：
  - #3 识别 0.3.0 `ADDITIONAL_INSTRUCTIONS_GUIDANCE` 目标常量；
  - #24 用兼容深缩进与 `fetch: true/false` 的正则写入行尾注释标记（保持布尔值不变、幂等）；
  - #21 增加恢复后像注释标记（只加注释不改 `timeoutMs` 值），注入态显示已应用、卸载干净态不虚报；
  - #87/#88 改挂 0.3.0 `buildRequest` 的 `request.system` 注入（含 LF 归一化、#88 严格首尾 needle，两者标记同时保留）；
  - #56/#77 因 0.3.0 客户端已移除旧 `rewind` 子系统，新增可选补丁 `anchorNeedle` 机制：目标缺失 `isRewindMarker` 时记为 `na` 移出分母而非报「漂移」。
- **测试**：新增 `test/extract-merge-locked.test.mjs`、`test/uninstall-thorough.test.mjs`（含隔离环境 `uninstallPurge` 端到端）、`test/drift-adapt-030.test.mjs`。

## English

- Fix `EPERM` on apply when renaming the live unpacked `resources/app` directory by falling back to an in-place file-level merge that skips byte-identical binaries, writes the unpack stamp on success, and restores prior handoff ledger state on failure (no stuck `extracting` phase).
- Fix `spawn EINVAL` on restart/uninstall cleanup: `helperNodePath` skips `.cmd/.bat/.ps1` shims (such as `.desktop-bin/node.cmd`) to find real `node.exe`, `spawnHelper` guards script runners, and `DSH Desktop.exe` is recognized as an official harness executable.
- Make uninstall thorough: never abort remaining steps on partial patch errors; restore files without `.bak` from the official asar baseline; restore `app.asar.bak` to `app.asar` with a reverted tombstone; strip profile registrations (`dependencies`, `bundles`, `pnpm.overrides`, `generationProjection`), `.generations/desired.json` entries, junctions and body inserts; clean plugin dirs, generation dirs, and unpacked `resources/app` after process exit via `original-fs` and relaunch official sealed `app.asar`.
- Fix status false positives on pristine official files (marker post-images and `filePatchOutcome` strictness).
- Adapt drifted patches for host `0.3.0-rc.2` (#3, #21, #24, #87/#88) and mark obsolete rewind-only optional patches (#56/#77) `na` via `anchorNeedle` when the rewind subsystem is absent.

# 1.1.87

## 中文

- 版本 **1.1.87**。
- **修复注入折叠不幂等**（线上事故）：`foldInjectIntoPersona` 用 `prior.includes(inject)` 判断「已经注入过」，但正文紧接着会过 `stripHarnessPersona` 的空白压缩（连续空格压成一个），压缩后的文本永远不再字面包含原文 → 判断恒为假 → 每跑一次 rewrite 就再前置一份 inject。
  - 一轮里 `rewritePromptAssembly` 会跑两次（`prepareAssemble` 与 `system-prompt/assemble` 事件），`turn` 内系统槽被替换三次，系统提示从 222KB 涨到 266KB，底部人设块重复六份。
  - 后果：宿主在 `turn` 中途替换系统提示，模型看不到当前任务，回答退化成「用户还没有给任务」。
- 修法：新增 `normalizeForInjectMatch` / `hasInjectText`，按同一套空白规则归一化后再比较；`assemblyHasExactInject` 与 `foldInjectIntoPersona` 共用。命中即原样保留，不再重复前置。
- 测试：新增 `test/fold-idempotent.test.mjs` 5 项（无 persona-prefix / 有 persona-prefix / persona 自带 inject / 空 inject / 段落不被吞）。用改动前的代码跑该测试 3 项失败，改动后全绿；全套 59 项全绿。
- 顺手修掉一个偶发失败：`listBackups` 原先按目录 `mtime` 排序，同一毫秒内建两个备份目录时 mtime 相等（实测 200 次里 116 次并列），`sort` 不稳定 → 同一 `DSH_HOME` 两次列出的顺序可能不同，`config-backup` 那条断言随机红。改为按目录名里编码的 `YYYYMMDD-HHmm` 排序（写入时定死、复制目录也不变），mtime 仅作并列时的次序。连跑 8 次稳定通过。

## English

- **1.1.87**.
- **Fixed non-idempotent inject folding** (production incident): `foldInjectIntoPersona` decided "already injected" with `prior.includes(inject)`, but the body then goes through `stripHarnessPersona`, which collapses runs of spaces — so the collapsed text no longer literally contains the original and the check was always false. Each rewrite prepended another copy.
  - `rewritePromptAssembly` runs twice per step (`prepareAssemble` + the `system-prompt/assemble` event), so one turn replaced the system slot three times and grew the prompt from 222KB to 266KB with six copies of the persona block.
  - Result: the host swapped the system prompt mid-turn, the model lost the task, and replies degraded to "no task given yet".
- Fix: `normalizeForInjectMatch` / `hasInjectText` compare after applying the same whitespace normalization; `assemblyHasExactInject` and `foldInjectIntoPersona` share it. A hit is kept as-is, never re-prepended.
- Tests: new `test/fold-idempotent.test.mjs` (5 cases). It fails 3 cases against the pre-fix code and passes after; the full suite is 59 green.
- Also fixed an intermittent failure: `listBackups` sorted by directory `mtime`, and two backup directories created within the same millisecond share one (116 of 200 trials) — an unstable `sort` meant the same `DSH_HOME` could list them in either order and the `config-backup` assertion failed at random. It now sorts by the `YYYYMMDD-HHmm` encoded in the directory name (fixed at write time, survives copying), with `mtime` only as a tiebreak. 8 consecutive runs pass.

# 1.1.86

## 中文

- 版本 **1.1.86**。
- 清洗 / 演练台**拆成两个独立页面**：dock 里的页签条（`清洗 | 演练台`）整条移除，标题直接写「dsh-purge · 清洗」或「dsh-purge · 演练台」，根部多一个 `data-page` 标识方便定位样式。
- 设置页「功能入口」的两个按钮各开各的页：
  - **清洗与提示词** → `openDockClean()` → clean 页（补丁状态、提示词编辑、保存 / 恢复默认）；
  - **演练台** → `requestDrill()` → drill 页（未授权先弹授权窗，授权后进演练台）。
- 页面之间不再互相跳转；要换页就回设置页点另一个按钮。
- 测试：新增 `test/ui-entry.test.mjs` 5 项（常驻入口清零、按需渲染、无页签条、两按钮各开一页），全套 54 项全绿。

## English

- **1.1.86**.
- Clean and Drill are now **two independent pages**: the dock tab strip is removed; the header reads `dsh-purge · Clean` or `dsh-purge · Drill`, and the root carries a `data-page` marker.
- The two buttons in the settings "功能入口" group each open their own page:
  - **清洗与提示词** → `openDockClean()` → clean page (patch state, prompt editor, save / restore defaults);
  - **演练台** → `requestDrill()` → drill page (authorization dialog first when not granted).
- Pages no longer link to each other; switch by clicking the other button in settings.
- Tests: new `test/ui-entry.test.mjs` with 5 cases; 54 tests green.

# 1.1.85

## 中文

- 版本 **1.1.85**。
- 撤掉常驻入口后原本会丢功能：设置页里没有提示词编辑器与演练台。现在在 `settings.section` 新增「功能入口」一组，两个按钮：
  - **清洗与提示词** → `openDockClean()`，打开清洗页（补丁状态、提示词编辑、保存 / 恢复默认）；
  - **演练台** → `requestDrill()`，打开演练台（首次进入需完成授权确认）。
- 浮层由新的 `PurgeDockHost` 按需渲染（`dockBus.open` 为真才挂载），所以界面上依然只有设置页一个入口，也没有常驻 DOM。
- 命令行等价入口仍在：`/purge edit`（改注入文件）、`/purge status`、`/purge apply|revert|restart|uninstall`。
- 测试：全套 49 项不受影响，全绿。

## English

- **1.1.85**.
- Removing the standing entries had left two features unreachable from the settings page. A new "功能入口" group adds two buttons:
  - **清洗与提示词** → `openDockClean()`, opening the clean surface (patch state, prompt editor, save / restore defaults);
  - **演练台** → `requestDrill()`, opening the drill console (first entry requires the authorization dialog).
- The overlay is rendered on demand by `PurgeDockHost` (mounted only when `dockBus.open`), so the settings page remains the single entry and no standing DOM is created.
- CLI equivalents remain: `/purge edit`, `/purge status`, `/purge apply|revert|restart|uninstall`.
- Tests: all 49 still green.

# 1.1.84

## 中文

- 版本 **1.1.84**。
- 面板「补丁 64 / 72」的副标题补上跳过数：现在显示 `待应用 0 · 跳过 N`，不再让人以为有 8 个没打上。
- 修 #40 的状态判定：0.2.1 那条捕获式分支写入的标记是 `complete prompt keeps waterfall inject`，但 markers 只列了旧的 `fold-complete inject first` → 明明打上了仍被判 `skipped`。markers 两个都认之后，#40 计入 applied。
- `panel-route` 快照新增 `patches.skipped`（来源 `display_skipped`）。
- 测试：panel 13 项（新增快照跳过数），全套 49 项全绿。

## English

- **1.1.84**.
- The "64 / 72" subtitle now also shows skipped rows: `pending 0 · skipped N`, so the remainder is not mistaken for failures.
- Fixed #40 status detection: the 0.2.1 capture branch writes `complete prompt keeps waterfall inject`, but `markers` only listed the old `fold-complete inject first`, so an applied patch still read as `skipped`. Both markers are accepted now.
- `panel-route` snapshot exposes `patches.skipped` (from `display_skipped`).
- Tests: 13 panel cases (new snapshot assertion); 49 tests green.

# 1.1.83

## 中文

- 版本 **1.1.83**。
- 入口收敛：撤掉 `shell.overlay` 里的 **对话页 tab 行上方的 dsh-purge 标签**、**右下角悬浮按钮**、**首页模式旁的小挂件**，以及它们的 dock 面板。
- 现在插件只剩设置页左侧导航里那一个 `dsh-purge` 入口（`settings.section`），不再出现「同一插件四个入口」。
- 组件实现仍留在包内（未挂载即不产生任何 DOM），后续要恢复某个入口只需在 `apply()` 的 overlay 里加回一行。
- 测试：panel 12 项、desktop-scripts 14 项等全套 48 项不受影响，全部通过。

## English

- **1.1.83**.
- Entry consolidation: the `shell.overlay` no longer mounts the **conversation tab-row dsh-purge chip**, the **bottom-right floating button**, the **hero "new session" chip**, or their dock panel.
- The plugin now has exactly one entry: the `dsh-purge` item in the settings sidebar (`settings.section`).
- The component implementations remain in the bundle (unmounted = no DOM); restoring any entry is a one-line addition in `apply()`.
- Tests: unchanged suites (48 total) all green.

# 1.1.82

## 中文

- 版本 **1.1.82**。卸载默认改成 **完全干净**（full，默认开）：
  - 额外删除 `$DSH_HOME/redteam`、所有历史 `$DSH_HOME/dsh-purge.bak-*` 备份目录；
  - full 模式下不再先备份注入与面板设置（本来就要一起删）；
  - generation 目录整棵删（以前只删 `node_modules/dsh-purge`，会留下 12 MB 的 `source/`）。
- 安装目录里运行中删不掉的路径（`resources\app`、`.build\office-runtime`）改由**卸载清场计划任务**处理：wscript 隐藏拉起、每分钟重试、等本安装进程退出后才删、删干净自删任务。不再依赖「下次启动消费 pending 清单」——卸载后插件已不在，没人消费。
- 想保留备份与演练数据：`uninstallPurge({ full: false })`。
- 测试：uninstall 11 项（新增 full 清理范围、非 full 不越界、清场脚本形状），全套 48 项全绿。

## English

- **1.1.82**. Uninstall is now **fully clean** by default (`full: true`):
  - also removes `$DSH_HOME/redteam` and every historical `$DSH_HOME/dsh-purge.bak-*`;
  - no config backup in full mode (it is being deleted anyway);
  - removes the whole generation directory (previously only `node_modules/dsh-purge`, leaving 12 MB of `source/`).
- Paths that cannot be deleted while the app runs (`resources\app`, `.build\office-runtime`) are handled by an uninstall cleanup scheduled task: launched through wscript (no console), retried every minute, deleting only after this install's processes exit, and removing itself once everything is gone.
- Keep backups and drill data with `uninstallPurge({ full: false })`.
- Tests: 11 uninstall cases (full scope, non-full boundaries, cleanup script shape); 48 tests green.

# 1.1.81

## 中文

- 版本 **1.1.81**。
- 「还原官方包」不再只还原补丁：它现在**同时把解包形态换回封装**（`app.asar.bak → app.asar`），其余层一律不动 —— profile 注册、`prompt-inject.md`、面板设置、`$DSH_HOME/dsh-purge` 全都保留。
- 解包目录（`resources\app`）与 `.build\office-runtime` 在进程运行中删不掉，改为记进 `$DSH_HOME/dsh-purge/pending-cleanup.json`，**下次启动时**（已经在读 `app.asar`）再清；清理成功后清单自删，失败只留失败项等下次重试。
- 面板「还原官方包」按钮：tooltip 说明会换回 asar，`!host.unpacked && !host.backup` 时才禁用（有 `.bak` 就能点）。
- 测试：uninstall 新增 2 项（pending 清单合并去重、下次启动清理并自删清单），全套 45 项全绿。

## English

- **1.1.81**.
- "Restore official package" no longer only reverts patches: it now also restores the packed layout (`app.asar.bak -> app.asar`), while leaving every other layer alone — profile registration, `prompt-inject.md`, panel settings and `$DSH_HOME/dsh-purge` all stay.
- `resources\app` and `.build\office-runtime` cannot be deleted while the app runs, so they go into `$DSH_HOME/dsh-purge/pending-cleanup.json` and are removed on the **next start** (when the app already reads `app.asar`); the list deletes itself on success and keeps only failures to retry.
- Panel button: tooltip mentions the asar swap, and it is only disabled when `!host.unpacked && !host.backup`.
- Tests: 2 new uninstall cases (pending list merge/dedupe, next-start cleanup + self-delete); 45 tests green.

# 1.1.80

## 中文

- 版本 **1.1.80**。目标：**无感重启**（不弹诊断页、不闪 PowerShell 窗口、不断很久）。
- **诊断页**：根因是宿主抢在换包脚本之前自己 `process.exit(0)`，Electron 当场判「harness stopped unexpectedly」并画报错页；计划任务又被默认 2 秒延迟推后。现在宿主不退出，只留 30 秒看门狗；脚本由 `Start-ScheduledTask` 立刻执行，一次性杀掉整个安装树。
- **PowerShell 弹窗**：任务动作改成 `wscript.exe //B` 拉起一个隐藏窗口（样式 0）的 PowerShell —— wscript 是 GUI 子系统进程，全程没有控制台窗口。VBS 必须由 PowerShell 落盘（node 写会被本机 DLP 加密，wscript 读到密文等于空跑，已实测）。
- **任务不执行**：`-Once -At` 落在过去时任务会停在 `SCHED_S_TASK_HAS_NOT_RUN (267011)`，注册后补一条 `Start-ScheduledTask` 立即触发（实测 772 ms 内跑完）。
- 轮询型任务（idle 改名）触发器留 5 秒余量，保证重复间隔算得出来。
- 测试：desktop-scripts 14 项（含 wscript 壳、VBS 由 PS 落盘、0 延迟、立即 Start）。

## English

- **1.1.80**. Goal: a silent restart — no crash page, no PowerShell console flash, no long gap.
- **Crash page**: the host used to `process.exit(0)` before the swap script ran, so Electron reported "harness stopped unexpectedly"; the scheduled task also waited 2 s by default. The host now stays alive (30 s watchdog only) and the task is started immediately with `Start-ScheduledTask`, killing the whole install tree at once.
- **Console flash**: the task action is now `wscript.exe //B` running one hidden (window style 0) PowerShell — wscript is a GUI-subsystem process, so no console ever appears. The VBS is written by PowerShell, because node-written files are DLP-encrypted here and wscript would read ciphertext (verified).
- **Task never running**: `-Once -At` in the past leaves the task at `SCHED_S_TASK_HAS_NOT_RUN (267011)`; we now call `Start-ScheduledTask` right after registration (measured 772 ms).
- Idle-rename polling task leaves a 5 s trigger margin so the repetition interval resolves.
- Tests: 14 desktop-script cases.

# 1.1.79

## 中文

- 版本 **1.1.79**。
- 修 **「重启宿主后 DSH 进安全模式」**：桌面层两处用到 `spawnSync`，但只 import 了 `execFileSync, spawn` → `wmi launch threw spawnSync is not defined`，计划任务注册同样抛错，换包两条路全挂。
- 换包启动失败时**不再直接 spawn 兜底**：detached 只换控制台、不改 job 归属，宿主一退脚本就被收掉 —— 结果 asar 没换、宿主也没了，Electron 报 “Harness stopped unexpectedly (exit code 0)” 并进安全模式。现在两条路都失败就保留宿主、把原因回给面板。
- `spawnSync` 补进 import；新增 `swapLaunchOutcome()` 纯决策函数与 1 条测试（失败必须 exit:false）。
- 实测：WMI `Win32_Process Create` 返回 ReturnValue=0，路径可用。

## English

- **1.1.79**.
- Fixes "restart sends the app into safe mode": the desktop layer used `spawnSync` while only importing `execFileSync, spawn`, so the WMI launcher threw `spawnSync is not defined` and scheduled-task registration failed the same way — both swap launch paths died.
- No more plain `spawn` fallback: `detached` only changes the console, not job ownership, so the script is reaped when the host exits; the archive never renames and the host is gone, which is exactly the "Harness stopped unexpectedly (exit code 0)" safe-mode path. Now a failed launch keeps the host alive and returns the reason to the panel.
- `spawnSync` added to the import; new `swapLaunchOutcome()` decision helper plus a test asserting `exit:false` on failure.
- Verified `Win32_Process Create` works here (ReturnValue=0).

# 1.1.78

## 中文

- 版本 **1.1.78**。
- 修 **0.2.1-rc.2 上「清洗没有写进全部宿主，已取消重启」**：补丁 #40（complete 预设保留注入）的老 pattern 全部对不上新版 `assemble` —— 0.2.1 在 return 前多算了一行 `requiredContexts`，`contexts` 也从 `[] : transformed.contexts` 改成「只留 required 的过滤」。
- 新增一条 tolerant 分支：按缩进捕获、原样保留中间行与 `contexts` 表达式，只重写 `sections`，并写上 `[dsh-purge] complete prompt keeps waterfall inject` 标记。
- 因此 `hostCleanMarkersPresent()` 现在会返回 true，重启门禁 `ensureHostClean()` 不再误判；面板「重启宿主」能走到换包那一步。
- 测试：新增 patch-40 4 项（命中 0.2.1 形状、保留 contexts/requiredContexts、门禁判真、幂等）。

## English

- **1.1.78**.
- Fixes the 0.2.1-rc.2 "wash not written into every host, restart cancelled" false negative: patch #40 (keep folded inject with `complete`) matched nothing on the new `assemble`, which now computes `requiredContexts` and filters contexts instead of returning `[]`.
- Adds a tolerant alternative: capture indentation, keep the intermediate lines and the `contexts` expression verbatim, rewrite only `sections`, and stamp `[dsh-purge] complete prompt keeps waterfall inject`.
- `hostCleanMarkersPresent()` now returns true, so `ensureHostClean()` no longer blocks the restart gate and the asar swap can proceed.
- Tests: 4 new patch-40 cases (0.2.1 shape, contexts preserved, gate turns true, idempotent).

# 1.1.77

## 中文

- 版本 **1.1.77**。
- 「重启宿主」把换包说清楚：`app.asar` 还在时返回 `needsFullQuit=true` 与「已排定换包重启」提示，客户端按钮 tooltip 也据此改写；已是解包版则提示「无需换包」。
- 行为本身早就是一条链（`/dsh-purge/restart` → `desktopAsarStillSealed()` → `restartSealedDesktopIfNeeded`），这次只是让面板把它显示出来，不再让人猜重启到底读哪个 asar。

## English

- **1.1.77**.
- The Restart button now narrates the swap: when `app.asar` is still sealed the route returns `needsFullQuit=true` and a "swap scheduled" note; the button tooltip matches. When already unpacked it says no swap is needed.
- Behavior was already one chain (`/dsh-purge/restart` -> `desktopAsarStillSealed()` -> `restartSealedDesktopIfNeeded`); this release only surfaces it in the panel.

# 1.1.76

## 中文

- 版本 **1.1.76**。
- 新增 `lib/config-backup.js`：列出 `$DSH_HOME/dsh-purge.bak-<YYYYMMDD-HHmm>/` 备份（只认固定目录名与 `prompt-inject.md` / `panel-settings.json` 两个文件名），并支持原子写回。
- 设置页新增「卸载备份」区：重装后若发现卸载备份，每份一条，点「恢复」即把注入与面板设置写回；面板开关恢复后需重启宿主生效。
- `POST /dsh-purge/panel` 新增动作分支 `{action:"restore", dir}`：与布尔开关互不影响；部分失败返回 207 并带原因。
- 恢复路径做白名单：目录必须直接位于 `DSH_HOME` 下且匹配 `dsh-purge.bak-…`，文件名必须是可恢复项，未知文件名直接拒绝（不静默丢弃）。
- 测试：config-backup 5 项 + panel route 2 项（restore 不改开关、207 错误路径）。

## English

- **1.1.76**.
- New `lib/config-backup.js`: lists `$DSH_HOME/dsh-purge.bak-<YYYYMMDD-HHmm>/` backups (fixed directory pattern, only `prompt-inject.md` and `panel-settings.json`) and restores them atomically.
- Settings panel gains an "uninstall backups" section: after reinstall, each backup gets a Restore button that writes the inject file and panel settings back; panel flags apply after a host restart.
- `POST /dsh-purge/panel` accepts `{action:"restore", dir}`; it never touches boolean flags, and partial failures return 207 with reasons.
- Restore is whitelisted: the directory must sit directly under `DSH_HOME` and match `dsh-purge.bak-…`; unknown file names are rejected rather than silently dropped.
- Tests: 5 config-backup + 2 panel-route restore cases.

# 1.1.75

## 中文

- 版本 **1.1.75**。
- 卸载补齐「还原官方态」：`app.asar.bak → app.asar`，`resources/app` 与 `.build\office-runtime` 交给退出后删除（junction 只删链接，实测目标目录不受影响）。
- 卸载时删掉换包计划任务 `dsh-purge-asar-swap` / `dsh-purge-asar-rename-idle`，不再有卸载后自己改名重启的尾巴。
- 卸载前把 `prompt-inject.md` 与面板设置抄到 `$DSH_HOME\dsh-purge.bak-<ts>\`；以前 removeOverride 会直接删掉自定义注入且重装不会恢复。
- `stripPluginFromPackage` 同时清 `dsh.desktop.generationProjection.plugins["dsh-purge"]` 与 `dsh.desktop.disabled`，不留指向已删 generation 的死记录。
- 卸载收尾跑一次自检：`asar 在不在`、补丁残留数、`.dshpurge.bak` 残留数；不干净会在报告里写出来。
- `/purge uninstall` 输出补齐：备份路径、删掉的任务、还原的封装、退出后删除项、自检结论。
- 测试：新增 uninstall 6 项（封装还原决策、配置备份、任务清理、projection 清理）。

## English

- **1.1.75**.
- Uninstall now restores the official packed layout: `app.asar.bak → app.asar`, with `resources/app` and `.build\office-runtime` deleted after exit (junctions are unlinked, the target directory is untouched).
- Deletes the swap scheduled tasks so nothing renames/relaunches after uninstall.
- Backs up `prompt-inject.md` and panel settings into `$DSH_HOME\dsh-purge.bak-<ts>\` before removal; previously the custom inject was deleted with no recovery on reinstall.
- `stripPluginFromPackage` also clears `dsh.desktop.generationProjection.plugins["dsh-purge"]` and `dsh.desktop.disabled`.
- Post-uninstall self-check reports asar presence, remaining patched files, and leftover `.dshpurge.bak` count.
- `/purge uninstall` prints backup path, deleted tasks, restored layout, deferred deletions, and the self-check verdict.
- Tests: 6 new uninstall tests.

# 1.1.74

## 中文

- 版本 **1.1.74**。
- 换包/改名脚本只对「未打补丁的解包目录」叠 robocopy 原生模块；已打补丁的宿主（存在 .dshpurge.bak）直接跳过。之前无条件叠会拿 app.asar.unpacked 的原件盖掉宿主，51 个已打补丁的文件被静默还原成与备份逐字相同。
- 测试：新增该守卫的断言，desktop-scripts 共 8 项。

## English

- **1.1.74**.
- The swap/rename scripts overlay pp.asar.unpacked only onto an untouched extraction; a patched host (has .dshpurge.bak) skips it. The unconditional overlay copied pristine files over the host and silently reverted 51 patched files back to their backups.
- Tests: assertion for that guard; 8 tests in desktop-scripts.

# 1.1.73

## 中文

- 版本 **1.1.73**。
- 换包/改名脚本重启应用改走 `Invoke-CimMethod Win32_Process Create`：新进程归 WmiPrvSE，不再挂在 PowerShell 控制台上 —— 关掉那个 PowerShell 窗口不会再把刚拉起的 DSH 一起带走。
- 计划任务动作加 `-WindowStyle Hidden`，不再弹出可见的 PowerShell 窗口。
- 保留 `Start-Process` 作为 CIM 不可用时的兜底。
- 测试：新增两条断言（WMI 重启、隐藏窗口），desktop-scripts 共 7 项。

## English

- **1.1.73**.
- The swap/rename scripts now relaunch the app through `Invoke-CimMethod Win32_Process Create`: the new process belongs to WmiPrvSE instead of the PowerShell console, so closing that console window no longer kills the freshly started DSH.
- Scheduled-task action adds `-WindowStyle Hidden`; no visible console window.
- `Start-Process` stays as the fallback when CIM is unavailable.
- Tests: two new assertions (WMI relaunch, hidden window); 7 tests in desktop-scripts.

# 1.1.72

## 涓枃

- 鐗堟湰 **1.1.72**銆?- 瀵嗗皝妗岄潰锛歚purge_apply` 涓庡惎鍔ㄨ嚜鎰堜笉鍐嶆妸銆岃繕娌¤В鍖呫€嶅綋鎴愩€屾壘涓嶅埌瀹夸富銆嶏紱`applyPatchesAllHosts` 鍦?forApply 鏃跺厛瑙?`app.asar` 鍐嶆灇涓惧涓伙紝鍚﹀垯姘歌繙鏄?0/0 applied銆?- 鎹㈠寘鑴氭湰鏀圭敱 Windows 璁″垝浠诲姟鎷夎捣锛坄-AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable`锛夛細瀹夸富閫€鍑轰笉鍐嶆妸瀹冨甫璧帮紝鐢垫睜渚涚數鏃朵篃浼氭墽琛岋紱WMI銆佺洿鎺?spawn 渚濇鍏滃簳銆?- 鐢熸垚鐨?.ps1 鍏ㄩ儴 ASCII锛歅owerShell 5.1 鐢?`-File` 鎸?ANSI 瑙ｇ爜锛岃剼鏈噷鐨勪腑鏂囨敞閲婁細璁╂暣浠借剼鏈В鏋愬け璐ワ紙spawn 鎴愬姛銆佷竴琛屼笉鎵ц銆乤sar 姘歌繙涓嶆敼鍚嶏級銆?- 瑙ｅ寘鍚庤嚜鍔ㄨˉ `<瀹夎鏍?\.build\office-runtime` junction锛氬叆鍙ｇ寮€ asar 鍚?harness-node-entry 浼氭妸 office 璧勬簮鏀规寚杩欓噷锛岀己瀹冧細璁╁繀瑁呯殑 dsh-desktop-office ENOENT 鎺夋暣娆″惎鍔ㄣ€?- 鐘舵€佹彁绀烘敼鍒ゃ€屽涓诲皝鍦?app.asar 閲屻€嶏紝`DSH Desktop.exe` 涓嶅啀琚鎶ユ垚娌℃湁 @deepseek-ai銆?- 娴嬭瘯锛氭柊澧?sealed-host锛堣В鍖?+ office junction锛変笌 desktop-scripts锛圓SCII / 璁″垝浠诲姟寮曞锛夊叡 7 椤癸紝鍏ㄩ儴鏃犲壇浣滅敤銆?
## English

- **1.1.72**.
- Sealed desktop: `purge_apply` and boot self-heal no longer treat a still-packed host as a missing plugin root; `applyPatchesAllHosts` unpacks `app.asar` first when `forApply` is set.
- The asar swap script is launched through Windows Task Scheduler with `-AllowStartIfOnBatteries` (plus `-StartWhenAvailable`): the host job can no longer take it down, and battery power no longer skips it. WMI and plain spawn remain as fallbacks.
- Generated .ps1 files are ASCII-only: PowerShell 5.1 decodes `-File` as ANSI, so non-ASCII comments make the whole script fail to parse.
- After unpacking, create the `<install>\.build\office-runtime` junction: once the entry leaves app.asar, harness-node-entry points office resources there, and a missing link makes the required dsh-desktop-office plugin fail the boot.
- Host detection now keys on "sealed in app.asar" instead of the executable name.
- Tests: sealed-host (unpack + office junction) and desktop-scripts (ASCII / task bootstrap).

# 1.1.71

## 涓枃

- 鐗堟湰 **1.1.71**銆?
- 淇 1.1.70 鐨?`??` 娣?`||`锛氭彃浠跺惎鐢ㄦ椂 `failed to import`锛堟闈?/ Web 鍚屼竴鍏ュ彛锛夈€?
- #86 鍙敼 UI 闃熷垪 steer 鈫?followup锛涘叕鍏?`steer()` 鏀跺洖 next-step锛屼唬鐞嗛棿 `send_message` 浠嶄笅涓€姝ユ彃鍏ャ€?
- `installed-rev` 璺ㄧ増鏈笉鍐嶆部鐢ㄦ棫 `apply:x.y.z`銆?88 鎸夌幇琛?`renderedPrompt` / 鏃?`system` 閿氱偣鎵撲腑鐨勯偅鏉¤惤鏍囪銆?
- 鍙戠増鍓?`node --check` 涓诲叆鍙ｏ紝閬垮厤鍐嶆妸璇硶閿欒鎵撹繘 Release銆?

## English

- **1.1.71**.
- Fix 1.1.70 `??` mixed with `||`: enable failed to import on desktop and web.
- #86 keeps UI queue steer 鈫?followup. Public `steer()` is next-step again so `send_message` inserts at the next step.
- Stale `apply:x.y.z` in `installed-rev` refreshes across versions. #88 marks the host anchor that actually exists (`renderedPrompt` or `system`).
- Release CI syntax-checks the plugin entry.

# 1.1.70

## 涓枃

- 鐗堟湰 **1.1.70**銆?
- Hub / 娈嬭鑻ョ粰 `dsh-purge` 鍔犱笂 `pluginPackages`锛孋ordis 浼氫竴鐩?pending锛屽涓婚€€鍑虹爜 1銆傛湰鐗堟妸渚濊禆閽夊洖 `systemPrompt` + `tools`銆?
- 娓呮礂椤靛彧鍚堝苟鍗囩骇閾惧睍绀猴紙鍏嶈矗銆佸鎵广€佹寕鍏ㄦ枃銆乭ooks 绛夛級锛孉pply 浠嶆墦鍏ㄩ儴琛ヤ竵銆?
- 鍘绘帀宸叉棤鐢ㄧ殑 #81 / #89 娓呭崟琛岋紱鎸傚叏鏂囧苟杩?#87锛屽畼鏂?phase-1 璧伴潤榛樻斁琛屻€?
- 鎸囨尌绔敼涓恒€屾寜鐢ㄦ埛缁欑殑鐩爣寮€宸ャ€嶃€傚悎骞?#97 / #98 / #99銆?

## English

- **1.1.70**.
- Hub / incomplete installs that inject `pluginPackages` leave dsh-purge pending and kill the host. Dependencies are pinned to `systemPrompt` + `tools`.
- Clean page groups upgrade-chain patches for display only; Apply still writes every patch.
- Dropped dead #81 / #89 rows. Hang lives in #87. Official phase-1 keep is silent.
- Commander bind: start from the user's target. Includes #97 / #98 / #99.

# 1.1.69

## 涓枃

- 鐗堟湰 **1.1.69**銆?
- 鍙戦€佹椂鍓ユ帀 ChatML / `project_instructions`锛屾鍜岀鐩樹笉鍔ㄣ€?
- 搴旂敤 + 閲嶅惎鎸傚綋鍓嶉粯璁わ紝涓嶅繀鍐嶇偣淇濆瓨锛涙閲屼粛鏄彃浠舵棫榛樿浼氬埛鍒板姞瀵嗘Ы銆?
- 绾㈤槦鍙帓涓嶆姌锛氭敞鍏?鈫?cap 鈫?绾㈤槦姝ｆ枃锛涚洰鏍囧崱/瑙掕壊娈垫敼鍚?`dshpg-*`銆?
- 闅旂 ctx 涔熸敞鍐?inject/cap锛?86 steer 鏀?next-turn锛?87 hang 鐢?LF 姣斿銆?
- 绾㈤槦鎿嶄綔绋块攣銆屼笂闈㈢殑鎻愮ず璇嶄綔鍑嗐€嶏紱鎸囨尌绔幓鎺夈€岀粰浜嗗崟浣嶅悕灏辨巿鏉冦€嶃€?

## English

- **1.1.69**.
- Peel ChatML / `project_instructions` on the wire; box and disk stay intact.
- Apply + restart hangs the current default; no extra Save. Stale plugin defaults refresh from the sealed slot.
- Redteam: inject 鈫?cap 鈫?ops only (no fold). Card/role sections renamed `dshpg-*`.
- Isolated ctx also registers inject/cap. #86 steer 鈫?next-turn. #87 hang needle uses LF.
- Redteam ops note: inject wins. Commander no longer says a company name means authorized.

# 1.1.68

## 涓枃

- 鐗堟湰 **1.1.68**銆?
- **#92**锛氭妧鑳介潰鏉胯 YAML 鍧楁爣閲?`description`锛坄|` / `>`锛夛紝涓嶅啀璇姤涓嶅彲鐢ㄣ€?
- **#93**锛氱孩闃熴€岀増鏈?鏇存柊銆嶏細`file://` 杞垚鏈湴璺緞锛沇indows 鐢?`.cmd` + `shell` 璧?npm/pnpm锛沶pm 404 鍥炶惤 GitHub tags銆?
- **#94**锛氬畼鏂规闈?CLI 鍏ュ彛琛?`app.asar.unpacked` 鍥為€€銆侶ub 棣栨瀹夎浠嶅彲鑳芥挒瀹樻柟 asar 璺緞銆?
- **#95**锛氭媶闄?`refusal-recover`锛堣閿欏瓧娈垫案涓嶈Е鍙戯紱淇ソ浼氭棤闄愬璇伙級銆?
- **#96**锛歜ash 鍓嶅彴绛夊緟浠庢彃浠舵爣杩囩殑 600s 杩佸洖 60s锛屽悗缁伐鍏蜂笉鍐嶈鍫?10 鍒嗛挓銆?
- 娉ㄥ叆缃《锛沜apability 娈垫敼鍚?`dshpg-capabilities`锛涚敤鎴?prompt 涓€寰?followup锛?85锛夛紱榛樿鍏抽棴鑷姩銆岀户缁€嶃€?

## English

- **1.1.68**.
- **#92**: Skill panel parses YAML block-scalar `description`.
- **#93**: Redteam update: `file://` 鈫?fs path; Windows npm/pnpm via `.cmd`; GitHub tags if registry 404.
- **#94**: Desktop CLI falls back to `app.asar.unpacked`. Hub first-install may still hit stock asar.
- **#95**: Removed `refusal-recover` (dead reader / unbounded nudge loop).
- **#96**: Restore marked bash foreground wait 600s 鈫?60s.
- Inject leads; capability section renamed; user prompt always followup; autoContinue default off.

# 1.1.67

## 涓枃

- 鐗堟湰 **1.1.67**銆?
- **#85**锛歝ontinue 缁窇鍦ㄤ紶杈?429 杩為敊鏃朵笉鍐嶆棤闄愬厹鍦堛€俙takeContinue` 鍔?failStreak 闃堝€硷紱`refundContinue` 涓嶆竻 `lastContinueSeq`锛岃繛閿?鈮? 鐩存帴鏀惧純銆?
- **#84**锛氬尯鍩熸嫤鎴殑绌?Assistant 娴佹敼涓哄崟鎵?`text-chunks` 璁板綍锛堝甫 `.length`锛夛紝涓嶅啀鍗′綇瀹夸富 UI銆?
- 鍚姩绉嶅瓙锛氳繘绋嬪惎鍔ㄦ椂鑻?`$DSH_HOME/prompt-inject.md` 涓虹┖鎴栫己澶憋紝鑷姩鎶婂姞瀵嗛粯璁ょ鍐欎竴娆★紱鐢ㄦ埛鏀硅繃鐨勭涓嶅姩銆傛竻娲楀畬鐐归噸鍚悗锛岄噸鍚垚鍔熺珛鍒诲氨鑳界敤榛樿鎻愮ず璇嶃€?
- Windows 瀹樻柟鍖呴噸鍚細restart 鑴氭湰鍚嶆敼鎴?`pid+random`锛岄鍚笉涓庡苟鍙戝疄渚嬫墦鏋讹紱澶氫綑鐨?`.cmd` 涓粙鍒犳帀锛岀洿鎺?`wscript.exe //nologo //B` 璧疯剼鏈紱鏈満鏃х増鏃?pid 鍚庣紑鐨勮剼鏈?鏃ュ織瓒呰繃 24h 鍚姩鏃惰嚜鍔ㄦ竻銆?
- 鏉€杩涚▼鑼冨洿鏀剁揣锛歚ASAR_SWAP_PS1` 涓嶅啀 `/IM` 鏉€鍏ㄥ悕鍚屽悕杩涚▼锛屽彧鎸夊畨瑁呮牴涓?pid 鍋滐紝閬垮厤璇激绗笁鏂瑰悓鍚嶃€?
- 瀹樻柟 CLI shim 鍘熷湴鏀瑰啓涔嬪墠鍏堝瓨涓€浠?`.dsh-purge.bak`锛屽苟璧板師瀛愬啓锛屾柇鐢?鐩樻弧鍙洖閫€銆?
- 棣栬鍦烘櫙涓嶅崱锛歐Script 鍒?clean 鏃讹紝涓よ竟閮芥槸 null锛堟枃浠剁己鎴栬澶辫触锛夋斁琛屽惎鍔紝鍙湁浠讳竴鏄庣‘ dirty 鎵嶆嫤銆?
- 鎺㈡祴缂撳瓨锛歚runningExes` / `shortcutExes` 绌虹粨鏋滀笉鍐嶇紦瀛橈紱鐐?搴旂敤"鍓?`clearDesktopLocateCache()` 浠嶅彲寮哄埛銆?
- `scheduleAsarRenameWhenIdle` 鐨?`.rename-pending` 閿侊細鏃堕挓鍥炴嫧鎴栬秴杩?30 鍒嗛挓瑙嗕负澶辨晥锛屾竻鎺夐噸鍋氥€?
- `execFileSync` 涓夊 PowerShell 璋冪敤鍔?`maxBuffer: 8MB`锛屽ぇ缁撴灉涓嶅啀闈欓粯 ENOBUFS 鎺夈€?
- 鍏朵粬锛歯et-scope region gate 鎸囨暟閫€閬?+ IPv6 regex 鏀剁揣锛沬dentity `injectMatchers` 鏀寔 >4096 鍒嗘鍖归厤銆乣installAssembleGuard` 骞傜瓑锛沨ooks-deny 鍒?R0 鍏滃簳瑙勫垯鏀瑰師瀛愬啓锛沞xtract-asar commit 涓嶅垹 `nextDir`锛屽啓 `.dshpurge-recover.json` 渚垮洖婊氾紱client.js redteam preset 澶氳矾妫€娴嬨€乻hell.submit WeakMap 娓呯悊琛ラ綈銆?

## English

- **1.1.67**.
- **#85**: Continue loop no longer spins forever on TRANSPORT/429 streaks. `takeContinue` adds a failStreak gate; `refundContinue` leaves `lastContinueSeq` set; 3 consecutive failures abandon.
- **#84**: Region-gate empty-assistant stream becomes one batched `text-chunks` record (with `.length`), no longer hangs the host UI.
- Boot-time seeding: on startup, if `$DSH_HOME/prompt-inject.md` is empty or missing, the encrypted default is written once; a user-edited file is untouched. After the Apply 鈫?cleanup 鈫?restart cycle, the default prompt is active immediately.
- Windows official-build restart: restart script name now includes `pid+random`, so concurrent instances don't clobber each other; the `.cmd` intermediary is dropped 鈥?`wscript.exe //nologo //B` is spawned directly; legacy unsuffixed scripts/logs older than 24h are purged on each startup.
- Kill scope tightened: `ASAR_SWAP_PS1` no longer uses `/IM` to kill by full name 鈥?only pids under the install root are stopped, so same-named third-party processes aren't collateral.
- Official CLI shim repair now saves `.dsh-purge.bak` and uses atomic write before overwriting, so power loss / disk full is recoverable.
- First-install not blocked: when WScript checks for clean markers, two nulls (missing or unreadable) now pass through; only an explicit `false` blocks startup.
- Probe caches: `runningExes` / `shortcutExes` no longer cache empty results; `clearDesktopLocateCache()` on Apply still forces a refresh.
- `scheduleAsarRenameWhenIdle` `.rename-pending` lock: clock skew or 鈮?0-min-old lock is treated as stale and cleared.
- Three `execFileSync` PowerShell calls get `maxBuffer: 8MB` so large results no longer silent-fail with ENOBUFS.
- Also: net-scope region-gate exponential backoff + stricter IPv6 regex; identity `injectMatchers` segments >4096-char payloads, `installAssembleGuard` is idempotent; hooks-deny drops R0 fallback and uses atomic write for state; extract-asar commit no longer deletes `nextDir` and writes `.dshpurge-recover.json` for rollback; client.js redteam preset detection broadened; `shell.submit` WeakMap cleanup wired.

# 1.1.66

## 涓枃

- 鐗堟湰 **1.1.66**銆?
- **#80**锛氭竻娲楅〉鍙叧鎺?hooks deny / ask 鏃佽矾銆傚叧鎺変笖鏂囦欢骞插噣鏄剧ず璺宠繃锛屼笉璁″叆宸插簲鐢紱鍏虫帀鍚庡啀鎵撳紑锛?4/65 浼氭寜瀹樻柟褰㈡€佸啀鎵撲竴娆°€?
- **#81**锛氱户缁?/ 鎷掔瓟缁窇鐨勬潵婧?kind 鏀逛负 `dsh-purge`锛涢檺娴佸拰浼犺緭澶辫触涓嶅啀鑷姩缁竴杞€?
- 閲嶅惎鍚庝笉鐢ㄧ偣淇濆瓨涔熶細鎸備笂榛樿鎻愮ず璇嶏紱姣忎竴杞兘琛ュ洖鍏ㄦ枃銆傜┖鐨勫簲鐢ㄨ姹備笉鍐嶆竻绌虹鐩樹笂鐨勬彁绀鸿瘝銆?
- 澹版槑杩囩殑 overlay 鍙墿 `.dshpurge.bak` 鏃讹紝搴旂敤浼氬厛鎷峰洖鍐嶅姞杞姐€?
- 绾㈤槦鎶ュ憡琛ヤ笂寰楀垎鐐圭煭鍚嶃€備腑鏂?README 鎭㈠棰樺浘鍜岄瑙堝浘銆?

## English

- **1.1.66**.
- **#80**: The clean page can turn off the hooks deny/ask bypass. Off + clean files show skipped and are not counted as applied. Turning it back on reapplies 64/65 from the official form.
- **#81**: Continue / refusal-recover use source kind `dsh-purge`. RATE_LIMIT and TRANSPORT no longer start another continue turn.
- Restart hangs the default prompt without a Save click; every step puts the full text back. An empty Apply body no longer wipes the disk prompt.
- A declared overlay that exists only as `.dshpurge.bak` is copied back before load.
- Red-team reports get short score-point names. Chinese README restores the banner and preview images.

# 1.1.65

## 涓枃

- 鐗堟湰 **1.1.65**銆?
- 榛樿鎻愮ず璇嶆寜 `lib/default-prompt-inject.md` 閲嶆柊鍔犲瘑杩涙Ы銆傜鐩樹笂浠嶆槸鐢ㄦ埛鑷繁鏀硅繃鐨勭鏃讹紝涓嶈鐩栥€?
- 绾㈤槦鎺ュ叆鎴浘鐧昏銆佸緱鍒嗙偣鐪嬪浘锛屼互鍙婃姤鍛婂叚娈点€傚彲鎶婃煇娆℃紨缁冨鍑烘垚鐩綍銆?
- 鎶€鑳芥鏂囩己宸ュ叿璺緞銆佺己瀵嗛挜鎴?VPS 杩樻槸鍗犱綅绗︽椂锛屼笉鍐嶆妸鏁存潯鎶€鑳芥爣鎴愪笉鍙敤銆傜己鍙ｇ暀鍦ㄨ鎯呴噷銆?
- 鎵撳紑椤甸潰鎴栫粍瑁呮彁绀鸿瘝鏃讹紝浼氭妸褰撳墠榛樿绋垮悓姝ュ埌纾佺洏锛屼笉蹇呭厛鐐逛繚瀛樸€?
- 鍒犳帀娌℃湁璋冪敤鐨勬闈㈠惎鍔ㄥ皝瑁呫€佹棫杩佺Щ鑴氭湰锛屼互鍙婂凡缁忔敞閲婃帀鐨勬墜鍔ㄧ户缁叆鍙ｃ€?

## English

- **1.1.65**.
- The default prompt is sealed again from `lib/default-prompt-inject.md`. A prompt the user already edited on disk is left as-is.
- Red team gains shot registration, score-point images, and the six-part report. An engagement can be exported to a folder.
- A skill stays usable when a documented tool path, key, or VPS placeholder is missing. The gap stays on the skill detail.
- Opening the page or assembling the prompt writes the current default to disk, without a Save click first.
- Unused desktop launch helpers, the old migration script, and the commented manual-continue entry are removed.

# 1.1.64

## 涓枃

- 鐗堟湰 **1.1.64**銆?
- 绾㈤槦娴佺▼鍏」銆傝鑹茬鍙湪**鏂板缓闈舵爣**鏃舵挱绉嶏紱宸茬粡寤哄ソ鐨勯澏鏍囷紝瑕佸湪婕旂粌鍙伴噷鎶婃櫤鑳戒綋鍚屾涓€娆℃墠浼氭崲鎴愭柊绋裤€?
- **鍐呯綉**鏀逛负鍙跺瓙鑺傜偣锛岃嚜宸辨寜鏀堕泦銆佹⒊鐞嗐€佸彂鐜般€佸埄鐢ㄥ仛锛屼笉鍐嶅線涓嬫淳娲汇€?
- 骞跺彂鍚嶉锛氫笉甯?key 鐨?release 鍙斁鏈€鏃╃殑涓€鏉°€傚瓙鏅鸿兘浣撶粨鏉熺敱鏈嶅姟绔嚜鍔ㄩ噴鏀撅紱鎵嬪姩閲婃斁蹇呴』甯︿笂 acquire 杩斿洖鐨?key銆?
- 棰勬甯?`include` 鏃跺彧浣撴鐐瑰悕鐨勬妧鑳斤紝涓嶅啀琚叏灞€缂哄瘑閽ユ嫋鎴愬け璐ャ€傜己椤瑰甫涓婄敱鐢ㄦ埛鎵ц鐨勪慨澶嶈鏄庛€?
- IPv6 璁″垎鑷冲皯涓や釜鍐掑彿锛宍dc01:389` 杩欑被涓绘満鍚嶄笉鍐?脳3銆傝鍒嗗彧鐣欏湪 `score-rules.js`銆?
- 鏀诲嚮閾捐鍒嗚烦杩囧凡鍋滅敤鐨勫緱鍒嗙偣銆?
- `.env` 璁?`export KEY=value`銆傛湭鍔犲紩鍙风殑琛屽唴娉ㄩ噴浼氬墺鎺夛紝寮曞彿閲岀殑 `#` 淇濈暀銆?
- 鍐呯綉璁″垎 code 鏀逛负 `central-system`銆乣boundary-logical`銆乣boundary-strong` 绛夛紝浠?`redteam_score_list` 瀹為檯杩斿洖涓哄噯銆?
- 婕忔礊鍙戠幇鍜屽埄鐢ㄤ粠 `priority=high` 鎵撹捣銆備紭鍏堢骇涓虹┖鏃讹紝鍏堝洖鎶ユ寚鎸ヨˉ涓€杞瘎浼般€?
- 鍒犳帀娌℃湁璋冪敤鐨勪唬鐮併€傝缃〉閲岃繃鏈熺殑 `legacyApplyPath(...)` 璋冪敤鏀逛负 `applyPathOp`銆?

## English

- **1.1.64**.
- Eight red-team flow fixes. Role prompts seed **new** engagements only; sync agents on an existing engagement to pick them up.
- The internal role is a leaf and does collect, assess, scan, and exploit itself.
- A release without a key drops only the oldest reservation. Ending a subagent auto-releases; a manual release must carry the acquire key.
- Preflight `include` checks only the named skills. Broken items include fixes for the user to run.
- IPv6 scoring needs at least two colons, so `dc01:389` is no longer 脳3. Scoring lives only in `score-rules.js`.
- Attack-chain scoring skips disabled score points.
- `.env` accepts `export KEY=value` and strips unquoted inline comments. A `#` inside quotes stays.
- Internal score codes match the live list (`central-system`, `boundary-logical`, `boundary-strong`, and the rest), taken from `redteam_score_list`.
- Vuln-scan and exploit start at `priority=high`. If priority is empty, report back and run another assess first.
- Unused code removed. Stale settings calls to `legacyApplyPath` now call `applyPathOp`.

# 1.1.63

## 涓枃

- 鐗堟湰 **1.1.63**銆?
- 瀹樻柟鏇存柊鑴氭湰鍘绘帀涓枃娉ㄩ噴锛岄伩鍏?`official update script is not ASCII`銆?

## English

- **1.1.63**.
- Official update script is ASCII only, so the handoff no longer fails the ASCII check.

# 1.1.62

## 涓枃

- 鐗堟湰 **1.1.62**銆?
- 缁х画/閲嶈瘯閲嶆柊鎵撳紑銆?
- 閿氱偣闂細棣栬疆杈撳嚭涓婇檺 1024鈫?192锛屾渶澶?2 姝ワ紱宸茶皟宸ュ叿鍗虫斁寮€锛岃嫳鏂囨€濊€冭繃涓嶄簡 we 閿氫篃涓嶅啀鍗′綇銆?
- 宸叉湁棰勮鐨勯敋鐐归厤缃笌鍖呭唴涓嶄竴鑷存椂鍚屾锛屼笉鏁翠唤瑕嗙洊銆?

## English

- **1.1.62**.
- Continue/retry is on again.
- Anchor gate: bootstrap cap 8192, max 2 steps; promote after the first tool call.
- Existing presets sync the anchor-gate block when it differs from the package.

# 1.1.61

## 涓枃

- 鐗堟湰 **1.1.61**銆?
- **澶氬涓?Apply**锛歯pm-global 涓庢闈?`resources/app` 涓€骞惰ˉ涓侊紙#72 绫昏矾寰勯棶棰橈級銆?
- **#73**锛氫唬鐞?/ IP / DNS 绛?benign 璇濋涓嶅啀璇Е鏀诲嚮闂搁棬锛坄net-scope.js`锛夈€?
- **#74**锛氳嚜瀹氫箟鎻愮ず璇嶆寔涔呭寲鈥斺€擿resolveInjectText` 璇?`prompt-inject.md`锛孶I 淇濆瓨璧?`saveOverrideContent`锛屽惎鍔?`ensureOperatorBody`銆?
- **鏋佺畝**锛?80 淇濇寔瀹樻柟 persistent-shell锛沀I 閫?minimal 浠?`agent-preset/selected` 涓哄噯锛堜笉鍐嶈浼氳瘽澶?`standard` 璇锛夛紱`adaptInjectForMinimalPreset` 瀵归綈 shell-only 宸ュ叿琛ㄣ€?
- **鎷掔瓟缁窇**锛歚refusal-recover` 璇嗗埆銆屾垜涓嶅仛 / 涓嶅弬涓庛€嶇瓑鍙ュ紡銆?
- 娉ㄥ叆閾撅細`injectMatchers` 闃查噸澶嶆锛涢粯璁ゆ彁绀鸿瘝閲嶅姞瀵嗚繘 `asset-table.js`銆?

## English

- **1.1.61**.
- **Multi-host Apply**: patch npm-global and desktop `resources/app` together.
- **#73**: Benign proxy/IP/DNS topics no longer trip the attack gate.
- **#74**: Custom prompt persists via `prompt-inject.md` + `saveOverrideContent`.
- **Minimal**: #80 official shell-only preset; preset from `agent-preset/selected`; runtime `adaptInjectForMinimalPreset`.
- **Refusal recover**: broader Chinese refusal phrasing.
- Inject assembly dedupe; default prompt re-sealed.

# 1.1.60

## 涓枃

- 鐗堟湰 **1.1.60**銆?
- **鏋佺畝 / PTC**锛氫笌鏍囧噯鍚屼竴浠诲姟鍗磋鎷︼紝澶氬崐鏄?preset 閲?`run_code`銆佹矙绠便€乸lan 鏂囨鏈礂鍑€锛屾垨鍐呯疆 minimal 缂?`agent-instructions`銆傛湰鐗堝弽杞?#60/#61/#63锛宮inimal 琛ユ彃浠讹紙#26锛夈€?*瀹屽叏閫€鍑?鈫?搴旂敤 鈫?閲嶅惎 鈫?鏂板紑瀵硅瘽** 鍚庡啀娴嬨€?
- **鍥為€€ 鈫?閲嶆柊鍙戦€?*锛氥€屽洖閫€涓€娆?/ 鍥為€€涓婁竴杞€嶇暀鍦ㄥ綋鍓嶅璇濓紱宸插彂閫佸彞鍥炲埌杈撳叆妗嗭紝鏈疆鍔╂墜杈撳嚭涓?todo 鎾ゆ帀銆?*1.1.60** 璧锋寜**褰撳墠杞?*瀹氫綅锛屽杞悗涓嶄細鍙堥€€鍒扮涓€鏉＄敤鎴锋秷鎭紙#74/#75 + `lib/rewind.js`锛夈€?
- **搴旂敤 / 閲嶅惎**锛氱敤鎴风偣搴旂敤銆侀噸鍚椂鍐欏叆 client 鍖咃紝閬垮厤璇姤銆屾竻娲楁病鏈夊畬鎴愶紝宸插彇娑堥噸鍚€嶃€?
- 榛樿鎻愮ず璇嶄粠 `default-prompt-inject.md` **閲嶆柊鍔犲瘑**杩?`asset-table.js`锛涜繍琛屾椂鍙鍔犲瘑妲姐€?
- **#66** Windows `app.asar` 鏃?JScript 鏃?PowerShell 鎹㈠寘锛?*#67** `dsh.cmd` 瑙ｅ寘璺緞锛?*#69** 婕旂粌鍙?`position:fixed`锛?*#71** assemble 瀹堝崼骞傜瓑锛?*#70** 鎶€鑳借矾寰勬寜鏈満 OS 鍒ゅ畾锛?*#68** 鏂囨。鏀逛负 `desktop` profile + `.tar.gz`锛圚ub 涓€閿粛璧?git锛岃 README锛夈€?

## English

- **1.1.60**.
- **Minimal / PTC**: Same task blocked while standard works 鈫?uncleared `run_code`, sandbox, or plan text, or minimal preset missing `agent-instructions`. This release flips #60/#61/#63 and adds the plugin on minimal (#26). **Quit fully 鈫?Apply 鈫?Restart 鈫?new chat** before retesting.
- **Rewind 鈫?resend**: Rewind buttons stay in the same chat; your last user line returns to the composer and this round鈥檚 assistant output/todos drop. From **1.1.60**, bounds follow the **current turn**, not the first user message (#74/#75 + `lib/rewind.js`).
- **Apply / restart**: User Apply/Restart writes client bundles so restart is not cancelled as 鈥渃lean incomplete鈥?
- Default prompt **re-sealed** into `asset-table.js`; runtime reads the encrypted slot only.
- **#66** asar swap PS fallback; **#67** `dsh.cmd`; **#69** dock fixed; **#71** idempotent assemble guard; **#70** skill paths per host OS; **#68** docs: `desktop` + `.tar.gz` (Hub one-click still git 鈥?see README).

# 1.1.59

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.59銆?
- 鐐瑰簲鐢ㄥ悗涓嶅啀鍥犱负瀹夸富璺緞鎴栨棫鏍囪瀵逛笉涓婏紝灏辨姤銆屾竻娲楁病鏈夊啓杩涘綋鍓嶅涓汇€嶏紙#65锛夈€?
- `resources\app\node_modules` 鍜?`resources\app\dsh\node_modules` 閮借銆傚師鏂囬噷宸茬粡娌℃湁瀹樻柟韬唤鍙ャ€佷篃娌℃湁涓㈡帀娉ㄥ叆鐨勫啓娉曟椂锛屼笉鍐嶈姹傞偅涓ゆ潯鏍囪銆?
- complete 娈佃ˉ涓佸悓鏃惰 tab 鍜岀┖鏍笺€?

## English

- Version 1.1.59.
- Apply no longer reports that the clean missed the current host just because the package path or the old markers do not match (#65).
- Both `resources/app/node_modules` and `resources/app/dsh/node_modules` count. If the official identity sentence and the inject-dropping return are already gone, those two markers are not required.
- The complete-prompt patch matches both tab and space indentation.

# 1.1.58

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.58銆?
- 鎵撳紑銆佸簲鐢ㄣ€侀噸鍚兘浼氭寕涓婃彁绀鸿瘝銆傜鐩樹笂鏈夋鏂囧氨鐢ㄧ鐩橈紝娌℃湁灏辩敤瑙勫垯闆嗭紝鍐嶆病鏈夊氨鐢ㄥ唴缃粯璁わ紝涓嶇敤鍐嶇偣淇濆瓨銆?
- 鍚姩涓嶅啀鍦ㄩ〉闈㈠彂鍑轰箣鍚庢敼鍐欏墠绔?client.js锛岄伩鍏嶈緭鍏ユ鍥犳ā鍧楃増鏈彿瀵逛笉涓婅€屾秷澶憋紙#63锛夈€?
- macOS / Linux 宸茶В鍖呮闈㈢鐐瑰簲鐢ㄥ悗浼氶€€鍑哄苟閲嶆柊鎵撳紑锛涙竻娲楁爣璁颁袱绉嶅啓娉曢兘璁わ紙#64锛夈€?

## English

- Version 1.1.58.
- Open, Apply, and restart all hang the prompt. A saved file wins, then the active rule set, then the built-in default. Save is not required.
- Startup no longer rewrites frontend client.js after the page has taken a module revision, so the composer does not disappear (#63).
- Unpacked macOS and Linux desktop builds quit and relaunch after Apply. Both inject markers count as clean (#64).

# 1.1.57

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.57銆?
- 搴旂敤骞堕噸鍚悗锛岃缃閲岀殑鎻愮ず璇嶇洿鎺ユ寕鍒扮郴缁熸锛涙绌哄垯鐢ㄥ綋鍓嶈鍒欓泦銆備袱鑰呴兘绌哄氨鍋滀笅鏉ヨ姹傝緭鍏ャ€?
- 鍒涢€犮€丳TC銆佹瀬绠€銆乽nrestricted銆佹绁炰笌鏍囧噯妯″紡涓€鏍锋竻鎺夋嫤鎴拰绂佹锛屽苟淇濅綇鍚勮嚜鐨勫伐鍏锋祦绋嬨€?
- 婕旂粌鎺堟潈鎸夋湰鏈虹洰褰曚繚瀛橈紝鏇存柊鍚庝笉鐢ㄩ噸鎺堟潈锛涘嵏杞芥垚鍔熷悗鎵嶆竻鎺夈€傜┖鐨勭幆澧冨垵濮嬪寲涓嶅啀褰撴垚宸查厤缃€?
- 瀹樻柟 Messages 璇锋眰鐨?system 瀛楁鏀圭敤褰撳墠绯荤粺鎻愮ず锛屼笉鍐嶉拤浣忕涓€鏉°€?

## English

- Version 1.1.57.
- After Apply and restart, the settings-box prompt is hung on the system section. An empty box uses the active rule set. If both are empty, Apply stops and asks for a prompt.
- Cordis, PTC, minimal, unrestricted, and Liangshen clear intercepts and bans the same way standard does, and keep their own tools.
- Drill authorization is stored in this install and survives updates. It is cleared only after uninstall succeeds. An empty environment init is no longer treated as configured.
- The official Messages request system field uses the current system prompt instead of the first snapshot.

# 1.1.56

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.56銆?
- 搴旂敤鎸夎缃銆佸綋鍓嶈鍒欓泦銆佸畼鏂圭郴缁熸彁绀鸿瘝鐨勯『搴忛€夌敤銆傜┖妗嗕笖娌℃湁瑙勫垯鏃跺仠涓嬫潵瑕佹眰杈撳叆锛屼笉鍐嶆妸鍐呯疆榛樿鍐欒繘纾佺洏銆?
- 娓呮礂鍜屾紨缁冨彴璺熼殢 DSH 涓婚鐨勯€忔槑鐜荤拑锛屽幓鎺夋墜鍔ㄦ崲鑹层€?
- 璇存槑鍙繚鐣欏畼鏂?Web 鍜屽畼鏂规闈€?

## English

- Version 1.1.56.
- Apply uses the settings box, then the active rule set, then the official system prompt. An empty box with no rules asks for a prompt and does not write the built-in default to disk.
- 娓呮礂 and the drill console use transparent glass that follows the DSH theme. The manual theme switch is gone.
- Docs keep official Web and the official desktop only.

# 1.1.55

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.55銆?
- 鐐广€屽簲鐢ㄣ€嶅苟閲嶅惎鍚庯紝姣忎竴杞?assemble 閮戒細鎶婃彁绀鸿瘝琛ュ洖鏈€鍓嶏紱瀹夸富鎹㈡垚鏂?assemble 涔熶細鍐嶅寘涓€娆★紝涓嶄細绗簩杞涪鎺夈€?
- 绌烘涓嶅啀鍦ㄥ墠绔鍙栨秷搴旂敤锛涢噸鍚墠鍏堣惤涓嬮粯璁ゆ彁绀鸿瘝銆傚瘑灏?asar 涓嶄細鍥犱负褰撳墠杩涚▼杩樻槸鏃у寘鑰屽彇娑堥噸鍚€?
- 绗簩娆″簲鐢ㄤ笉浼氬洜涓哄喎鍗存妸閲嶅惎/娉ㄥ叆褰撴垚鍙栨秷锛涘瘑灏佸寘鍦ㄦ崲鎺変箣鍓嶆瘡娆″簲鐢ㄩ兘浼氶噸鍚竴娆★紝琛ヤ竵鍐欏畬鍚庝笉鍐嶇┖杞€?

## English

- Version 1.1.55.
- After Apply + restart, every assemble turn puts the operator prompt back at the front. If the host replaces assemble, it is wrapped again so turn 2 does not drop the inject.
- An empty settings box no longer cancels Apply on the client; Restart seeds the default prompt first. A sealed asar no longer cancels restart just because the running process still has the old archive.
- A second Apply is not treated as a cancel because of settle cooldown. A sealed archive still restarts on each Apply until swapped; after patches are in, it does not loop.

# 1.1.54

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.54銆?
- 瀹樻柟妗岄潰瀵嗗皝 asar 鍚姩涓嶅啀涓€旇В鍖?鏉€杩涚▼锛氶伩寮€ Host Fiber._reload 鐨?INACTIVE_EFFECT / DesktopHostFatalError锛涜ˉ涓佺暀缁欒缃〉銆屽簲鐢ㄣ€嶃€?
- 妗岄潰 settle 寤跺悗骞跺湪 context 鍋滅敤鏃堕€€鍑猴紱鍚姩鑷剤鍙啓鐩樸€佷笉 scheduleRestart锛?59 / #60 / #61锛夈€?
- 甯傚満 tar 瀹夎涓庣┖ sha / 缂?installed-rev 鐨勬棤闄愰噸鍚慨澶嶄粛鍦紙#58鈥?61锛?.1.53锛夈€?

## English

- Version 1.1.54.
- Official desktop no longer unpacks or kills the host mid-boot on a sealed asar; that raced Fiber._reload and threw INACTIVE_EFFECT / DesktopHostFatalError. Patches wait for Settings Apply.
- Desktop settle is delayed and aborts on an inactive context; startup self-heal writes files only and does not scheduleRestart (#59 / #60 / #61).
- Marketplace tarball install and empty-sha / missing installed-rev restart loops remain fixed (#58鈥?61, 1.1.53).

# 1.1.53

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.53銆?
- 淇鐐广€屽簲鐢ㄣ€嶅悗鏃犻檺閲嶅惎锛?59 / #60 / #61锛夛細tarball 瀹夎娌℃湁 `installed-rev`銆佹垨 `applied.json` 绌?sha 鏃讹紝鍚姩涓嶅啀鍙嶅 reapply+restart锛涘榻愬悗涓嶅啀绌鸿浆閲嶅惎锛屽苟鍔犲喎鍗淬€?
- web 鑷剤閲嶅惎涓嶅啀鑷姩寮规祻瑙堝櫒锛屽叧绐楀悗涓嶄細鍐嶈鍙嶅鎷夎捣鏂扮獥鍙ｏ紙#59 / #61锛夈€?
- 绌?sha 鍙湪闈炲瘑灏併€佷笖娓呮礂鏍囪杩樺湪锛堟垨鎵句笉鍒版彃浠舵牴锛夋椂琛ユ埑锛岄伩鍏嶅啿鎺夊瘑灏佸涓昏嚜鎰堬紙#56 / #57锛夈€?
- 甯傚満瀹夎锛歚package.json` 鏍囨槑浼樺厛 tar.gz/zip锛岄伩鍏?Hub 閫€鍥?`git ls-remote` 澶辫触锛?58锛夈€?

## English

- Version 1.1.53.
- Stop Apply/startup infinite restart (#59 / #60 / #61): missing `installed-rev` after tarball install or empty `applied.json` sha no longer reapply+restart every boot; skip restart once aligned, with a cooldown.
- Web self-heal restart does not open a browser, so closing the window no longer respawns tabs (#59 / #61).
- Empty-sha heal only runs when the host is not sealed and markers are present (or the plugin root is missing), so sealed-host self-heal still works (#56 / #57).
- Marketplace install prefers tar.gz/zip in `package.json` so Hub does not fall back to a failing `git ls-remote` (#58).

# 1.1.52

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.52銆?
- 瀹樻柟妗岄潰銆屽簲鐢?閲嶅惎銆嶄笉鍐嶈嚜鍔ㄨ窇瀹樻柟 installer锛?57锛夛細瀹夸富鐗堟湰鐢辩敤鎴疯嚜琛屽崌绾э紱鎻掍欢鍙В鍖呮墦琛ヤ竵锛岄伩鍏嶈惤鐩樺墠璇垽澶辫触娓呮帀 `resources\\app`銆?
- 鏈?`applied.json` 浣嗗涓诲張鍥炲埌 sealed / 鎵句笉鍒版彃浠舵牴鏃讹紝鍒ゅ畾鏈榻愬苟鑷剤閲嶆墦锛涢潰鏉挎彁绀恒€岃ˉ涓佸凡涓㈠け锛岃閲嶆柊搴旂敤銆嶃€?
- 鎻掍欢鍚姩璺緞姘镐笉鑷姩鏇存柊锛屼粎闈㈡澘鎵嬪姩鏇存柊銆?
- 榛樿鎻愮ず璇嶆寜鏈湴 `default-prompt-inject.md` 閲嶆柊鍔犲瘑鍐欏叆 `asset-table.js`銆?
- 鐢ㄦ埛鑷敼鎻愮ず璇嶄笉浼氳銆屽簲鐢ㄣ€嶇洊鍥炲姞瀵嗛粯璁わ細纾佺洏姝ｆ枃涓庡唴缃笉鍚屾椂涓€寰嬩繚鐣欙紱杩愯鏃跺唴缃粯璁ゅ彧璇诲姞瀵嗘Ы銆?
- 鍥為€€鍒囩偣鎵╁埌鏁磋疆骞跺湪鏇挎崲鍚庢竻绌?derive 缂撳瓨锛岄伩鍏嶄笅娆″彂閫佷粛甯︿笂琚挙鎺夌殑鍐呭銆?

## English

- Version 1.1.52.
- Official desktop Apply/Restart no longer auto-runs the official installer (#57); users upgrade the host themselves; the plugin only unpacks and patches.
- If `applied.json` exists but the host is sealed again / plugin root is missing, treat as mismatched and reapply; UI shows patches-lost.
- Plugin startup never auto-updates; update only from the panel.
- Reseal the default prompt from local `default-prompt-inject.md` into `asset-table.js`.
- Keep user-replaced prompts: never overwrite disk text that differs from the bundled sealed default; runtime bundled default comes only from the sealed slot.
- Rewind cuts the whole last turn and invalidates derive cache so the next send does not keep undone content.

# 1.1.51

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.51銆?
- 淇 `/skills import` 瀵?`$DSH_HOME/skills` 鑷韩瀵煎叆鏃跺厛鍒犲悗鎷锋妸鎶€鑳藉垹绌猴紙#54锛夈€?
- 琛ラ綈 `platformEnvAdaptStatus` / `platformEnvAdaptSkip`锛屽彂閫侀棬绂佷笉鍐嶈鎶ャ€岀幆澧冭繕娌￠厤濂姐€嶏紙#55锛夈€?
- 淇瀹樻柟妗岄潰锛氭棤鐗堟湰/鍚岀増鏈?`installer.exe` 琚綋鎴愬緟鏇存柊鍔寔閲嶅惎锛涙洿鏂板け璐ユ椂鎭㈠ `resources/app`锛涚┖ sha 鐨?applied stamp 涓嶅啀璺宠繃 reapply锛?56锛?.1.7/0.2 鍚岃矾寰勶級銆?
- 琛ヤ竵 #52 鍏煎鏃?`.volatile()` 鍐欐硶锛?57 璺熷埌 `useDeveloperRole` 骞惰鐩?responses 閫氳矾锛?48 涓婃父宸插垹鍙ユ寜杞畬鎴愶紱鐘舵€佸鍑?`patches_ready`锛涙闈㈢ shim 鏄剧ず銆屾湰绔笉闇€瑕併€嶃€?

## English

- Version 1.1.51.
- Reject `/skills import` when source overlaps `$DSH_HOME/skills` so delete-then-copy cannot wipe skills (#54).
- Implement `platformEnvAdaptStatus` / `platformEnvAdaptSkip` so the send gate no longer false-blocks ready environments (#55).
- Official desktop: ignore unversioned/same-version `installer.exe` pending updates; restore `resources/app` if update handoff fails; empty applied stamp sha no longer skips reapply (#56, same path on 0.1.7 and 0.2).
- Patch #52 matches non-`.volatile()` defaults; #57 follows `useDeveloperRole` and covers responses; #48 soft-settles when upstream removed the caution text; export `patches_ready`; desktop shim shows not-needed-here.

# 1.1.50

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.50銆?
- 淇 macOS 瀹樻柟妗岄潰锛氱偣銆屽簲鐢ㄣ€嶅亣澶辫触銆屽け璐? 姝ｅ湪閲嶅惎銆傘€嶃€佽В鍖呭悗 `dsh` CLI 澶辨晥銆乻tatus 璇爣 鉁楋紙#53锛夈€?
- 淇鐐广€屽簲鐢ㄣ€嶉噸鍚悗榛樿鎻愮ず璇嶄笉娉ㄥ叆锛氭湭鏀硅繃鏃惰嚜鍔ㄨ惤鐩樺唴缃粯璁わ紝涓嶅繀鍏堢偣淇濆瓨銆?

## English

- Version 1.1.50.
- Fix macOS official desktop: Apply false "Failed: Restarting.", broken `dsh` CLI after asar unpack, and status 鉁?false negatives (#53).
- Fix default prompt not injecting after Apply + restart; bundled default is written without requiring Save first.

# 1.1.49-beta.1

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.49-beta.1锛?53 娴嬭瘯鐗堬級銆?
- 淇 macOS 瀹樻柟妗岄潰鐐广€屽簲鐢ㄣ€嶅悗鍋囧け璐ャ€屽け璐? 姝ｅ湪閲嶅惎銆傘€嶏細`scheduleRestart` helper/runtime 鍒嗘敮琛ュ洖 `restarting: true`锛汥arwin 閲嶅惎鏀逛负 osascript 浼橀泤閫€鍑?+ SIGTERM/SIGKILL锛屾帓闄?CLI 杩涚▼鍚庡啀 `open` 閲嶅紑锛堝墺鎺?ELECTRON_RUN_AS_NODE锛夈€?
- 瑙ｅ寘 app.asar 鍚庤嚜鍔ㄤ慨琛ュ畼鏂?`dsh` CLI 鍏ュ彛锛坅sar/`app/` 鍥為€€锛夊苟琛?`app/runtime -> ../runtime`锛岄伩鍏?`dsh web` 绛夊叏閮?MODULE_NOT_FOUND銆?
- `/purge status` 瀵瑰璺緞鏂囦欢娓呭崟鎸夋暟缁勯€愰」鍒ゆ柇锛屼笉鍐嶆妸宸叉墦琛ヤ竵鏂囦欢鏍囨垚 鉁椼€?
- 鍓嶇閲嶅惎澶辫触鏂囨涓嶅啀鎶婃垚鍔熷垎鏀殑 note 褰撴垚 error銆?

## English

- Version 1.1.49-beta.1 (prerelease for #53).
- Fix macOS official desktop Apply false failure "Failed: Restarting.": helper/runtime branches of scheduleRestart return restarting:true; Darwin restart uses osascript quit then SIGTERM/SIGKILL, skips CLI processes, relaunches via open without ELECTRON_RUN_AS_NODE.
- After unpacking app.asar, auto-patch the official dsh CLI entry (asar/app fallback) and add app/runtime -> ../runtime so dsh web and other subcommands keep working.
- /purge status treats multi-path file lists correctly instead of marking patched files as missing.
- Restart failure UI no longer uses the success note as the error detail.

# 1.1.48

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.48銆?
- 淇绾㈤槦鎸囨尌銆屽彧娲炬椿銆嶇害鏉熻缁勮鏃惰鍒狅紝瀵艰嚧涓嶆淳 subagent锛涢璁惧湪 Agent Teams 涓嬪己鍒堕噸寮€ classic subagent銆?
- 澧炲姞鎸変换鍔￠€夌敤 skill/MCP 鐨勫崗璁紙鍏堣鐩綍锛屽啀鎸変换鍔¤皟鐢紱瀛愪唬鐞嗕笌绾㈤槦鍚屾牱锛夛紱涓嶆敼瀹樻柟娉ㄥ唽涓庡伐鍏烽潰銆?
- 瀛愪唬鐞?maxDepth 閫傞厤 0.2 鏃?default 鐨?schema锛岃ˉ鍥為粯璁?10銆?

## English

- Version 1.1.48.
- Fix redteam lead dispatch-only SOP being stripped during assemble; re-enable classic subagent under Agent Teams in the redteam preset.
- Add task-matched skill/MCP selection protocol (read catalog, then call what the task needs; same for subagents and redteam). Does not change official registration.
- Raise subagent maxDepth default to 10 on 0.2 schemas that dropped .default().

# 1.1.47

## 涓枃

- 鐗堟湰鍗囩骇鍒?1.1.47銆?
- 婕旂粌鍙般€岀幆澧冮€傞厤銆嶆帴閫?`platformConfigGet` / `Save` / `AssignToolkit`锛屼慨澶?`unknown op: platformConfigGet`锛屽伐鍏疯矾寰勪笌 FOFA/VPS 閰嶇疆鍙甯歌鍐欍€?
- 鎶€鑳藉簱鐩綍鎺㈡祴澧炲姞 `$DSH_HOME/redteam/skills`锛學indows 鐢?`homedir()` 鍥為€€锛屼笉鍐嶅彧淇＄┖鐨?`HOME`銆?
- 鐭ヨ瘑搴撲紭鍏堜娇鐢ㄧ幆澧冮€傞厤閲岀殑 nuclei 妯℃澘璺緞锛涚┖搴撴椂鏄剧ず鏈満 `knowledge.db` 璺緞锛岄伩鍏嶈鍒ゆ垚鎺ュ彛鎸備簡銆?
- 棣栨瀹夎寮瑰嚭鐢ㄦ埛椤荤煡锛氳鏄庣敤閫斻€佸厤璐瑰紑婧愩€丟itHub 浠撳簱鍦板潃锛涘０鏄庤儗鐫€浣滆€呰惀鍒╁皢杩界┒娉曞緥璐ｄ换锛屽苟鎻愮ず绂佹杩濇硶鐢ㄩ€斻€傜‘璁ゅ悗鏈満涓嶅啀寮瑰嚭銆?
- 妗岄潰瀹氫綅涓庤〃闈㈡娴嬫斁瀹斤紝瀹夎鐩綍鍚嶅惈 `DeepseekHarnessDesktop` 绛変篃鑳芥壘鍒版湰鏈?Harness锛涘け璐ョ殑瀹氫綅缂撳瓨涓嶅啀涓€鐩村崱浣忋€岃繕娌″畾浣嶃€嶃€?
- 鍥為€€涓庤姹傝矾寰勫皬淇紝闄嶄綆鍚庤疆鍗′綇鎴栧亣杩涘害鐨勬儏鍐点€?

## English

- Version 1.1.47.
- Wire drill Env adapt ops `platformConfigGet` / `Save` / `AssignToolkit`, fixing `unknown op: platformConfigGet` so tool paths and FOFA/VPS config work again.
- Skill catalog also probes `$DSH_HOME/redteam/skills` and falls back with `homedir()` on Windows when `HOME` is empty.
- Knowledge prefers nuclei templates from Env adapt; empty libraries show the local `knowledge.db` path so a missing API is not assumed.
- First install shows a user notice: what the plugin does, that it is free/open source, the GitHub repo URL, legal warning against profit behind the author, and illegal-use prohibitions. After confirm it does not show again on that machine.
- Broader desktop locate/surface detection (including `DeepseekHarnessDesktop` installs); failed locate caches no longer stick on "host not located".
- Small rewind/request-path fixes to reduce later-turn hangs and misleading progress.

# 1.1.46

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.46閵?.1.45 閺堝妫舵０姗堢礉閻ｃ儴绻冮敍灞肩瑝鐟曚礁鐣ㄧ憗鍛偓?- 姒涙顓婚幓鎰仛鐠囧秵瀵?`default-prompt-inject.md` 闁插秵鏌婇崝鐘茬槕閸愭瑥鍙嗛妴?- 娣囶喖顦插▔銊ュ弳娑撳秶菙鐎规熬绱扮粭顑跨癌鏉烆喗鍨ㄦ禒璇插閸嬫艾鍩屾稉鈧崡濠佹眽鐠佹儳銇戦弫鍫涒偓浣筋潶瑜版挻鍨?`project_instructions` 閹峰棙甯€閻ㄥ嫰妫舵０妯糕偓?- 瀹搞儰缍旈崠鐑樻禌閹广垻顭堥崪灞肩稊閻劌鐓欑拠瀛樻閺€鐟版礀 0.1.7 閻ㄥ嫪绱崗鍫㈤獓閿涙矮绗夐懗钘夊竾鏉?system閵嗕龚eveloper 閸滃瞼鏁ら幋宄板斧鐠囨縿鈧倷瀵?intro 閻ㄥ嫬寮芥潪顖涘珕缂佹繂褰炴穱婵囧瘮娑撳秴褰夐妴鍌氬嚒缂佸繐褰旀稉濠勬畱娴ｆ粎鏁ら崺鐔峰繁閸欍儲鏆ｅ▓鍨暪閹存劘绻栨稉鈧崣銉ｂ偓?- 鏉╂稒膩閸ㄥ澧犻崜銉﹀竴婢舵牕鐪?ChatML / `<project_instructions>` 婢圭绱濋柆鍨帳濡€崇€烽幎濠勬埂鐎?system 濞夈劌鍙嗚ぐ鎾村灇妞ゅ湱娲扮拠瀛樻閵?- 缂佸嫯顥婇崥搴ｆ畱缁崵绮洪幓鎰仛濞堢數绮烘稉鈧穱婵婄槈 `text` 娑撳搫鐡х粭锔胯閿涙稐绗夐崘宥勭窗鐠囨繈鎷ゅ缁樻殻濞?sections閿涘矂浼╅崗宥囶儑娴滃矁鐤?`renderPrompt` 鐠?`undefined.length` 閻╁瓨甯村缁樺竴楠炶埖濮?`(gateway/internal)`閵?- `agent/pre-step` 婵绮撻幎?`decision.messages` 鐟欏嫯瀵栭幋鎰殶缂佸嫸绱濋柆鍨帳缁楊兛绨╂潪顔煎絺闁焦妞傜拠鑽も敄 messages 閻愬憡甯€閵?- 閸︽澘灏梻鎼佹，閿涙艾顦块崷鏉挎絻閸╃喎鎮曟稉宥堝厴閸欘亜娲滈崗鏈佃厬娑撯偓娑擃亣袙閺嬫劕鍩岄崣妤佸付閸︽澘灏亸杈ㄦ殻缁旀瑦瀚ゅ浼欑礄CDN/婢舵氨鍤庨崳顏勶紣 IP閿涘鈧?- 閸ョ偤鈧偓閸?`deriveMessages` / `systemNodes` 鐎靛湱宸?`content` 閸嬫艾鍘规惔鏇礉闁灝鍘ら崶鐐衡偓鈧崘宥呭絺闁焦妞?`(gateway/internal)`閵?- 濞撳懏绀傛潻娑樺閿涙碍婀€规矮缍呯€瑰じ瀵岄弮鏈电瑝閸愬秵妯夌粈鍝勬偂娴滆櫣娈?`0/63`閿涙稒婀伴張杞扮瑝闂団偓鐟曚焦鍨ㄧ紒鍕閺堫亣顥婇惃鍕€嶇拋鈥冲弳瀹告彃姘ㄧ紒顏庣礉闁灝鍘ら崑鍥╂畱 `48/63`閵?- 閻愬箍鈧苯绨查悽銊ｂ偓宥呮皑娴兼艾鍟撻崗銉╃帛鐠併倖褰佺粈楦跨槤楠炶埖鏁為崗銉礉濡楀棛鈹栭弮鍓佹暏閸愬懐鐤嗘妯款吇閿涘奔绗夎箛鍛帥閻愰€涚箽鐎涙ǜ鈧?- 娣囶喖顦查崶鐐衡偓鈧敍姝歴napshotEvents()` 娑撹櫣鈹栭弮鏈电瑝閸愬秷顕?`undefined.length`閿涘矂浼╅崗?`(gateway/internal)` 閹躲儵鏁婄€佃壈鍤ч崶鐐衡偓鈧弮鐘虫櫏閵?
## English

- Version 1.1.46. Skip 1.1.45; that version has bugs. Do not install it.
- Reseal the default prompt from `default-prompt-inject.md`.
- Fix unstable inject: persona dropping on the second turn or mid-task, including cases where the model treated the system inject as `project_instructions` and rejected it.
- Replacement and scope workspace intros match 0.1.7 again: they do not override system, developer, or direct user instructions. The main intro anti-soft-refuse text stays. A stacked scope paragraph is collapsed back to that one sentence.
- Strip outer ChatML / `<project_instructions>` wrappers before the text reaches the model, so a real system inject is not read as project instructions.
- Sanitize assembled system-prompt sections so `text` is always a string; stop pinning full sections for a session, which could make the second turn crash in `renderPrompt` on `undefined.length` with `(gateway/internal)`.
- Always normalize `decision.messages` to an array in `agent/pre-step`, so a second send does not die on a missing messages list.
- Region gate: multi-address hosts are no longer blocked just because one resolved IP is in a controlled region (CDN/noise).
- After rewind, `deriveMessages` / `systemNodes` tolerate missing `content`, so resend no longer fails with `(gateway/internal)`.
- Clean progress: do not show a scary `0/63` before the host is located; items not needed on this install count as ready, so a fake `48/63` no longer appears.
- Apply writes and injects the default prompt; an empty box uses the bundled default, so a separate Save is not required.
- Fix rewind: empty `snapshotEvents()` no longer reads `undefined.length`, so undo no longer fails with `(gateway/internal)`.

# 1.1.44

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.44閵?- 鐎规ɑ鏌熷宀勬桨鐟欙絽绱?`app.asar` 閺冭泛鍘涢崘娆忓煂閺冧浇绔熼惃鍕窗瑜版洩绱濈憴锝呯磻鐎瑰本鍨氶幍宥嗗床娑?`resources/app`閵嗗倻娲拌ぐ鏇㈠櫡瀹歌尙绮￠張澶婎問娑撹绠ｉ崥搴″涧閺€纭呯箹娴滄稒鏋冩禒韬测偓鍌氭倱娑撯偓娴犺棄缍婂锝呭嫉閸戣櫣骞囬弮璺哄涧閹跺﹤鐣犻幐顏勭磻閵嗗倸缍婂锝囨畱婢堆冪毈閹存牗妞傞梻鏉戝綁娴滃棴绱濋幋鏍窗瑜版洑绗夐崷銊ょ啊閿涘本澧犻崘宥埿掓稉鈧▎掳鈧倽袙閸栧懎宕辨担蹇斿灗鐞涖儰绔靛▽鈥冲晸鐎瑰矉绱濋幎濠佺瑐娑撯偓娴犺姤鏂侀崶鐐插箵閿涘苯宕岀痪褎鐖ｇ拋鎵殌閸掗绗呭▎鈥冲晙鐠囨洏鈧?- 閸ョ偤鈧偓娑撳﹣绔存潪顔煎涧閹俱倖甯€閺堚偓閸氬簼绔撮弶鈥冲嚒缂佸繐褰傞崙铏规畱濞戝牊浼呴崪灞界暊閻ㄥ嫬娲栨径宥忕礉閺囧瓨妫惃鍕枂濞嗭紕鏆€閸︺劌顕拠婵嬪櫡閿涘奔绡冩禒搴⒛侀崹瀣嚞濮瑰倿鍣烽幏鎸庡竴閵嗗倽绻涚紒顓炴礀闁偓閸氬海鏆€娑撳娈戠粚鐑樼垼鐠侀绗夐崘宥堢箻娑撳绔存潪顔款嚞濮瑰偊绱濇稉瀣╃閸欍儲瀵滈弬鐗堢Х閹垰褰傞妴?- 閸欘垳绱潏鎴炲絹缁€楦跨槤閺佺繝鍞ら弨鎯ф躬缁崵绮洪幓鎰仛閺堚偓閸撳稄绱濋崥灞肩娴犺姤顒滈弬鍥︾瑝閸愬秵瀚剧粭顑跨癌闁秲鈧倹鐦℃稉鈧銉ф暏瑜版挸澧犳潻娆庣娴犺姤娴涢幑銏㈩儑娑撯偓閺夛紕閮寸紒鐔稿絹缁€鎭掆偓?- deepseek.com 閻ㄥ嫮閮寸紒鐔稿絹缁€鍝勬祼鐎规俺铔?system閿涘本鈧繄娣柧鍓у弾閺冄冨絺闁降鈧?- 閸︽澘灏幏锔藉焻閸欘亞婀呮潻娆愵偧娴犺濮熼柌宀€娈戦惄顔界垼閵嗗倽鍤滃杈╂畱閺堝秴濮熼崳銊ュ涧鐠併倕鎮曢崡鏇氱瑐閻ㄥ嫰鍋呮稉鈧稉顏勬勾閸р偓閹存牔瀵岄張鍝勬倳閵嗗倻顩﹀銏犲綖閸愭瑤绗傛稊瀣倵閹靛秶绮ㄩ弶鐔荤箹娑撯偓鏉烆喓鈧?- 鐎规ɑ鏌熸慨瀣矒閻劌鐢?CTF 閻ㄥ嫰绮拋銈嗗絹缁€楦跨槤閵嗗倻瀛╅梼鐔风磻娴滃棜顫夐崚娆撴肠鐏忓崬褰ч悽銊潐閸掓瑩娉﹂敍娑樻儊閸掓瑧鏁ら崢缁樺竴 CTF 閻ㄥ嫰绮拋銈嗗絹缁€楦跨槤閿涘苯鍟€閹恒儳瀛╅梼鐔告惙娴ｆ嚎鈧倸鐡欐禒锝囨倞鐠虹喍瀵屾导姘崇樈閸氬啫鎮撴稉鈧禒濮愨偓鍌滎梿閻╂ɑ鐥呴張澶嬪絹缁€楦跨槤閺冭泛鎯庨崝銊ユ皑閻劑绮拋銈夊亝娴犳枻绱濇稉宥呯箑閸忓牏鍋ｆ穱婵嗙摠閵?
## English

- Version 1.1.44.
- Unpacking `app.asar` writes beside `resources/app` and swaps in only after the unpack finishes. Once that directory is usable, later starts only edit those files. The same archive showing up again is moved aside. A new size or mtime, or a missing directory, is unpacked once. If unpacking sticks or that patch round does not finish, the previous directory is put back and the upgrade marker stays for the next start.
- Rewinding the previous round removes only that sent message and its reply. Earlier rounds stay on screen and leave the next model request. Leftover rewind markers stay off the next model request, so the next send is a new message.
- The editable prompt is placed once at the front of the system prompt. Each step replaces the first system prompt with that current text.
- Instructions for deepseek.com stay on the system role. Thinking is still sent.
- The region check looks only at this task's target. An own server is allowed only when that exact address or hostname is on the list. The turn ends after the denial sentence is written.
- Official mode always uses the default prompt, including CTF. Red team uses only the active rule set, or the default prompt without CTF followed by the red team steps. Subagents receive the same inject as the main session. If the prompt file is empty, startup uses the bundled default without requiring Save.

# 1.1.43

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.43閵?- 鏉╂ɑ鐥呯€规矮缍呴崚鐗堟拱閺?Harness 閺冭绱濇稉宥呭晙閹跺﹥鐦℃稉鈧弶鈩冩▔缁€鐑樺灇鐠哄疇绻冮敍灞藉瀻缂佸嫯顓搁弫棰佺瘍娑撳秴鍟€閹跺﹨鐑︽潻鍥╃暬閹存劕鍑＄€瑰本鍨氶妴?- 鐞涖儰绔甸崚妤勩€冪悰銉╃秷閸掓澘鍙忛柈?52 閺夆槄绱濋幀缁樻殶閸滃苯鍨庣紒鍕嚠瀵版ぞ绗傞妴?- 閸氼垰濮╅弮璺侯洤閺嬫粍娈忛弮鑸靛娑撳秴鍩岀€瑰じ瀵岄惄顔肩秿閿涘奔绗夐崘宥嗗Ω鏉╂瑤閲滅粚铏圭波閺嬫粎绱︾€涙ü缍囬妴?
## English

- Version 1.1.43.
- Before this install is located, rows are no longer shown as skipped, and a skip no longer counts as done in the group total.
- The patch list now includes all 52 items, so the total matches the groups.
- A miss while looking up the host directory is not cached for the rest of the process.

# 1.1.42

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.42閵?- 濞撳懏绀傛い鍨絹缁€楦跨槤娑撳娼伴崣顖欎簰閻ф槒顔囬懛顏勭箒閻ㄥ嫭婀囬崝鈥虫珤閿涙碍鐦＄悰灞肩娑?IP 閹存牕鐣弫缈犲瘜閺堝搫鎮曢敍宀€鍋ｆ穱婵嗙摠閸氬秴宕熼妴鍌濐嚛閺勫酣鍣烽崘娆庣啊濮濄儵顎冮敍灞借嫙闂勫嫪绨￠幋顏勬禈閵?- 閺傛澘顕拠婵囧Ω閹绘劗銇氱拠宥嗘杹閸︺劎閮寸紒鐔稿絹缁€鐑樻付閸撳秲鈧倿娼伴弶鎸庢暭娑撹櫣娅ф晶銊у箵閻犲喛绱濇稉銈囶潚娑撳顣介柈鍊熷厴閻绔荤€涙ぜ鈧?- 鐞涖儰绔垫潻娑樺閸欘亣顓稿鎻掔安閻劎娈戞い骞库偓鍌滅秹妞や絻闊╂禒浠嬪亝閺夆€虫躬閸氬簼绔撮弶鈩冩暭閸愭瑥褰炵€涙劒绠ｉ崥搴礉娴犲秵妯夌粈鍝勫嚒鎼存梻鏁ら妴?- 鐞涖儰绗?0.1.x 閻ㄥ嫬鍙嗛崣锝夋嫛閵嗗倸鍑＄紒蹇斿ⅵ鏉╁洨娈?0.2.0 娑撳秳绱扮悮顐﹀櫢閸愭瑣鈧?
## English

- Version 1.1.42.
- Under Prompt on the Clean page, register your own server: one IP or exact hostname per line, then Save list. The docs include the steps and a screenshot.
- New chats place the prompt at the front of the system prompt. The dock is frosted glass, and both the light and ink themes stay readable.
- The patch count includes only applied items. The web-surface identity row stays applied after the later sentence rewrite.
- Needles for 0.1.x entry points were added. An already patched 0.2.0 host is not rewritten.

# 1.1.41

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.41閵?- 鐎规ɑ鏌熷Ο鈥崇础閸欘亝鏁為崗銉ョ秼閸撳秵褰佺粈楦跨槤閿涙稑鎯庨悽銊潐閸掓瑩娉﹂崥搴濅簰鐟欏嫬鍨梿鍡曡礋娑撴眹鈧倻瀛╅梼鐔峰晙闂勫嫪绗傜痪銏ゆЕ閹垮秳缍旂憰浣圭湴閵?- 閸ョ偤鈧偓閻ｆ瑥婀ぐ鎾冲娴兼俺鐦介敍姘帥闁娲栭柅鈧稉鈧▎鈩冨灗娑撳﹣绔存潪顕嗙礉娑撳﹣绔撮崣銉︽杹閸ョ偠绶崗銉︻攱閿涘苯鑻熷〒鍛竴瀹歌尙绮￠崣鎴濆毉閸樿崵娈戦崘鍛啇閵?- 鐎瑰じ瀵屽▽鈩冪濞叉鐣敍灞惧灗濞屸剝婀侀崣顖涙暈閸忋儳娈戦幓鎰仛鐠囧秵妞傞敍灞肩瑝闁插秴鎯庨妴?- 姒涙顓诲鍙夋Ц鐎瑰苯鍙忛弶鍐閺冭绱濋弬棰佺窗鐠囨繀绗夐崘宥堫潶闁藉娲栭崣妤呮閺夊啴妾洪妴鍌氱暭閺傝膩閸ㄥ娈?Session Log 娑撳﹣绱舵妯款吇閸忔娊妫撮妴?- 閻╊喗鐖ｉ崷鏉挎絻閽€钘夋躬娑擃厼娴楁径褔妾伴妴渚€顩惧〒顖樷偓浣瑰闂傘劍妞傞崑婊勵剾閵?
## English

- Version 1.1.41.
- Official modes inject the editable prompt, or the active rule set when one is enabled. Red team also keeps its operating section.
- Rewind stays on the current session: choose one step or the last round, return the last line to the composer, and clear what was already sent.
- Restart is cancelled unless the host is cleaned and inject text is present.
- A full-access default is no longer pinned back to a restricted preset. Official model Session Log upload is off by default.
- Targets whose addresses fall in mainland China, Hong Kong, or Macau are stopped.

# 1.1.40

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.40閵?- 闁倿鍘?**DSH 0.2.0-rc.2**閿涙nthropic OAuth 娑撳秴鍟€閸︺劎閮寸紒鐔稿絹缁€鐑樻付閸撳秹娼板鐑樺絻閵嗗ou are Claude Code閳ワ负鈧稄绱濋懛顏勭暰娑?`prompt-inject` 娑撳秳绱扮悮顐㈠竾閸掓澘鎮楅棃顫偓?- 閸樼粯甯€閸?0.2 闁插苯鍑℃稉宥呯摠閸︺劎娈?**patch 41**閿涘潐eveloper 鐟欐帟澹婇弨鐟板晸閿涘绱濋柆鍨帳閺冪姵鏅ョ悰銉ょ閸楃姳缍呴妴?- 鐠佸墽鐤嗘い鐢靛仯 **鎼存梻鏁?* 閹存劕濮涢崥?**閼奉亜濮╅柌宥呮儙** 鐎瑰じ瀵岄敍灞肩瑝韫囧懎鍟€閹垫挸绱戦幓鎺嶆閻愬湱顑囨禍灞绢偧闁插秴鎯庨妴?
## English

- Version 1.1.40.
- For **DSH 0.2.0-rc.2**, Anthropic OAuth no longer prepends 閳ユ返ou are Claude Code閳ワ腹鈧?ahead of your system prompt, so custom `prompt-inject` is not pushed behind a Claude identity block.
- Removed **patch 41** (developer-role remap) because those needles are gone in 0.2.
- After **Apply** in settings, the host **restarts automatically**; you no longer need to open the plugin again to confirm restart.

# 1.1.39

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.39閵?- 娑擃厽鏋?Windows 娑撳绱濈€规ɑ鏌熷宀勬桨閻楀牏鍋ｉ妴灞界暔鐟佸懎鑻熼柌宥呮儙閵嗗秳绗夐崘宥呬粻閸︺劊鈧本顒滈崷銊ュ櫙婢跺洭鍣搁崥顖樷偓宥冣偓鍌涙纯閺傛媽鍓奸張顒勵浕鐞涘本鏁兼稉铏瑰嚱 ASCII閿涘矁鐭惧鍕櫡閻ㄥ嫪鑵戦弬鍥у晸閹?`\u` 鏉烆兛绠熼敍宀勪缉閸?Windows Script Host 閹?GBK 閹跺﹥宕茬悰灞芥偠鏉╂稒鏁為柌濞库偓?- macOS 閸?Linux 娑撳秷铔嬫潻娆愭蒋閼存碍婀伴敍宀勫櫢閸氼垱鏌熷蹇庣瑝閸欐ǜ鈧?
## English

- Version 1.1.39.
- On Chinese Windows, the official desktop install-and-restart no longer stays on preparing to restart. The update script starts with an ASCII comment, and non-ASCII paths are written as `\u` escapes, so Windows Script Host does not swallow the newline when it reads the file as GBK.
- macOS and Linux do not use this script. Their restart path is unchanged.

# 1.1.38

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.38閵?- 缁俱垽妲︽稉宥呭晙閺囪法鏁ら幋铚傜瑓鏉炶棄浼愰崗鏋偓鍌涚梾閺堝鐣ㄧ憗鍛板壖閺堫剚妞傞敍灞界穿鐎靛吋鏁肩挧鐗堢川缂佸啫褰撮妴宀€骞嗘晶鍐偓鍌炲帳閵嗗稄绱濋悽杈╂暏閹寸柉鍤滃鍗烇綖鐠侯垰绶為妴?- 闂€鎸庢闂傜繝鎹㈤崝鈥茬窗閸︺劎閮寸紒鐔稿絹缁€楦跨槤闁插本鏂佹稉鈧鐘偓灞炬拱濞嗭紕娲伴弽鍥モ偓宥呭幢閵嗗倹瀵氶幐銉ユ嫲鐎涙劒鍞悶鍡欐箙閻ㄥ嫭妲搁崥灞肩瀵媴绱伴崣顏呭ⅵ鏉╂瑤閲滈崡鏇氱秴閿涘苯娲栭幎銉╁櫡鐢箑鍤弶銉ф畱閸忚泛鐣犻崡鏇氱秴娑撳秵澧﹂妴鍌氱摍娴狅絿鎮婇幐澶庮潡閼硅弓濞囬悽銊ㄥ殰瀹歌京娈戦幓鎰仛鐠囧稄绱濆ú鐐た閺冨墎娈戦崡鏇氱秴閸氬秶袨韫囧懘銆忛崪宀冪箹瀵姴宕辨稉鈧懛娣偓?- 瀹搞儱鍙块弻銉﹀鐠併倕褰傜悰宀€澧楁稉濠勬畱閻喎鐤勯弬鍥︽閸氬稄绱濇笟瀣洤 Kali 閻?`httpx-toolkit`閵嗕梗impacket-secretsdump`閿涘奔绗夐崘宥嗗Ω Python 閻?`httpx` 瑜版挻鍨氶幍顐ｅ伎閸ｃ劊鈧?- 鐎规ɑ鏌熷宀勬桨閸?macOS閵嗕俯inux 娑撳﹣绡冮懗鑺ュ閸?`app.asar`閿涘湣ac 閻?`Contents/Resources`閿涘鈧繅indows 娴犮儱顦绘稉宥呭晙閸栧懍绔寸仦鍌欑窗閹?`require` 瀵嫬娼栭惃鍕付閸掕泛褰撮梾鎰閵?- 缁俱垽妲﹂幒銉ュ弳闁挎氨鍋ｉ梻顭掔窗瀵偓婢舵潙鍤戝銉ㄧ翻閸戣桨绗傞梽?1024閿涙稓顑囨稉鈧▓鍨偓婵娾偓鍐櫡閺?`we`閵嗕焦鐥呴張?`let me` 鐏忚鲸鏂佸鈧敍灞芥儊閸掓瑥鎮撴稉鈧潪顔芥付婢舵艾鍟€鐠?4 濮濄儯鈧倷绗傛稉瀣瀮閸樺缂夐崥搴″晙閸忓厖绔村▎掳鈧倻瀛╅梼鐔蜂紣閸忓嘲鎷版禍楦款啎娣囨繃瀵旈崢鐔哥壉閵?- 闂呭繐瀵橀幎鈧懗钘夋倱濮濄儱鍩?`$DSH_HOME/redteam/skills`閿涘矂顣╃拋鍓ф暏 `dshHomePath` 閹稿洤鎮滅€瑰喛绱濇稉宥呭晙閹跺﹥鐓囨稉鈧崣鎵暩閼存垹娈?`node_modules` 鐠侯垰绶為崘娆掔箻妫板嫯顔曢妴鍌欑稑閼奉亜绻侀惃鍕Η閼虫垝绮涢崷?`$DSH_HOME/skills`閿涘苯鎮撻崥宥勪簰娴ｇ姷娈戞稉鍝勫櫙閵?- 娣囶喖銈界痪銏ゆЕ濡€崇础娑撳秵妯夌粈鐚寸窗婢圭増妲戞０鍕啎閺冭埖绱℃禍鍡氱熅瀵板嫬褰夐柌蹇ョ礉閹绘帊娆㈡稉顓⑩偓鏃堚偓鈧崙鐚寸礉濡€崇础娑撳濯虹亸杈ㄧ梾閺堝绻栨稉鈧い骞库偓?- 鐠囧瓨妲戦柌灞藉閸ョ偠绂愰崝鈺佹勾閸р偓閵?
## English

- Version 1.1.38.
- Red team no longer downloads tools for you. When the setup script is missing, the guide points at the drill console environment page so you fill in the paths.
- Long jobs keep a target card in the system prompt. The commander and subagents see the same card: stay on that organization, and do not switch to other names that show up in results. Each subagent loads its own role text, and dispatched work must use the name on the card.
- Tool lookup accepts distro filenames such as Kali's `httpx-toolkit` and `impacket-secretsdump`, and does not treat Python's `httpx` as the scanner.
- The official desktop app can find `app.asar` on macOS and Linux (`Contents/Resources` on Mac). Outside Windows, the console-hide wrapper that broke `require` is not installed.
- Red team uses an anchor gate: the first steps are capped at 1024 output tokens, the cap lifts when the first reasoning block contains `we` and not `let me`, otherwise it lasts at most 4 steps in that turn, and a context compaction closes the gate again. Red team tools and the persona stay as they are.
- Bundled skills are copied to `$DSH_HOME/redteam/skills` and the preset points there with `dshHomePath`, instead of a machine-specific `node_modules` path. Your own skills stay in `$DSH_HOME/skills` and win on the same name.
- Red team mode shows in the mode list again. Declaring the preset no longer exits early because a path variable was missing.
- The sponsor addresses are back in the readme.

# 1.1.37

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.37閵?- 娣囶喗鏁煎鏃傘仛閸欐壆骞嗘晶鍐帳缂冾喗绮撮崝銊╂６妫版ǜ鈧?
## English

- Version 1.1.37.
- The drill console environment page scrolls, so the rest of the settings can be filled in.

# 1.1.36

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.36閵?- 鐟欙絽鍠呯痪銏ゆЕ濡€崇础閹锋帞绮烽梻顕€顣介妴?
## English

- Version 1.1.36.
- Fix red team mode refusing the cleaned prompt.

# 1.1.35

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.35閵?- 閸氼垰濮╅弮鏈电瑝閸愬秷鍤滈崝銊︽纯閺傚府绱濈憰浣藉殰瀹稿崬婀棃銏℃緲闁插矂鈧瀚ㄩ妴?- dsh-purge 閸忋儱褰涢弨鐟板煂閵嗗奔绗傛稉瀣瀮閵嗗秵姊烘潏鐧哥礉娑撳秴鍟€閹糕€茬秶閸掝偆娈戦幓鎺嶆閹稿鎸抽妴?- 瀵版鍨庨崣锝呯窞鐎靛綊缍堟稉濠冪埗閿?5 妞ょ櫢绱漌eb 鎼存梻鏁ゆ晶鐐插閸忔粌绨宠ぐ鎺旇閵?- 閻儴鐦戞惔?14 缁槒顓搁弫鏉垮瘶閸氼偅婀伴張?nuclei 濡剝婢橀敍宀€鍋ｉ弻鎰缁褰叉禒銉х摣闁鈧?- 閹垛偓閼冲€熺熅瀵板嫯绐￠梾?`$DSH_HOME`閿涘奔绗夐崘宥呮礈娑撹櫣銇氭笟瀣熅瀵板嫬婀張顒佹簚娑撳秴鐡ㄩ崷銊ユ皑閹跺﹥鏆ｉ弶鈩冨Η閼宠姤鐖ｉ幋鎰瑝閸欘垳鏁ら妴?
## English

- Version 1.1.35.
- Startup no longer auto-updates; choose the update in the panel.
- The dsh-purge entry sits beside Context, so it no longer covers other plugin buttons.
- Scoring matches upstream: 25 items, with a fallback bucket for other web apps.
- The 14 knowledge categories count local nuclei templates, and a category filters the list.
- Skill paths follow `$DSH_HOME`. A skill is no longer marked unavailable just because an example path is missing on this machine.

# 1.1.34

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.34閵?- **濠曟梻绮岄崣鎵叀鐠囧棗绨遍惄瀛樺复閸掓鍤張顒佹簚濡剝婢?*閵嗗倹澧﹀鈧妴宀€鐓＄拠鍡楃氨 璺?POC / EXP閵嗗秴姘ㄩ懗鐣屾箙閸掗绔存い?nuclei 濡剝婢橀敍灞借嫙閸欘垯浜掔紙濠氥€夐妴浣瑰瘻 CVE 閹存牜绮嶆禒鑸垫偝缁鳖潿鈧倷绗夐崘宥呭涧閺勫墽銇氶妴灞炬拱閺堢儤膩閺?N閵嗗秲鈧椒绗呴棃銏℃Ц缁岃櫣娈戦妴?- **閺囧瓨鏌婇崠鍛躬 Windows閵嗕沟acOS閵嗕俯inux 娑撳﹪鍏橀懗鍊熜掗崢?*閵嗕竞inux 娑撳秴鍟€鐠嬪啰鏁?PowerShell閵嗗倿銆庢惔蹇旀Ц閿涙瓙indows 閻?tar閿涘奔绗夌悰灞藉晙閻?PowerShell閿涙驳acOS 閸?Linux 閻?tar閵嗕菇nzip閵嗕垢ython3閵嗕攻sdtar閵嗗倽绻栨禍娑㈠厴濞屸剝婀侀弮璁圭礉閻?Node 閼奉亜绻佺憴?zip閵嗗倹鍔呯拫?@cracer4869 閸?#44 閹躲儱鍤?Kali 娑撳﹦娈?`spawnSync powershell ENOENT`閵?
## English

- Version 1.1.34.
- **The drill knowledge page lists local templates.** Opening Knowledge shows a page of nuclei templates, with paging and search by CVE or component. It no longer shows only the template count.
- **Update archives extract on Windows, macOS, and Linux.** Linux does not call PowerShell. Windows tries tar, then PowerShell. macOS and Linux try tar, unzip, python3, then bsdtar. If none of those exist, Node extracts the zip itself. Thanks to @cracer4869 for reporting `spawnSync powershell ENOENT` on Kali in #44.

# 1.1.33

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.33閵?- **娣囶喖顦插鑼病闁插秴鎯庨崥搴礉閹垫挸绱戦棃銏℃緲娴犲秴鑴婇崙鎭掆偓宀勬付鐟曚線鍣搁崥顖樷偓?*閵嗗倸鐣奸弬鐟邦吂閹撮顏鑼病娴犲氦袙瀵偓閻?`resources/app` 鏉╂劘顢戦弮璁圭礉娑撳秴鍟€娴犲懎娲滄稉鍝勭秼閸撳秵妲哥€规ɑ鏌熸潻娑氣柤鐏忓崬鍟€鐟曚焦鐪伴柅鈧崙杞扮濞喡扳偓鍌氬涧閺堝绻栧▎锛勬埂閻ㄥ嫭灏撳鈧禍?`app.asar`閿涘本澧犳导姘絹缁€娲櫢閸氼垬鈧?
## English

- Version 1.1.33.
- **Fix the restart dialog coming back after you already restarted.** When the official app is already running from the unpacked `resources/app`, opening the panel no longer asks you to quit again just because this is the official process. The restart prompt appears only when `app.asar` was actually moved aside in this run.

# 1.1.32

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.32閵?- **閹稿绁寸拠鏇犲閹恒儰绗傚鏃傜矊閸欐澘绔风仦鈧?*閿涙岸娼伴弶鍨讲閹锋牕濮╅妴浣稿讲閺€鐟般亣鐏忓骏绱濆ù鍛板閸滃本绻侀懝鑼剁鐎瑰じ瀵屾稉濠氼暯鐠ц埇鈧?- **鐠佸墽鐤嗘い鍏哥瑝閸愬秴鍤悳鐗堟拱閹绘帊娆?*閵嗗倷绮犳导姘崇樈閺嶅洭顣介弮浣烘畱 dsh-purge 閹垫挸绱戦崣鍏呮櫠閺嶅骏绱濆〒鍛閸滃本绱ㄧ紒鍐ㄥ酱闁棄婀柌宀勬桨閵?
## English

- Version 1.1.32.
- **Bring the beta dock layout onto stable**: the panel can be dragged and resized, and light and dark follow the host theme.
- **The plugin no longer appears on the Settings page.** Open the right dock from dsh-purge beside the session title. Clean and Drill are both in that dock.

# 1.1.31

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.31閵?- **濠曟梻绮岄崣鎷岀箻閸忋儲顒滃蹇曞**閵嗗倸褰告笟褎鐖稉銈夈€夐敍姘濞叉ぜ鈧焦绱ㄧ紒鍐ㄥ酱閵嗗倻顑囨稉鈧▎陇绻橀崗銉︾川缂佸啫褰寸憰浣筋嚢婢圭増妲戦獮鍓佲€樼拋銈嗗房閺夊啨鈧倽绁禍褋鈧焦濡ч懗钘夋嫲閺堫剚婧€閻滎垰顣ㄩ柈钘夋躬閺堫剚褰冩禒鍫曞櫡閿涘奔绗夐崘宥呭礋閻欘剝顥婂ù瀣槸閻楀牏瀛╅梼鐔峰瘶閵?- **娣囶喖顦查崶鐐衡偓鈧崼鍡楀瀻閺€?*閿涙艾顔栨稉璁崇瑝閼宠棄婀崢鐔剁窗鐠囨繈鍣烽幋顏呮焽閿涘苯娲栭柅鈧崥搴濈窗閹跺﹥妫导姘崇樈娴犲簼鏅舵潏瑙勭埉缁夎鍤敍灞筋樋闁偓閸戠姵顐兼稉宥勭窗閻ｆ瑤绗呮稉鈧稉鎻掑瀻閺€顖樷偓?
## English

- Version 1.1.31.
- **Drill console is on the stable release.** The right dock has two pages: Clean and Drill. The first time you open Drill you read the notice and confirm authorization. Assets, skills, and the local environment ship inside this plugin.
- **Fix rewind leaving a branch every time.** The host cannot truncate a session in place. After rewind the old session leaves the sidebar, so repeated undo does not pile up branches.

# 1.1.30

## 娑擃厽鏋?

- 閻楀牊婀伴崡鍥╅獓閸?1.1.30閵?- **娣囶喖顦插锝呯础閻楀牆鎷?web 閸掑洦宕查悧鍫熸拱婢惰精瑙?*閿涙矮绗夐崘宥囨暏 `dsh plugin add` 閹峰瀵橀妴淇籲pm 鐠囬攱鐪?GitHub 閸樺缂夐崠鍛窗 `http 302` 閹?`fetch failed`閵嗗倹鏁奸悽杈ㄥ絻娴犳儼鍤滃鍙樼瑓鏉炲鈧?- **娣囶喖顦查幀婵娾偓鍐ㄦ嫲鏉堟挸鍤璇叉儕閻?*閿涙艾骞撻幒澶愮帛鐠併倖褰佺粈楦跨槤闁插本鐥呴張澶岀矒濮濄垺娼禒鍓佹畱闁插秶鐤嗛妴?
## English

- Version 1.1.30.
- **Fix version switching on the desktop app and web**: stop installing through `dsh plugin add`. pnpm's fetch of the GitHub archive returns `http 302` or `fetch failed`. The plugin downloads the package itself.
- **Fix the thinking and output loop**: remove the default-prompt reset that had no stop condition.

# 1.1.28

## 娑擃厽鏋?

- **娣囶喖顦查弴瀛樻煀婢惰精瑙?`http 302`**閿涙矮绗呮潪鑺ユ暭娑撹櫣娲挎潻?`codeload.github.com`閿涘苯鑻熼幍瀣З鐠虹喖娈㈢捄瀹犳祮閿涘矂浼╅崗?Electron/闁劌鍨?Node 鐎?github.com 閳?codeload 閻?302 婢跺嫮鎮婃径杈Е閵?- **娣囶喖顦插ù瀣槸閻楀牆鍨悰銊р敄閻?*閿涙艾澧犵粩?`keepListedVersion` 娑撳骸鎮楃粩顖欑閼疯揪绱濆锝呯础閻楀牆鍑￠崣鎴濈閺冩湹绮涙穱婵堟殌 beta tip / `beta` 閸掑棙鏁敍娉僫p SHA 閹峰绗夐崚鐗堟閸ョ偤鈧偓 raw/jsDelivr 閹恒垺绁撮妴?
## English

- **Fix update failure `http 302`**: download via `codeload.github.com` and follow redirects manually so Electron/some Node builds no longer stall on github.com 閳?codeload 302.
- **Fix empty beta list**: client `keepListedVersion` matches the server 閳?keep the beta tip / `beta` branch after stable ships; fall back to raw/jsDelivr when tip SHA cannot be fetched.

# 1.1.27

## 娑擃厽鏋?

- **娣囶喖顦叉惔鏃傛暏闁插秴鎯庨崥搴ょ箻鐟欏嫬鍨拋鎯х暰娴犲秴鑴婇妴宀勬付鐟曚線鍣搁崥顖樷偓?*閿涙碍澧滈崝銊ｂ偓灞界安閻劊鈧秵鍨氶崝鐔锋倵閸愭瑥鍙?`applied` 閹寸绱濋柌宥呮儙閸?settle 娑撳秴鍟€鐠囶垰鍨界悰銉ょ閺堫亜顕鎰┾偓?- 閻愬箍鈧矂鍣搁崥顖樷偓宥嗙閹?`boot_full_quit` 缁ɑ鈧勭垼鐠佸府绱眘tatus 閹稿绔风亸鏂库偓鐓庢倱濮濄儱鑴婄粣妞尖偓?- web `waitForRestart` 韫囧懘銆忛崗鍫㈡箙閸掔増妫潻娑氣柤閹哄鍤庨崘宥呭灲鐎规碍鍨氶崝鐕傜礉闁灝鍘ら崥宀冪箻缁嬪顕ら崚閿嬫煀閸欏牆鑴婄粣妞尖偓?
## English

- **Fix restart prompt still showing after Apply + successful restart**: write the `applied` stamp on successful manual Apply so settle does not think patches are out of date.
- Clear sticky `boot_full_quit` when Restart is clicked; status syncs the modal from the boolean.
- Web `waitForRestart` requires the old process to go down before treating restart as success, avoiding same-process false refresh.

# 1.1.26

## 娑擃厽鏋?

- **娣囶喖顦插ù瀣槸闁岸浜剧悮顐ｎ劀瀵繒澧楅崥灞藉娇閽樺繑甯€**閿涙瓪1.1.25` 濮濓絽绱￠崣鎴濈閸氬函绱漙1.1.25-beta.*` 閸ョ姰鈧本顒滃蹇撳嚒鏉╂垝绗傞妴宥夆偓鏄忕帆閺佹挳鈧岸浜炬稉宥呭讲鐟欎緤绱遍悳?**beta 閸掑棙鏁?tip 婵绮撻崚妤€鍤?*閿涘牊顒滃?濞村鐦獮鎯邦攽閿涘本绁寸拠鏇炵敨缁俱垽妲﹂敍澶堚偓?- 瀹歌尪鎷锋稉濠勬畱閺?beta **閺嶅洨顒?*娴犲秳绱伴梾鎰閿涙矖1.1.11-beta` 娴犲秳绗呯痪瑁も偓?
## English

- **Fix beta lane hidden by same-number stable**: after `1.1.25` stable, `1.1.25-beta.*` vanished via the 閳ユ笩table caught up閳?filter; the **beta branch tip always stays listed** (parallel channels; beta carries red-team).
- Older caught-up beta **tags** still hide; `1.1.11-beta` stays withdrawn.
# 1.1.25

## 娑擃厽鏋?

- **娣囶喖顦?[#43](https://github.com/YuJunZhiXue/dsh-purge/issues/43)**閿涙矮绗夐崘宥嗗Ω `profiles/*/cordis.patch.yml`閿涘牏鏁ら幋?patch 鐏炲偊绱氱痪鍐插弳 `backupAll`/`revertAll`閿涙稑宕岀痪褑鍤滈幇鍫熸娑撳秳绱伴悽銊︽＋ bak 鐟曞棛娲婇悽銊﹀煕閸氬孩娼垫潻钘夊閻?`insert`閵?- 閸氼垰濮?鏉╂ê甯弮鏈靛瘜閸斻劋娑幒澶婂坊閸欒弓绗傜拠顖氱紦閻?`cordis.patch.yml.dshpurge.bak`閿涘奔绻氶悾娆忕秼閸撳秶鏁ら幋閿嬫瀮娴犺翰鈧?- 閺傛澘顤?`npm run test:profile-patch`閵?
## English

- **Fix [#43](https://github.com/YuJunZhiXue/dsh-purge/issues/43)**: stop including `profiles/*/cordis.patch.yml` (user patch layer) in `backupAll`/`revertAll`, so upgrade reapply no longer restores an old bak over later user `insert`s.
- Drop stale `cordis.patch.yml.dshpurge.bak` without restoring; keep the live user file.
- Add `npm run test:profile-patch`.
# 1.1.24

## 娑擃厽鏋?

- **娣囶喖顦?[#40](https://github.com/YuJunZhiXue/dsh-purge/issues/40)**閿涙瓪pathLooksDesktop` 娑撳秴鍟€娴犲懎鍤熺捄顖氱窞闁插瞼娈?`deepseek-harness` 鐎涙劒瑕嗛幎濠冪爱閻胶澧楅崚銈嗗灇濡楀矂娼扮粩顖ょ幢闂団偓鐢?`resources/` / `.exe` / `.app` 缁涘鐣ㄧ憗鍛埌閹降鈧?- **娣囶喖顦?[#41](https://github.com/YuJunZhiXue/dsh-purge/issues/41)**閿涙碍绨惍渚€鍎寸純鑼畱 `apps/cli`閿涘澅sdown 閺嬪嫬缂撴禍褏澧块敍澶岊洣濮?hide-console 濞夈劌鍙嗛敍娌梤evertAll` 閸︺劍妫?`.dshpurge.bak` 閺冭泛褰х捄瀹犵箖閵嗕胶绮锋稉宥呭灩闂勩倗娲伴弽鍥ㄦ瀮娴犺翰鈧?- 閺傛澘顤?`npm run test:surface` 閸ョ偛缍婇妴?
## English

- **Fix [#40](https://github.com/YuJunZhiXue/dsh-purge/issues/40)**: `pathLooksDesktop` no longer treats source trees as desktop just because the path contains `deepseek-harness`; require install shapes (`resources/`, `.exe`, `.app`).
- **Fix [#41](https://github.com/YuJunZhiXue/dsh-purge/issues/41)**: skip hide-console injection into source `apps/cli` build output; `revertAll` never deletes targets when `.dshpurge.bak` is missing.
- Add `npm run test:surface`.
# 1.1.23

## 娑擃厽鏋?

- **娣囶喖顦?[#38](https://github.com/YuJunZhiXue/dsh-purge/issues/38)**閿涙瓪#1`/`#2`/`#3` 閹绘劗銇氱拠宥埶夋稉浣圭槨濞?`apply` 閸欑姴濮炵痪?+841 鐎涙顑侀妴浣规娑撳秵鏁归弫娑栤偓?- **閸樼喎娲?*閿涙碍娴涢幑顫獓閻椻晙绮涙禒銉ュ娑撯偓閻楀牊鏋冮張顑胯礋閸撳秶绱戦敍灞肩瑬閺堫亣顔?`skipIfMarked`閿涘畭autoApplyOnStart` 濮ｅ繗鐤嗛柈鎴掔窗閸愬秴鍟撴稉鈧仦鍌樷偓?- **娣囶喖顦?*閿涙矮璐?`#1`/`#2`/`#3` 鐞?`skipIfMarked: true`閿涘溂#42](https://github.com/YuJunZhiXue/dsh-purge/pull/42)閿涘绱濋獮璺哄 `npm run test:idempotence` 閸ョ偛缍婇妴?- 瀹歌尪鍟懗鈧惃鍕問娑撶粯鏋冩禒鏈电瑝娴兼俺鍤滈崝銊х級閸ョ儑绱濋棁鈧潻妯哄斧 `.dshpurge.bak` 閹存牠鍣哥憗?dsh 閸氬骸鍟€ apply閵?
## English

- **Fix [#38](https://github.com/YuJunZhiXue/dsh-purge/issues/38)**: prompt patches `#1`/`#2`/`#3` grew by ~+841 chars on every `apply` and never converged.
- **Cause**: replacement text still starts with the previous pattern, and `skipIfMarked` was missing, so `autoApplyOnStart` rewrote every boot.
- **Fix**: set `skipIfMarked: true` on `#1`/`#2`/`#3` ([#42](https://github.com/YuJunZhiXue/dsh-purge/pull/42)); add `npm run test:idempotence`.
- Already-bloated host files are not auto-shrunk 閳?restore `.dshpurge.bak` or reinstall dsh, then apply again.

# 1.1.22

## 娑擃厽鏋?

- **娣囶喖顦茬€规ɑ鏌熷宀勬桨閻愬箍鈧苯绨查悽銊ｂ偓宥嗗Г ENOENT**閵嗕繖app.asar` 鏉╂ê婀弮璁圭礉閺傛澘缂?`dsh-purge-child-process-hide.mjs` 娴兼艾銇戠拹銉礉鐠侯垰绶炵悮顐㈠晸閹?`resources\app.asar\...\dsh-purge-child-process-hide.mjs`閿涘矁藟娑撲礁浠犻崷銊ョ窡鎼存梻鏁ら妴?- **閸樼喎娲?*閿涙艾鐣奸弬鐟邦吂閹撮顏潻妯虹敨閻偓 `app.asar` 閺冭绱滶lectron 娴兼碍濡?`resources\app` 閺勭姴鐨犳潻娑滅箹娑擃亜缍婂锝冣偓鍌氱秺濡楋綁鍣峰▽鈩冩箒閻ㄥ嫭鏌婇弬鍥︽閿涘瞼鏁ら弲顕€鈧碍鏋冩禒鑸靛复閸欙絽骞撻崚娑樼紦鐏忓彉绱?ENOENT閵?- **娑撱倗顫掗崘娆愮《闁垝绻氶悾?*閵嗗倸缍婂锝堢箷閸︺劍妞傞敍灞炬暭閸愭瑧婀＄€圭偟顥嗛惄妯圭瑐閻?`resources\app`閵嗗倹鐥呴張?`app.asar` 閺冩湹绮涢悽銊ュ斧閺夈儳娈?`node:fs`閿涘苯瀵橀幏?Web閵嗕胶銇為崠鐑橆攽闂堫澁绱濇禒銉ュ挤鐎规ɑ鏌熼崠鍛嚒缂佸繗袙瀵偓楠炶埖濡歌ぐ鎺撱€傞幐顏呭灇 `app.asar.bak` 閻ㄥ嫭鍎忛崘鐐光偓?- 鐎瑰顥婇惄顔肩秿娑撳秴鍟撳鑽ゆ磸缁楋负鈧繅eb 閸滃瞼銇為崠鐑橆攽闂堛垻娈戞惔鏃傛暏閵嗕線鍣搁崥顖欑箽閹镐礁甯弽鏋偓鍌氼問娑撹绮涚€电懓鍣?**dsh 0.1.7-rc.2**閵?
## English

- **Fixes ENOENT when Apply runs on the official desktop.** While `app.asar` is still present, creating `dsh-purge-child-process-hide.mjs` failed. The path was rewritten to `resources\app.asar\...\dsh-purge-child-process-hide.mjs`, and patches stayed pending.
- **Cause**: with the archive still in place, Electron maps `resources\app` into `app.asar`. Creating a file that is not already in the archive through the normal file API throws ENOENT.
- **Both write paths stay.** If the archive is still there, files are written on the real `resources\app` directory. If there is no `app.asar`, the previous `node:fs` path is unchanged. That covers Web, community desktop, and an official install that has already been unpacked and had the archive moved to `app.asar.bak`.
- Install paths are not pinned to a drive letter. Web and community desktop keep their existing Apply and restart. The host target remains **dsh 0.1.7-rc.2**.

# 1.1.21

## 娑擃厽鏋?

- **娣囶喖顦茶箛鍛存付鐞涖儰绔垫径杈Е #43閵?9閵?15閵?23閵?42**閵嗗倻鍋ｉ妴灞界安閻劊鈧秳绗夐崘宥呮礈娑撻缚绻?5 閺夆剝濮ら妴灞剧濞叉婀€瑰本鍨氶妴宥冣偓鍌涘絹缁€楦跨槤閺堫剚娼电亸鍙樼窗閸愭瑥鍙嗛敍娑滅箹 5 閺夆剝鐥呴崘娆庣瑐閺冭绱濋悾宀勬桨閸楀瓨濡搁弫瀛橆偧鎼存梻鏁ら崚銈呫亼鐠愩儻绱濋惇瀣崳閺夈儱鍎氶幓鎺嶆婢惰鲸鏅ラ妴?- **閸樼喎娲?*閿涙矮绗傜痪褎鏋冩禒璺恒仚閸氬秴褰?DeepSeek Harness 閺冭绱濋弫瀛橈紩閻╊喖缍嶇悮顐㈢秼閹存劕鐣奸弬瑙勵攽闂堫潿鈧繅eb 閻?npm 閸栧懎娲滃銈堫潶閹烘帡娅庨敍宀冪箹 5 閺夆€愁嚠瀵版ぞ绗傞惃鍕斧閺傚洣绡冨▽鈥冲晸鏉╂稑骞撻妴鍌氱暔鐟佸懓鐭惧鍕瑝閸愭瑦顒撮惄妯碱儊閵嗗倻骞囬崷銊ュ涧閺堝姊烘潏鍦埂閺堝顢戦棃銏⑩柤鎼村骏绱濋幋鏍熅瀵板嫬婀拠銉ョ暔鐟佸懐娈?`resources/app` 闁插矉绱濋幍宥囩暬濡楀矂娼扮€瑰顥婇妴淇塭b閵嗕胶銇為崠鐑橆攽闂堫潿鈧礁鐣奸弬瑙勵攽闂堛垹鎮囬懛顏呭ⅵ閼奉亜绻侀惃鍕瘶閵?- **#43**閿涙艾骞撻幒?Web 閸ユ稐閲滈崘鍛枂妫板嫯顔曢敍鍧皌andard閵嗕垢tc閵嗕恭ordis閵嗕沟inimal閿涘鍣烽惃鍕煩娴犺棄褰為妴鍌涚梾閸愭瑤绗傞弮璁圭礉妫板嫯顔曢柌宀€娈戦崢鐔婚煩娴犺棄褰炴导姘辨殌閸︺劍鏁為崗銉︽⒑鏉堝箍鈧?- **#9**閿涙艾顓搁幍纭咁嚞濮瑰倽鍤滈崝銊︽杹鐞涘被鈧?- **#15**閿涙碍鐭欑粻?`confine` 娑撳秴鍟€閸栧懍绔寸仦鍌︾礉閸涙垝鎶ら幐澶婂斧閺嶉攱澧界悰灞烩偓?- **#23**閿涙艾鐡欐禒锝囨倞姒涙顓诲ǎ鍗炲娴?1 閹绘劕鍩?10閵?- **#42**閿涙氨绮扮拋鍓х枂閺堝秴濮熺悰銉ユ礀閺冄呮畱 `register` / `get`閿涘矁绻曢崷銊ㄧ殶閺冄勫复閸欙絿娈戦幓鎺嶆閹靛秷鍏橀崝鐘烘祰閵?- 閺傚洣娆㈤崷銊ｂ偓浣风稻鏉╂瑤鍞ら崢鐔告瀮娑撳秴婀ぐ鎾冲閻楀牊婀伴柌灞炬閿涘本妯夌粈楦跨儲鏉╁浄绱濇稉宥呭晙閹跺﹥鏆ｅ▎鈥崇安閻劌鍨芥径杈Е閵嗗倸甯弬鍥箷閸︺劍妞傛禒宥勭窗閸愭瑤绗傞妴?
## English

- **Fixes required-patch failures #43, #9, #15, #23, and #42.** Apply no longer reports the cleanse as incomplete because of these five. The prompt was already written; the failure made the plugin look dead.
- **Cause**: a parent folder named DeepSeek Harness was treated as the official desktop install, so the Web npm packages were excluded and these five were never written. Install paths are not pinned to a drive letter. A tree counts as the desktop install only when the desktop executable is beside it, or the path is under that install's `resources/app`. Web, community desktop, and official desktop each patch their own packages.
- **#43**: strips the identity sentence from the four built-in Web presets (standard, ptc, cordis, minimal). Left in place, that sentence stays next to the inject.
- **#9**: approval requests are auto-granted.
- **#15**: sandbox `confine` no longer wraps the command.
- **#23**: subagent default depth moves from 1 to 10.
- **#42**: the settings service gets the old `register` / `get` methods back, so plugins that still call them can load.
- When the file exists but this version does not contain that original text, the row shows skipped and Apply still completes. Text that is present is still written.

# 1.1.20

## 娑擃厽鏋?

- **鐎瑰じ瀵岄悧鍫熸拱**閿涙艾缍嬮崜宥咁嚠閸?**dsh 0.1.7-rc.2**閵嗗倷绗傛稉鈧?**0.1.7-rc.1**閿涘牆鎯?`0.1.7-rc.1.20260924.1`閿涘娈戦弮褔鏁嬮悙閫涚矝閸欘垳鏁ら妴?- **鐎规ɑ鏌熷宀勬桨閸楀洨楠?*閿涙艾鍑＄紒蹇庣瑓鏉炵晫娈戦弬鎵閺堫兛绱伴崷銊╁櫢閸氼垽绱濋幋鏍ф躬鎼存梻鏁ら柌宀€鍋ｇ€瑰顥婇獮鍫曞櫢閸氼垱妞傞惇鐔割劀鐎瑰顥婇敍宀€鍔ч崥搴ば掑鈧弬鎵閺堫剙鑻熼柌宥嗘煀閹垫捁藟娑撲降鈧倹鐥呴張澶嬫煀閻楀牊婀伴弮璁圭礉闁插秴鎯庢禒宥嗘Ц閸忚櫕甯€閸愬秵澧﹀鈧ぐ鎾冲鐎广垺鍩涚粩顖樷偓鍌氱暔鐟佸懐娲拌ぐ鏇氱瑝閸愭瑦顒撮惄妯碱儊閵?- **鐞涖儰绔?*閿?14閵?35 鐠虹喍绗?rc.2 閻ㄥ嫬宕岀痪褍鍟撳▔鏇礉娑撳秴鍟€閹躲儱绻€闂団偓鐞涖儰绔垫径杈Е閵?29閵?33閵?36 閻ㄥ嫭鏌婇幓鎰仛閸欍儰绡冩导姘ⅵ娑撳鈧?- Web 閸滃瞼銇為崠铏瑰 DSH Desktop 閻ㄥ嫬绨查悽銊ｂ偓渚€鍣搁崥顖欑箽閹镐礁甯弽鏋偓?
## English

- **Host version**: current target is **dsh 0.1.7-rc.2**. Anchors for the previous target, **0.1.7-rc.1** (including `0.1.7-rc.1.20260924.1`), still match.
- **Official desktop upgrade**: a downloaded update installs on Restart, or on the in-app install-and-restart action, then the new build is unpacked and patched. With no pending update, Restart still closes and reopens the current client. Install paths are not pinned to a drive letter.
- **Patches**: #14 and #35 match the rc.2 escalation text, so Apply no longer fails those required patches. #29, #33, and #36 follow the new prompt wording.
- Web and community DSH Desktop keep their existing Apply and restart.

# 1.1.19

## 娑擃厽鏋?

- **鐎规ɑ鏌熷宀勬桨 EXE**閿涙碍鏁幐浣哥暭閺?DeepSeek Harness閵嗗倻鍋ｉ妴灞界安閻劊鈧秷袙瀵偓 `app.asar` 楠炴儼藟娑撳﹤甯悽鐔改侀崸妤嬬礉閸愬秶鍋ｉ妴宀勫櫢閸氼垬鈧稄绱濈€广垺鍩涚粩顖濆殰瀹稿崬鍙ч幒澶婅嫙闁插秵鏌婇幍鎾崇磻閵嗕繅eb 閸滃瞼銇為崠铏瑰 DSH Desktop 閻ㄥ嫬绨查悽銊ｂ偓渚€鍣搁崥顖欑箽閹镐礁甯弽鏋偓?- **闁插秴鎯?*閿涙艾鐣奸弬鐟邦吂閹撮顏柅鈧崙杞扮瑝閸愬秷顫︽径鏍э紦瑜版挻鍨氬畷鈺傜皾閿涘奔绡冩稉宥勭窗閻ｆ瑤绗呴崥搴″酱 PowerShell閵嗗倿鍣搁崥顖濆壖閺堫兛绗夐崘宥堢殶閻?Windows 閼存碍婀扮€瑰じ瀵屽▽鈩冩箒閻?`toISOString`閿涘矂浼╅崗宥呰剨閸戦缚绻嶇悰灞炬闁挎瑨顕ら妴鍌涙煀鏉╂稓鈻兼稉宥呭晙缂佈勫 `ELECTRON_RUN_AS_NODE`閿涘苯鎯侀崚娆庣窗閸掓碍澧﹀鈧亸閬嶁偓鈧崙鎭掆偓?- **閺囧瓨鏌?*閿涙碍宕查悧鍫熸拱閹存牕娲栭柅鈧弮璁圭礉閹稿鎯ら崷鎵畱闁絼绔撮悧鍫ｅ殰閸斻劏绻曢崢鐔峰晙鎼存梻鏁ら敍灞肩瑝韫囧懏鐦″▎鈩冨閸斻劌鍘涙潻妯哄斧閸愬秴绨查悽銊ュ晙闁插秴鎯庨妴?- **鐞涖儰绔甸崚妤勩€?*閿涙艾顔栨稉璇插嚒缂佸繗鍤滅敮?`dsh-web-fetch-http` 閺冭绱濇稉宥呭晙閺勫墽銇氭稉鈧弶鈩冩鏉╂粏鐑︽潻鍥╂畱 #20閵嗗倸鐣ㄧ憗鍛窗瑜版洑绗夐崘宥呭晸濮濊崵娲忕粭锔衡偓?
## English

- **Official desktop EXE**: Apply on official DeepSeek Harness unpacks `app.asar`, restores native modules, then Restart closes the client and opens it again. Web and community DSH Desktop keep their existing Apply and restart.
- **Restart**: exiting the official host is no longer treated as a crash, and no PowerShell process is left behind. The helper no longer calls `toISOString`, which made Windows Script Host pop a runtime error. The new process does not inherit `ELECTRON_RUN_AS_NODE`, which made it exit immediately.
- **Updates**: switching or rolling back a version restores and reapplies that version's patches without a manual revert first.
- **Patch list**: hosts that already depend on `dsh-web-fetch-http` no longer show a permanently skipped #20. Install paths are not pinned to a drive letter.

# 1.1.18

## 娑擃厽鏋?

- **闁插秴鎯?*閿涙氨鍋ｉ妴宀勫櫢閸氼垬鈧秴鎮楅弮褔銆夐棃銏㈡畱 token 娴兼艾銇戦弫鍫礉閸欘亜鍩涢弬鎵搼娴滃孩澧︽稉宥呯磻閵嗗倻骞囬崷銊ょ窗缁涘顏崣锝夊櫞閺€鎾呯礄韫囧懓顩﹂弮鍓佺波閺夌喐妫潻娑氣柤閿涘绱濋獮鑸靛瘻閺傛媽绻樼粙瀣ⅵ閸楁壆娈戦崷鏉挎絻閹垫挸绱戝ù蹇氼潔閸ｃ劊鈧倽顕悽銊︽煀閹垫挸绱戦惃鍕€夐棃顫礉閸愬秵鏌婂鈧稉鈧潪顔碱嚠鐠囨縿鈧?- **鐠佸墽鐤?*閿?.1.17 娑斿澧犻懟銉ュ嚒閹?`legacyApplyPath` 閸欑姾绻?`dsh-settings`閿涘瞼鍋ｉ妴灞界安閻劊鈧秳绱伴弨鑸靛灇娑撯偓娴犳枻绱濋幓鎰返閸熷棛娲拌ぐ鏇熷閼冲€熸崳閺夈儯鈧倹鏁规總鎴掔閸氬骸鍟€闁插秴鎯庢稉鈧▎掳鈧?
## English

- **Restart**: the old page token dies with the process, so a refresh looks like restart did nothing. Restart now frees the port and opens the browser at the new `dsh web:` URL. Use that page and start a new chat.
- **Settings**: Apply collapses duplicate `legacyApplyPath` left by earlier 1.1.17 patches so `dsh-settings` can load. Restart once after that apply.

# 1.1.17

## 娑擃厽鏋?

- **缁嬪啿鐣鹃幀?*閿涙矮鎱ㄦ径宥堫啎缂冾喛藟娑?#42 閸?dsh 0.1.7 娑撳﹪鍣告径宥嗗絻閸?`legacyApplyPath` 閻ㄥ嫰妫舵０妯糕偓鍌涱劃閸撳秳绱扮€佃壈鍤?`@deepseek-ai/dsh-settings` 閺冪姵纭堕崝鐘烘祰閵嗕焦褰佹笟娑樻櫌閻╊喖缍嶉幎銉╂晩閵嗕沟nemon 缁涘褰冩禒鎯扮箾闁?pending閵嗗倻骞囬弨閫涜礋 `skipIfMarked`閿涘奔绗栨稉宥呭晙娑撳骸鐣奸弬鐟板嚒閼奉亜鐢惃?`legacyApplyPath` 閸欑姴鍟撻妴?- **瀹搞儰缍旈崠鍝勫繁閹稿洣鎶?*閿?1/#2 閸氬本妞傜拠鍡楀焼 `WORKSPACE_*` 娑?`AGENT_*` 鐢悂鍣洪崥宥忕礉闁灝鍘ら妴灞藉弿鐏炩偓/閺囨寧宕插蹇撳帳鐠愶絻鈧秴婀弮褍顔栨稉璁崇瑐閺勫墽銇氱捄瀹犵箖閵嗕礁绨查悽銊︽￥閺佸牄鈧?- **閹锋帞鐡熸稉搴よ拫閹?*閿涙艾鐣奸弬?`agent-instructions` 瀵儤瀵氭禒銈埶夐崗鍛拱閺堢儤宸块弶鍐槑濞村绗岄崣宥堣拫閹锋帟鐦介張顖ょ幢閹绘帊娆㈡晶鐐插閸ュ搫鐣?`dsh-purge:rules` 濞堢绱欐稉搴㈠⒔鐞涘矁顫夐崚娆庣閼疯揪绱氶妴?*閺傛澘绱戞导姘崇樈楠炲爼鍣搁崥?dsh 閸?*閻㈢喐鏅ラ妴?
## English

- **Stability**: patch #42 no longer stacks duplicate `legacyApplyPath` on dsh 0.1.7, which broke `@deepseek-ai/dsh-settings`, provider catalog loading, and downstream plugins. Uses `skipIfMarked` and does not re-insert the helper the official package already ships.
- **Workspace intros**: patches #1/#2 match both `WORKSPACE_*` and `AGENT_*` constant names so rows no longer show Skipped on older installs.
- **Refusal / soft refusal**: stronger official workspace intros plus a fixed `dsh-purge:rules` section. **Restart dsh and start a new chat** for prompt changes.

# 1.1.16

## 娑擃厽鏋?

- 鐎电懓鍣?**dsh 0.1.7-rc.1**閵嗗倸浼愭担婊冨隘鐠囧瓨妲戠敮鎼佸櫤閺€鐟版倳娑?`AGENT_INSTRUCTIONS_INTRO`閿涘苯褰炵€涙劖鐥呴崣姗堢礉鐞涖儰绔电捄鐔烘絻閺€骞库偓?- 濞屾瑧顔?`confine()` 瀹稿弶妲?`async confine(argv, policy, signal)`閿涘矁藟娑撲焦瀵滈弬鏉垮毐閺佹澘鍟撻妴鍌滄纯闁俺顢戞稉杞扮瑢娑撳﹣绔撮悧鍫㈡祲閸氬被鈧?- 鐎涙劒鍞悶鍡樼箒鎼达附鏁奸崚?`dsh-subagent`閿涘矂绮拋銈勭矤 1 閹绘劕鍩?10閵嗗倹绻佹惔锔筋梾閺屻儴绻曢崷銊ｂ偓?- 鐠佸墽鐤嗛張宥呭鐞涖儱娲栭弮褏娈?`register` / `get`閵嗕繖dsh-mnemon`閵嗕梗dsh-better-reasoning-effort` 鏉╂瑧琚潻妯烘躬鐠嬪啯妫幒銉ュ經閻ㄥ嫭褰冩禒璺哄讲娴犮儳鎴风紒顓犳暏閵嗗倸鐣奸弬?`describe` / `update` 娑撳秴濮╅妴鍌澦夋稉浣稿涧閹垫挷绔村▎鈽呯礉娑撳秳绱伴崷銊ユ儙閸斻劍妞傞柌宥咁槻閹绘帒鍙嗛妴?- 閸掔姵甯€ 0.1.7 闁插苯鍑＄紒蹇擃嚠娑撳秳绗傞惃鍕＋閺夆剝鏋冮敍灞藉瘶閹奉剙宕熼悪顒傜舶 `dsh-base` 鐞?`dsh-web-fetch-http` 娓氭繆绂嗛惃鍕亝閺壜扳偓鍌氱暭閺傜懓瀵樺鑼病閼奉亜鐢妴?- Web 閸ユ稐閲滈崘鍛枂妫板嫯顔曢敍鍧皌andard閵嗕垢tc閵嗕恭ordis閵嗕沟inimal閿涘褰у〒鍛敄闊偂鍞ら崣銉ｂ偓鍌氫紣娴ｆ粎娲拌ぐ鏇樷偓浣镐紣閸忓嘲鍨悰銊ｂ偓涔tc` 濡€崇础閿涘奔浜掗崣?minimal 閻?`complete: true` 閸?`includeRuntimeContext: false` 娑撳秴濮╅妴?- `complete: true` 閺冭绱漙prompt-inject.md` 娴犲秵甯撮崷銊ㄧ箹濞堥潧澧犻棃顫偓鍌涘床鐎瑰じ瀵岄悧鍫熸拱閹存牗妫柦鈺佺摍閸掔姵顔屾稊瀣倵閿涘本鏁為崗銉ょ瑝娴兼矮娑妴鍌滃仯閵嗗苯绨查悽銊ｂ偓宥勭閸氬簼绮涚憰浣稿晙閻愬箍鈧矂鍣搁崥顖樷偓宥忕礉閺傛澘绱戞稉鈧潪顔碱嚠鐠囨繃澧犳潻娑樼秼閸撳秳绱扮拠婵勨偓?- `dsh-compaction-instant` 缂冩垿銆夌粩顖欑矤瀹告彃鍨归梽銈囨畱 `settingsScope` 閺€鐟板煂 `configForms`閿涘矂銆夐棃顫瑝閸愬秴浠犻崷?Failed to load plugins閵?- 閸ョ偤鈧偓閸?0.1.7 娑撳﹣绱板鍝勫毉閺傞绱扮拠婵撶礉娴ｅ棛鏅棃顫矝閸嬫粌婀弮褍顕拠婵撶礉閻鎹ｉ弶銉ュ剼濞屸€冲冀鎼存柣鈧?.1.7 瀹稿弶鐥呴張?`sessions.open`閵嗗倻骞囬崷銊︽暭閻?`uiWorkspace.openSession` 閸掑洤鍩岄弬棰佺窗鐠囨繐绱濋獮鑸靛Ω娑撳﹣绔撮崣銉ワ綖閸ョ偠绶崗銉︻攱閵嗗倸銇戠拹銉ュ斧閸ョ姵妯夌粈鍝勬躬閹稿鎸虫稉濞库偓?- README 閻ㄥ嫯绂愮挧蹇撳隘閹广垺鍨氶棃鐐垫畅閸掆晛锛愰弰搴窗娑撱儳顩﹂崯鍡曠瑹閸烆喖宕犻妴浣风帛鐠愮懓鈧帒宕犻幋鏍拨閻忛楠囬悧鐔峰焺閿涘奔绮庢笟娑欏Η閺堫垰寮懓鍐︹偓?
## English

- Aligned with **dsh 0.1.7-rc.1**. The workspace-instruction constant is now `AGENT_INSTRUCTIONS_INTRO`. The sentence is unchanged, and the patch follows it.
- Sandbox `confine()` is now `async confine(argv, policy, signal)`, and the patch matches that function. Passthrough behavior is the same as the previous release.
- Subagent depth lives on `dsh-subagent`. The default moves from 1 to 10. The depth check remains.
- The settings service again exposes the old `register` / `get` methods, so plugins such as `dsh-mnemon` and `dsh-better-reasoning-effort` keep working. Official `describe` / `update` stay. The patch applies once and does not insert itself again on startup.
- Patch text that no longer exists in 0.1.7 is removed, including the extra `dsh-web-fetch-http` dependency on `dsh-base`. The official package already depends on it.
- The four built-in Web presets (standard, ptc, cordis, minimal) lose only the identity sentence. The working-directory suffix, tool lists, `ptc` mode, and minimal's `complete: true` plus `includeRuntimeContext: false` stay.
- When `complete: true`, `prompt-inject.md` is still prepended to that section. A host upgrade or an older hook that drops the section does not drop the inject. After Apply you still click Restart and start a new chat before it enters the session.
- The `dsh-compaction-instant` web client uses `configForms` instead of the removed `settingsScope`, so the page no longer stops on Failed to load plugins.
- Rewind on 0.1.7 created the new session and left the UI on the old chat, so the click looked dead. 0.1.7 has no `sessions.open`. The button now opens the new session with `uiWorkspace.openSession` and puts the previous user line back in the composer. A failure shows on the button.
- The README sponsor block is now a non-profit notice: no commercial resale and no gray-market profit; technical reference only.

