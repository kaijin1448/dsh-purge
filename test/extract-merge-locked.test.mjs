import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { commitExtractedDir } from "../lib/extract-asar.js";
import { readLedger } from "../lib/sealed-handoff.js";

const REL_JS = "node_modules/@deepseek-ai/dsh-agent-instructions/lib/index.js";
const OLD_JS = "export const marker = 'old';\n";
const NEW_JS = "export const marker = 'new-unpacked';\n";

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

function makeInstall({ withExistingApp = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-locked-"));
  const exe = path.join(root, "DSH Desktop.exe");
  const resources = path.join(root, "resources");
  const home = path.join(root, "home");
  fs.mkdirSync(resources, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(exe, "");
  fs.writeFileSync(
    path.join(resources, "app.asar"),
    buildAsar({
      [REL_JS]: Buffer.from(NEW_JS, "utf8"),
      "package.json": Buffer.from('{"name":"dsh-desktop"}', "utf8"),
    }),
  );
  const office = path.join(resources, "office-runtime", "primary-runtime");
  fs.mkdirSync(office, { recursive: true });
  fs.writeFileSync(path.join(office, "runtime.json"), '{"desktopVersion":"0.0.0"}', "utf8");
  if (withExistingApp) {
    const target = path.join(resources, "app", REL_JS);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, OLD_JS, "utf8");
  }
  return { root, exe, resources, home };
}

async function withEnv(install, fn) {
  const prevResources = process.resourcesPath;
  const prevExec = process.execPath;
  const prevEnv = { ...process.env };
  process.resourcesPath = install.resources;
  process.execPath = install.exe;
  process.env.DSH_SURFACE = "desktop";
  process.env.DSH_HOME = install.home;
  delete process.env.DSH_BASE;
  try {
    return await fn();
  } finally {
    process.resourcesPath = prevResources;
    process.execPath = prevExec;
    process.env = prevEnv;
  }
}

test("commitExtractedDir：目录 rename 报 EPERM 时退到原位合并，跳过相同文件且不建 prev 目录", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-commit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dest = path.join(root, "app");
  const next = path.join(root, "app.dshpurge-next");
  fs.mkdirSync(dest, { recursive: true });
  fs.mkdirSync(next, { recursive: true });
  fs.writeFileSync(path.join(dest, "same.exe"), "same-binary");
  fs.writeFileSync(path.join(next, "same.exe"), "same-binary");
  fs.writeFileSync(path.join(dest, "host.js"), "old");
  fs.writeFileSync(path.join(next, "host.js"), "new");
  fs.writeFileSync(path.join(next, "added.js"), "added");

  const origRename = fs.renameSync;
  let renameBlocked = 0;
  fs.renameSync = (src, dst) => {
    if (path.resolve(src) === path.resolve(dest)) {
      renameBlocked += 1;
      throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
    }
    return origRename(src, dst);
  };
  try {
    const res = commitExtractedDir(dest, next);
    assert.equal(res.merged, true);
    assert.equal(renameBlocked, 1);
  } finally {
    fs.renameSync = origRename;
  }
  assert.equal(fs.readFileSync(path.join(dest, "host.js"), "utf8"), "new");
  assert.equal(fs.readFileSync(path.join(dest, "same.exe"), "utf8"), "same-binary");
  assert.equal(fs.readFileSync(path.join(dest, "added.js"), "utf8"), "added");
  assert.equal(fs.existsSync(next), false);
  assert.deepEqual(fs.readdirSync(root).filter((n) => n.startsWith("app.dshpurge-prev")), []);
});

test("openSealedDesktopHost：appDir 被锁时合并写入新文件、写好 stamp，二次调用不再重解", async () => {
  const install = makeInstall({ withExistingApp: true });
  await withEnv(install, async () => {
    const core = await import("../lib/core.js");
    const origRename = fs.renameSync;
    fs.renameSync = (src, dst) => {
      if (path.basename(String(src)) === "app" && path.dirname(String(src)) === path.resolve(install.resources)) {
        throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
      }
      return origRename(src, dst);
    };
    try {
      const first = await core.openSealedDesktopHost({ forApply: true, ignoreRevertedMarker: true });
      assert.equal(first.extracted, true);
      assert.equal(first.prev, "");
      assert.equal(fs.readFileSync(path.join(install.resources, "app", REL_JS), "utf8"), NEW_JS);
    } finally {
      fs.renameSync = origRename;
    }
    assert.ok(core.readUnpackedAsarStamp(), "合并成功后应写入 unpacked-asar stamp");
    const second = await core.openSealedDesktopHost({ forApply: true, ignoreRevertedMarker: true });
    assert.equal(second.extracted, false, "stamp 一致时不应重复解包/合并");
  });
});

test("openSealedDesktopHost：合并也失败时不残留 extracting 交接单（避免重启误挪 asar）", async () => {
  const install = makeInstall({ withExistingApp: true });
  await withEnv(install, async () => {
    const core = await import("../lib/core.js");
    const origRename = fs.renameSync;
    const origCopy = fs.copyFileSync;
    fs.renameSync = (src) => {
      if (path.basename(String(src)) === "app") {
        throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
      }
      return origRename(...arguments);
    };
    // 用不含 rest 参数的普通函数保持 arguments 指向当前调用
    fs.renameSync = function (src, dst) {
      if (path.basename(String(src)) === "app") {
        throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
      }
      return origRename.call(fs, src, dst);
    };
    fs.copyFileSync = function (src, dst) {
      if (String(dst).endsWith("index.js")) {
        throw Object.assign(new Error("EPERM: file locked"), { code: "EPERM" });
      }
      return origCopy.call(fs, src, dst);
    };
    let threw = false;
    try {
      await core.openSealedDesktopHost({ forApply: true, ignoreRevertedMarker: true });
    } catch {
      threw = true;
    } finally {
      fs.renameSync = origRename;
      fs.copyFileSync = origCopy;
    }
    assert.equal(threw, true, "被占用的变更文件无法覆盖时应报错");
    assert.equal(readLedger(install.home).phase || "", "", "失败不得留下 extracting phase");
    assert.equal(fs.existsSync(path.join(install.resources, "app.asar")), true);
  });
});

test("openSealedDesktopHost：解包半成品（缺 package.json / 入口）不得被提交", async () => {
  const install = makeInstall({ withExistingApp: false });
  // 只有 node_modules/@deepseek-ai 这一小段：模拟 0.3.0 会话内解包被杀后留下的 next 目录。
  fs.writeFileSync(
    path.join(install.resources, "app.asar"),
    buildAsar({ [REL_JS]: Buffer.from(NEW_JS, "utf8") }),
  );
  await withEnv(install, async () => {
    const core = await import("../lib/core.js");
    let err = null;
    try {
      await core.openSealedDesktopHost({ forApply: true, ignoreRevertedMarker: true });
    } catch (e) { err = e; }
    assert.ok(err, "残缺解包必须抛错，不能被当成完整宿主提交");
    assert.match(String(err.message), /不完整/);
    assert.equal(fs.existsSync(path.join(install.resources, "app")), false, "残缺目录不得提交为 resources/app");
    assert.equal(fs.existsSync(path.join(install.resources, "app.dshpurge-next")), false, "残缺 side 目录应清掉");
    assert.equal(readLedger(install.home).phase || "", "", "失败不得残留 extracting 交接单");
  });
});
