/**
 * dsh-purge — 设置页面板的宿主半侧路由。
 *
 * 【为什么单开一个模块】
 *   `lib/index.js` 里的路由是内联 handler，没法单测。这里把「读快照 / 写开关」
 *   抽成依赖注入的纯函数，测试用假 deps 就能覆盖 200 / 400 / 405 / 500
 *   四条路径，不必起宿主。
 *
 * 【为什么是 GET + POST】
 *   GET 给面板渲染；POST 写三个开关。动作（检查更新等）仍走既有
 *   `/dsh-purge/update`，这里不复制第二套动作语义。
 *
 * 【安全边界】
 *   路由由 `index.js` 包在 allowPluginRequest 里（只收同源 + application/json）；
 *   本模块只额外限制请求体大小。
 *
 * @module dsh-purge/panel-route
 */

import { FLAG_KEYS, PANEL_FLAGS } from "./panel-settings.js";
import { listBackups, restoreFromBackup } from "./config-backup.js";

/** 面板路由；客户端 bundle 里写同一个字面量。 */
export const PANEL_PATH = "/dsh-purge/panel";

/** 一次最多三个布尔值，2 KiB 足够宽松。 */
const MAX_BODY_BYTES = 2 * 1024;

/**
 * @param {import("node:http").ServerResponse} response
 * @param {number} status
 * @param {unknown} value
 */
export function sendJson(response, status, value) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(body);
}

/**
 * 读取 JSON 请求体，超限直接拒绝。
 *
 * @param {import("node:http").IncomingMessage} request
 * @returns {Promise<any>}
 */
export function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("body too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch (e) {
        reject(new Error("invalid JSON: " + (e?.message || e)));
      }
    });
    request.on("error", reject);
  });
}

/**
 * 把 index.js 的服务与配置接到面板 handler 上。
 *
 * 抽出来的理由：`index.js` 里注册的是内联 handler，测不到；这里用依赖注入，
 * 测试可以直接喂真实的 core / updater 验证快照字段，也能喂假对象验错误路径。
 *
 * @param {{
 *   core: any,
 *   updater: any,
 *   hostctl: any,
 *   cfg: Record<string, any>,
 *   panelSettings: any,
 *   purgeLog?: (event: string, data?: any) => void,
 * }} deps
 * @returns {{ snapshot: () => Promise<object>, saveFlags: (patch: Record<string, boolean>) => Record<string, boolean> }}
 */
export function createPurgePanelDeps({ core, updater, hostctl, cfg, panelSettings, purgeLog }) {
  return {
    snapshot: async () => {
      const home = core.findDshHome();
      const saved = panelSettings.readPanelSettings(home);
      const flags = {
        autoUpdateOnStart: cfg.autoUpdateOnStart === true,
        autoApplyOnStart: cfg.autoApplyOnStart === true,
        autoRevertOnMissing: cfg.autoRevertOnMissing === true,
        ...saved,
      };
      let state = {};
      let stateError = "";
      try {
        state = await core.gatherState();
      } catch (e) {
        stateError = String(e?.message || e);
      }
      const hostSealed = Boolean(state.asar_still_sealed);
      const applied = state.ai_base && !hostSealed ? (state.display_applied ?? state.patches_applied ?? 0) : 0;
      return {
        version: updater.localVersion(),
        surface: state.surface || hostctl.currentSurface(),
        dsh_home: home || "",
        plugin_root: typeof updater.pluginRoot === "function" ? updater.pluginRoot() : "",
        asar_sealed: hostSealed,
        missing_ai_base: state.ai_base ? "" : core.missingAiBaseMessage(),
        override_status: state.override_status || "",
        patches: hostSealed
          // 官方封包在位时运行的是原版 asar；此时磁盘上残留的解包目录即使被
          // findAiBase 扫到，也不是生效中的宿主，不能再把旧文件算成 pending。
          ? { applied: 0, pending: 0, skipped: 0, drifted: 0, total: 0 }
          : {
            applied,
            pending: state.display_pending ?? state.patches_pending ?? 0,
            // 分母里有些行是「本宿主不适用」的（web 面专用、别的预设、没装的插件）；
            // drifted 是目标文件在但官方原文锚点已变化，必须单独展示，不能藏起来。
            skipped: state.display_skipped ?? state.patches_skipped ?? 0,
            drifted: state.display_drifted ?? state.patches_drifted ?? 0,
            total: state.ai_base ? (state.display_total ?? state.patches_total ?? 0) : 0,
          },
        update: typeof updater.lastUpdateResult === "function" ? updater.lastUpdateResult() : null,
        // 宿主解包状态：面板据它决定「解包并注入 / 还原」两个动作是否可点。
        host: {
          unpacked: Boolean(state.ai_base) && !hostSealed,
          sealed: hostSealed,
          backup: Boolean(state.has_backup),
          patches_lost: Boolean(state.patches_lost),
        },
        flags,
        flagsSource: Object.keys(saved).length ? "panel" : "config",
        // 卸载备份：面板据此渲染「恢复注入 / 恢复设置」按钮；没有备份就是空数组。
        backups: listBackups(home).slice(0, 5),
        stateError,
      };
    },
    saveFlags: (patch) => {
      const home = core.findDshHome();
      if (!home) throw new Error("DSH_HOME 未定位，开关没有落盘");
      const next = panelSettings.writePanelSettings(home, patch);
      Object.assign(cfg, patch);
      if (typeof purgeLog === "function") purgeLog("panel.flags", { patch });
      return next;
    },
    restoreConfig: ({ dir, files } = {}) => {
      const home = core.findDshHome();
      if (!home) throw new Error("DSH_HOME 未定位，无法恢复");
      const result = restoreFromBackup(home, { dir, files });
      if (typeof purgeLog === "function") {
        purgeLog("panel.restore", { dir: String(dir || ""), restored: result.restored.join(","), errors: result.errors.length });
      }
      return result;
    },
  };
}

/**
 * 面板 handler 工厂。
 *
 * @param {{
 *   snapshot: () => Promise<object> | object,
 *   saveFlags: (patch: Record<string, boolean>) => Promise<Record<string, boolean>> | Record<string, boolean>,
 * }} deps
 * @returns {(request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse) => Promise<void>}
 */
export function createPanelHandler({ snapshot, saveFlags, restoreConfig }) {
  return async function panelHandler(request, response) {
    if (request.method === "GET") {
      try {
        const state = await snapshot();
        sendJson(response, 200, { ok: true, ...state, flagKeys: PANEL_FLAGS });
      } catch (e) {
        sendJson(response, 500, { ok: false, error: String(e?.message || e) });
      }
      return;
    }
    if (request.method === "POST") {
      try {
        const body = await readJsonBody(request);
        // 动作分支：从卸载备份恢复配置。与布尔开关互不影响。
        if (body && body.action === "restore") {
          const result = await restoreConfig({ dir: body.dir, files: body.files });
          sendJson(response, result.errors.length ? 207 : 200, {
            ok: result.errors.length === 0,
            ...result,
            restartRequired: result.restored.includes("panel-settings.json"),
            note: result.errors.length
              ? `部分恢复失败：${result.errors.join("；")}`
              : "已从备份恢复" + (result.restored.includes("panel-settings.json") ? "，面板开关需重启宿主后生效" : ""),
          });
          return;
        }
        const patch = {};
        for (const key of PANEL_FLAGS) {
          if (typeof body?.[key] === "boolean") patch[key] = body[key];
        }
        if (Object.keys(patch).length === 0) {
          sendJson(response, 400, {
            ok: false,
            error: "expected at least one boolean flag: " + PANEL_FLAGS.join(", "),
          });
          return;
        }
        const flags = await saveFlags(patch);
        sendJson(response, 200, {
          ok: true,
          flags,
          restartRequired: true,
          note: "开关已落盘，重启宿主后生效。",
        });
      } catch (e) {
        sendJson(response, 500, { ok: false, error: String(e?.message || e) });
      }
      return;
    }
    response.writeHead(405, { allow: "GET, POST" });
    response.end();
  };
}
