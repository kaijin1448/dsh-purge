/**
 * 密封桌面宿主：点「应用」必须先解包，再枚举宿主。
 *
 * 回归对象（1.1.71 补丁注入层不生效）：
 * - `purge_apply` 只在 ai_base 为空且 asar 没封时才算失败；
 * - `applyPatchesAllHosts({forApply:true})` 自己负责把 app.asar 解到 resources/app，
 *   否则 enumeratePatchAiBases() 返回空表，补丁一条也写不进去。
 *
 * 全程在临时目录里跑：假 exe + 手工拼的最小 app.asar，不碰真实安装，不解 300MB。
 * 跑法：node test/sealed-host.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const AGENT_FILE = Buffer.from("export const marker = 'sealed-fixture';\n", "utf8");

function dirHeader(children) {
  return { files: children };
}

/** 最小合法 asar：readHeader() 读 [4][headerSize][jsonSize][jsonSize] + json，数据跟在后面。 */
function buildAsar(entries) {
  const files = {};
  let data = Buffer.alloc(0);
  for (const [rel, content] of Object.entries(entries)) {
    const parts = rel.split("/");
    let node = files;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const seg = parts[i];
      node[seg] = node[seg] || dirHeader({});
      node = node[seg].files;
    }
    node[parts[parts.length - 1]] = { size: content.length, offset: String(data.length) };
    data = Buffer.concat([data, content]);
  }
  const json = Buffer.from(JSON.stringify({ files }), "utf8");
  const headerSize = 8 + json.length;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(headerSize, 4);
  head.writeUInt32LE(json.length, 8);
  head.writeUInt32LE(json.length, 12);
  return Buffer.concat([head, json, data]);
}

function makeInstall() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-sealed-"));
  const exe = path.join(root, "DSH Desktop.exe");
  const resources = path.join(root, "resources");
  const home = path.join(root, "home");
  fs.mkdirSync(resources, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(exe, "");
  fs.writeFileSync(
    path.join(resources, "app.asar"),
    buildAsar({
      "node_modules/@deepseek-ai/dsh-agent-instructions/lib/index.js": AGENT_FILE,
      "package.json": Buffer.from('{"name":"dsh-desktop"}', "utf8"),
    }),
  );
  // 解包后 harness-node-entry 会从 <安装根>/.build/office-runtime 读 office 运行时。
  const office = path.join(resources, "office-runtime", "primary-runtime");
  fs.mkdirSync(office, { recursive: true });
  fs.writeFileSync(path.join(office, "runtime.json"), '{"desktopVersion":"0.0.0"}', "utf8");
  return { root, exe, resources, home };
}

test("密封宿主：applyPatchesAllHosts(forApply) 先解包再枚举宿主", async () => {
  const install = makeInstall();
  const prevResources = process.resourcesPath;
  const prevExec = process.execPath;
  const prevEnv = { ...process.env };
  process.resourcesPath = install.resources;
  process.execPath = install.exe;
  process.env.DSH_SURFACE = "desktop";
  process.env.DSH_HOME = install.home;
  delete process.env.DSH_BASE;

  try {
    const core = await import("../lib/core.js");

    // 解包前：resources/app 不存在 → 枚举为空（这正是「0/0 applied」的现场）。
    assert.equal(fs.existsSync(path.join(install.resources, "app")), false);
    assert.deepEqual(core.enumeratePatchAiBases({ discover: true }), []);
    assert.equal(core.desktopAsarStillSealed(), true);

    // 应用：必须自己解包，然后把宿主交给补丁层。
    const multi = await core.applyPatchesAllHosts([], { forApply: true });
    const appDir = path.join(install.resources, "app");
    const expected = path.join(appDir, "node_modules", "@deepseek-ai");
    assert.equal(fs.existsSync(appDir), true, "resources/app 应该被解出来");
    assert.equal(core.sealedAsarHandoff().asar ? true : false, true);
    assert.ok(
      multi.hosts.some((h) => h.aiBase === expected),
      `hosts 应该包含解出来的宿主，实际 ${JSON.stringify(multi.hosts.map((h) => h.aiBase))}`,
    );
    assert.equal(
      fs.readFileSync(path.join(expected, "dsh-agent-instructions", "lib", "index.js"), "utf8"),
      AGENT_FILE.toString("utf8"),
    );
    // office 资源跟着解包布局换根：<安装根>/.build/office-runtime 必须能读到。
    assert.equal(
      fs.existsSync(path.join(install.root, ".build", "office-runtime", "primary-runtime", "runtime.json")),
      true,
      ".build/office-runtime 应该补上 junction",
    );
  } finally {
    process.resourcesPath = prevResources;
    process.execPath = prevExec;
    process.env = prevEnv;
  }
});

test("密封宿主：不点应用（无 forApply）不解包，也不当作已干净", async () => {
  const install = makeInstall();
  const prevResources = process.resourcesPath;
  const prevExec = process.execPath;
  const prevEnv = { ...process.env };
  process.resourcesPath = install.resources;
  process.execPath = install.exe;
  process.env.DSH_SURFACE = "desktop";
  process.env.DSH_HOME = install.home;
  delete process.env.DSH_BASE;

  try {
    const core = await import("../lib/core.js");
    const multi = await core.applyPatchesAllHosts([], {});
    assert.equal(fs.existsSync(path.join(install.resources, "app")), false, "自愈启动不得解包");
    assert.deepEqual(multi.hosts, []);
  } finally {
    process.resourcesPath = prevResources;
    process.execPath = prevExec;
    process.env = prevEnv;
  }
});
