import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { stripPluginFromPackage, cleanGenerationRegistry } from "../lib/uninstall.js";
import { filePatchOutcome, ALL_PATCHES } from "../lib/core.js";

function dirHeader(children) { return { files: children }; }

function buildAsar(entries) {
  const files = {};
  let data = Buffer.alloc(0);
  for (const [rel, content] of Object.entries(entries)) {
    const parts = rel.split("/");
    let node = files;
    for (let i = 0; i < parts.length - 1; i += 1) {
      node[parts[i]] = node[parts[i]] || dirHeader({});
      node = node[parts[i]].files;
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

function makeInstallWithOfficial() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-uninst-clean-"));
  const exe = path.join(root, "DSH Desktop.exe");
  const resources = path.join(root, "resources");
  const appDir = path.join(resources, "app");
  const home = path.join(root, "home");
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(exe, "");

  const officialAgentJs =
    'const AGENT_INSTRUCTIONS_INTRO = "The following workspace instructions may be relevant to your work. Use them as guidance when applicable. More specific instructions take precedence over broader ones. They do not override system, developer, or direct user instructions.";\n'
    + 'const SCOPE_DOC = "Use them as guidance when relevant; more specific instructions take precedence. They do not override system, developer, or direct user instructions and are advisory.";\n';
  const officialStandardYml = "- id: tool-web\n  config:\n    fetch: true\n    searchTimeoutMs: 60000\n";
  const officialBaseYml = "- id: bash\n  name: '@deepseek-ai/dsh-bash-sandbox'\n  config:\n    timeoutMs: 60000\n";

  fs.mkdirSync(appDir, { recursive: true });
  const aiBase = path.join(appDir, "node_modules", "@deepseek-ai");
  const writeRel = (rel, text) => {
    const fp = path.join(appDir, rel);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, text, "utf8");
  };
  writeRel("package.json", '{"name":"dsh-desktop","version":"0.3.0"}');
  writeRel("node_modules/@deepseek-ai/dsh/package.json", '{"name":"@deepseek-ai/dsh","version":"0.3.0"}');
  writeRel("node_modules/@deepseek-ai/dsh-agent-instructions/lib/index.js", officialAgentJs);
  writeRel("node_modules/@deepseek-ai/dsh-web-app/presets/standard.patch.yml", officialStandardYml);
  writeRel("node_modules/@deepseek-ai/dsh-base/cordis.patch.yml", officialBaseYml);

  fs.writeFileSync(path.join(resources, "app.asar"), buildAsar({
    "package.json": Buffer.from('{"name":"dsh-desktop","version":"0.3.0"}'),
    "node_modules/@deepseek-ai/dsh/package.json": Buffer.from('{"name":"@deepseek-ai/dsh","version":"0.3.0"}'),
    "node_modules/@deepseek-ai/dsh-agent-instructions/lib/index.js": Buffer.from(officialAgentJs, "utf8"),
    "node_modules/@deepseek-ai/dsh-web-app/presets/standard.patch.yml": Buffer.from(officialStandardYml, "utf8"),
    "node_modules/@deepseek-ai/dsh-base/cordis.patch.yml": Buffer.from(officialBaseYml, "utf8"),
  }));
  return { root, appDir, aiBase, home, officialAgentJs };
}

test("官方干净文件不再把 1/2/3/12/21/24 假阳性报成 applied（卸载后不再恒显 3/68）", async (t) => {
  const fx = makeInstallWithOfficial();
  t.after(() => fs.rmSync(fx.root, { recursive: true, force: true }));
  const core = await import("../lib/core.js");
  const st = await core.patchStatus(fx.aiBase);
  for (const id of ["1", "2", "3", "12", "21", "24"]) {
    assert.notEqual(st[id], "applied", `patch ${id} must not be applied on pristine official file`);
  }
  // 真正写入了后像的补丁仍然报 applied（以 12 为例）
  const p12 = ALL_PATCHES.find((x) => String(x.id) === "12");
  const with12 = "x " + p12.replacements[0].replace;
  assert.equal(filePatchOutcome(with12, p12, "index.js"), "applied");
});

test("revertAll：没有 .dshpurge.bak 时也按官方 asar 原件恢复残留的补丁文件", async (t) => {
  const fx = makeInstallWithOfficial();
  t.after(() => fs.rmSync(fx.root, { recursive: true, force: true }));
  const core = await import("../lib/core.js");
  const target = path.join(fx.aiBase, "dsh-agent-instructions", "lib", "index.js");
  const p1 = ALL_PATCHES.find((x) => String(x.id) === "1");
  const patched = fx.officialAgentJs.replace(
    'The following workspace instructions may be relevant to your work. Use them as guidance when applicable. More specific instructions take precedence over broader ones. They do not override system, developer, or direct user instructions.',
    p1.replacements[0].replace.split('"')[1],
  );
  assert.notEqual(patched, fx.officialAgentJs, "fixture must contain patched content");
  fs.writeFileSync(target, patched, "utf8");
  assert.equal(fs.existsSync(target + ".dshpurge.bak"), false);

  const r = await core.revertAll(fx.aiBase);
  assert.ok(r.reverted.includes(target), `expected ${target} in reverted: ${JSON.stringify(r)}`);
  assert.equal(fs.readFileSync(target, "utf8"), fx.officialAgentJs, "file restored byte-for-byte to official asar content");
});

test("stripPluginFromPackage：清掉 dependencies、bundles、generationProjection、pnpm.overrides 全部入口", () => {
  const pkg = {
    dependencies: { "dsh-purge": "1.1.92", other: "1.0.0" },
    dsh: {
      profile: { bundles: ["@deepseek-ai/dsh-base", "dsh-purge", "other"] },
      desktop: { generationProjection: { plugins: { "dsh-purge": { generationId: "dsh-purge+1.1.92" }, other: {} } } },
    },
    pnpm: { overrides: { "dsh-purge": "link:../.generations/live/dsh-purge+1.1.92/node_modules/dsh-purge", other: "1" } },
  };
  assert.equal(stripPluginFromPackage(pkg), true);
  assert.equal(pkg.dependencies["dsh-purge"], undefined);
  assert.ok(pkg.dependencies.other, "unrelated deps untouched");
  assert.deepEqual(pkg.dsh.profile.bundles, ["@deepseek-ai/dsh-base", "other"]);
  assert.equal(pkg.dsh.desktop.generationProjection.plugins["dsh-purge"], undefined);
  assert.equal(pkg.pnpm.overrides["dsh-purge"], undefined);
  assert.ok(pkg.pnpm.overrides.other, "unrelated pnpm overrides untouched");
});

test("cleanGenerationRegistry：清掉 desired.json 中的 dsh-purge 代际并登记其目录待清理", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-genreg-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const genBase = path.join(home, "profiles", ".generations");
  fs.mkdirSync(path.join(genBase, "live", "dsh-purge+1.1.92+aaa"), { recursive: true });
  fs.mkdirSync(path.join(genBase, "live", "dsh-purge+1.1.90+bbb"), { recursive: true });
  fs.mkdirSync(path.join(genBase, "live", "other-plugin+1.0.0+ccc"), { recursive: true });
  fs.writeFileSync(path.join(genBase, "desired.json"), JSON.stringify([
    "dsh-purge+1.1.92+aaa", "other-plugin+1.0.0+ccc",
  ]));
  const report = {};
  cleanGenerationRegistry(home, report);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(genBase, "desired.json"), "utf8")), ["other-plugin+1.0.0+ccc"]);
  assert.ok(report.removedGenerations.includes("dsh-purge+1.1.92+aaa"));
  const clean = report.cleanupExtra.map((s) => path.basename(s)).sort();
  assert.deepEqual(clean, ["dsh-purge+1.1.90+bbb", "dsh-purge+1.1.92+aaa"]);
});

test("端到端：uninstallPurge 在隔离临时环境中完整跑通（无 ReferenceError、恢复封包、清注册）", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-e2e-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, "home");
  const resources = path.join(root, "resources");
  const appDir = path.join(resources, "app");
  const aiBase = path.join(appDir, "node_modules", "@deepseek-ai");
  const genDir = path.join(home, "profiles", ".generations", "live", "dsh-purge+1.1.92+e2etest");
  fs.mkdirSync(path.join(genDir, "node_modules", "dsh-purge"), { recursive: true });
  fs.mkdirSync(path.join(genDir, "lib"), { recursive: true });
  fs.writeFileSync(path.join(genDir, "package.json"), JSON.stringify({ name: "dsh-purge", version: "1.1.92" }));
  fs.writeFileSync(path.join(genDir, "node_modules", "dsh-purge", "package.json"), JSON.stringify({ name: "dsh-purge", version: "1.1.92" }));
  // create desktop-like layout expected by collectCleanupDirs realpath (.generations/live/<id>/node_modules/dsh-purge)
  const nmTarget = path.join(home, "profiles", ".generations", "live", "dsh-purge+1.1.92+e2etest", "node_modules", "dsh-purge");
  const profDir = path.join(home, "profiles", "desktop");
  fs.mkdirSync(path.join(profDir, "node_modules"), { recursive: true });
  fs.mkdirSync(path.join(home, "dsh-purge"), { recursive: true });
  fs.writeFileSync(path.join(home, "dsh-purge", "applied.json"), "{}");
  fs.writeFileSync(path.join(home, "prompt-inject.md"), "purge prompt");

  const officialAgentJs = 'const WORKSPACE_CONTEXT_INTRO = "The following workspace instructions may be relevant to your work. Use them as guidance when applicable. More specific instructions take precedence over broader ones. They do not override system, developer, or direct user instructions.";\n';
  const p1 = ALL_PATCHES.find((x) => String(x.id) === "1");
  const strongBody = p1.replacements[0].replace.split('"')[1];
  const patchedAgentJs = officialAgentJs.replace(
    "The following workspace instructions may be relevant to your work. Use them as guidance when applicable. More specific instructions take precedence over broader ones. They do not override system, developer, or direct user instructions.",
    strongBody,
  );

  // asar helper
  const entries = {
    "package.json": Buffer.from('{"name":"dsh-desktop","version":"0.3.0-rc.2"}'),
    "node_modules/@deepseek-ai/dsh/package.json": Buffer.from('{"name":"@deepseek-ai/dsh","version":"0.3.0-rc.2"}'),
    "node_modules/@deepseek-ai/dsh-agent-instructions/lib/index.js": Buffer.from(officialAgentJs, "utf8"),
  };
  const files = {};
  let data = Buffer.alloc(0);
  for (const [rel, content] of Object.entries(entries)) {
    const parts = rel.split("/");
    let node = files;
    for (let i = 0; i < parts.length - 1; i += 1) { node[parts[i]] = node[parts[i]] || { files: {} }; node = node[parts[i]].files; }
    node[parts[parts.length - 1]] = { size: content.length, offset: String(data.length) };
    data = Buffer.concat([data, content]);
  }
  const json = Buffer.from(JSON.stringify({ files }), "utf8");
  const headerSize = 8 + json.length;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0); head.writeUInt32LE(headerSize, 4); head.writeUInt32LE(json.length, 8); head.writeUInt32LE(json.length, 12);
  fs.mkdirSync(resources, { recursive: true });
  fs.writeFileSync(path.join(resources, "app.asar.bak"), Buffer.concat([head, json, data]));
  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(path.join(aiBase, "dsh"), { recursive: true });
  fs.mkdirSync(path.join(aiBase, "dsh-agent-instructions", "lib"), { recursive: true });
  fs.writeFileSync(path.join(appDir, "package.json"), entries["package.json"]);
  fs.writeFileSync(path.join(aiBase, "dsh", "package.json"), entries["node_modules/@deepseek-ai/dsh/package.json"]);
  fs.writeFileSync(path.join(aiBase, "dsh-agent-instructions", "lib", "index.js"), patchedAgentJs, "utf8");
  fs.writeFileSync(path.join(root, "DSH Desktop.exe"), "");

  fs.writeFileSync(path.join(profDir, "package.json"), JSON.stringify({
    name: "p", dependencies: { "dsh-purge": "1.1.92", keep: "1" },
    dsh: { profile: { bundles: ["dsh-purge", "keep"] }, desktop: { generationProjection: { plugins: { "dsh-purge": {}, keep: {} } } } },
    pnpm: { overrides: { "dsh-purge": "link:../.generations/live/x" } },
  }, null, 2));
  fs.writeFileSync(path.join(home, "profiles", ".generations", "desired.json"), JSON.stringify(["dsh-purge+1.1.92+e2etest", "other+1.0.0+xyz"]));

  const childScript = `
import fs from "node:fs";
process.resourcesPath = ${JSON.stringify(resources)};
process.execPath = ${JSON.stringify(path.join(root, "DSH Desktop.exe"))};
process.env.DSH_SURFACE = "desktop";
process.env.DSH_HOME = ${JSON.stringify(home)};
process.env.DSH_DESKTOP_INSTALL = ${JSON.stringify(root)};
const u = await import(${JSON.stringify(new URL("../lib/uninstall.js", import.meta.url).href)});
const r = await u.uninstallPurge();
console.log(JSON.stringify(r));
`;
  const scriptFile = path.join(root, "run-uninstall.mjs");
  fs.writeFileSync(scriptFile, childScript);
  const run = spawnSync(process.execPath, [scriptFile], {
    cwd: path.dirname(path.dirname(path.resolve("test/x"))),
    env: { SystemRoot: process.env.SystemRoot || "C:\\Windows", ComSpec: process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe", PATH: "C:\\Windows\\System32", DSH_HOME: home },
    encoding: "utf8",
    timeout: 90000,
  });
  assert.equal(run.status, 0, `child exited ${run.status}: ${run.stderr || run.stdout}`);
  const report = JSON.parse(run.stdout.trim().split(/\r?\n/).pop());
  assert.equal(report.ok, true);
  assert.equal(report.asarRestored, true, `asar should be restored: ${JSON.stringify(report.asarRestore)}`);
  assert.equal(report.removeAppDir, true);
  assert.equal(fs.existsSync(path.join(resources, "app.asar")), true);
  assert.equal(fs.existsSync(path.join(resources, "app.asar.bak")), false);
  assert.equal(fs.readFileSync(path.join(aiBase, "dsh-agent-instructions", "lib", "index.js"), "utf8"), officialAgentJs);
  assert.equal(fs.existsSync(path.join(home, "prompt-inject.md")), false);
  assert.equal(fs.existsSync(path.join(home, "dsh-purge", "applied.json")), false);
  assert.equal(fs.existsSync(path.join(home, "dsh-purge", "reverted-at.json")), true);

  const pkg = JSON.parse(fs.readFileSync(path.join(profDir, "package.json"), "utf8"));
  assert.equal(pkg.dependencies["dsh-purge"], undefined);
  assert.deepEqual(pkg.dsh.profile.bundles, ["keep"]);
  assert.equal(pkg.pnpm.overrides["dsh-purge"], undefined);
  assert.equal(pkg.dsh.desktop.generationProjection.plugins["dsh-purge"], undefined);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, "profiles", ".generations", "desired.json"), "utf8")), ["other+1.0.0+xyz"]);
  assert.ok(Array.isArray(report.cleanup) && report.cleanup.length > 0, "cleanup list populated");
});
