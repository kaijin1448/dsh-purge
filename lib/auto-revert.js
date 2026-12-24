/**
 * autoRevertOnMissing 的真实还原动作。
 *
 * 旧实现只调用 resetApplyState：删戳、写 tombstone，却把补丁文件和旧 asar 留在盘上。
 * 这里在写 tombstone 之后真正做两件事：
 *   1) core.revertAll(aiBase)：把目标文件恢复为官方基线（必要时走 .dshpurge.bak）；
 *   2) 桌面端若处于解包态，把 app.asar.bak 换回 app.asar，下一次启动直接读官方封包。
 * 任一步不完整都回报 ok:false，不再用“已还原”掩盖半套状态。
 */
import * as coreApi from "./core.js";
import * as stateResetApi from "./state-reset.js";
import { restoreOfficialArchiveFromBackup as restoreArchiveApi } from "./sealed-restore.js";

/**
 * 已经打过补丁的宿主上，是否出现“必需补丁不再 applied”。
 * 可选补丁/不适用项允许缺失；只要有一个非可选必需项 pending/drifted/missing 就算。
 */
export function hasMissingRequiredPatch(status, {
  patches = coreApi.ALL_PATCHES,
  applies = coreApi.patchAppliesHere,
} = {}) {
  if (!status || typeof status !== "object") return false;
  for (const patch of patches) {
    if (patch.optional === true || !applies(patch)) continue;
    const state = status[patch.id];
    if (state === "na") continue;
    if (state !== "applied" && state !== "already") return true;
  }
  return false;
}

export async function autoRevertToCleanOfficial({
  home,
  surface = "desktop",
  exe = "",
  reason = "settle.autoRevertOnMissing",
  touchPanel = false,
  deps = {},
} = {}) {
  const core = deps.core || coreApi;
  const stateReset = deps.stateReset || stateResetApi;
  const restoreArchive = deps.restoreArchive || restoreArchiveApi;
  const findAiBase = deps.findAiBase || (() => core.findAiBase());
  const reset = stateReset.resetApplyState(home, { asarRestored: false, reason, touchPanel });
  const detail = {
    files: 0,
    skipped: 0,
    poisoned: 0,
    fileErrors: [...(reset?.errors || [])],
    archiveRestored: false,
    archiveAlreadySealed: false,
    archiveError: "",
  };
  let aiBase = "";
  try { aiBase = findAiBase() || ""; } catch { /* ignore */ }
  if (aiBase) {
    try {
      const files = await core.revertAll(aiBase);
      detail.files = files.reverted?.length || 0;
      detail.skipped = files.skipped?.length || 0;
      detail.poisoned = files.poisoned?.length || 0;
      for (const item of files.errors || []) detail.fileErrors.push(String(item));
    } catch (e) {
      detail.fileErrors.push(String(e?.message || e));
    }
  }
  if (surface === "desktop") {
    try {
      const archive = await restoreArchive({ aiBase, exe });
      detail.archiveRestored = archive?.restored === true;
      detail.archiveAlreadySealed = archive?.alreadySealed === true;
      if (!archive?.ok) detail.archiveError = String(archive?.error || "官方 asar 复原失败");
    } catch (e) {
      detail.archiveError = String(e?.message || e);
    }
  }
  const archiveClean = surface !== "desktop" || detail.archiveRestored || detail.archiveAlreadySealed;
  let markerError = "";
  if (archiveClean) {
    try {
      const marked = stateReset.writeRevertedMarker(home, {
        asarRestored: detail.archiveRestored || detail.archiveAlreadySealed,
        reason,
      });
      if (!marked?.ok) markerError = String(marked?.error || "还原标记写入失败");
    } catch (e) {
      markerError = String(e?.message || e);
    }
  }
  if (markerError) detail.fileErrors.push(markerError);
  const ok = detail.fileErrors.length === 0 && archiveClean;
  return { ok, reset, detail, aiBase };
}
