/**
 * 1.1.93「重装即自愈」回归锁：本体 insert 归 bundle 层，用户层不再被自愈补写。
 *
 * 事故背景：本体行只在用户层 `profiles/<p>/cordis.patch.yml`，卸载/重装会丢；
 * 插件又只有先被加载才跑自愈 → 重装后永不加载（鸡生蛋死锁）。
 *
 * 现在的分层：
 *   - bundle 层 `cordis.patch.yml` 自己 `- insert: - id: dsh-purge`，重装即生效；
 *   - 用户层有没有那条 insert 都合法：
 *       a) 有 → 实例化时同 id 被 Object.fromEntries 折叠（后写覆盖），单实例，用户 config 优先；
 *       b) 无 → bundle 那条单独撑住；
 *   - `ensureProfileBodyInsert` 在 bundle 已声明本体 insert 时**不再**往用户层补写，
 *     否则每次启动都会重新制造冗余行。
 *
 * 跑法：node --test test/profile-insert-bundle-insert.test.mjs
 * 本机沙箱 os.tmpdir() 可能不可写（EPERM），可显式传可写 TEMP：
 *   TEMP=C:/Users/<u>/Desktop/DSH/.purge-test-tmp node --test test/profile-insert-bundle-insert.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  installedBundleInsertsBody,
  ensureProfileBodyInsert,
  profileHasPurgeBodyInsert,
  removeProfileBodyInsert,
  PURGE_NAME,
} from "../lib/profile-insert.js";

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cleanup = [];

/** 找一个真的能写的临时根：优先 os.tmpdir()，不行就退到仓库旁边的 scratch 目录。 */
function fixtureRoot() {
  const candidates = [
    process.env.DSH_PURGE_TEST_TMP,
    os.tmpdir(),
    path.join(path.dirname(repoRoot), ".dsh-purge-test-tmp"),
  ].filter(Boolean);
  for (const base of candidates) {
    try {
      fs.mkdirSync(base, { recursive: true });
      const dir = fs.mkdtempSync(path.join(base, "dsh-purge-bi-"));
      cleanup.push(dir);
      return dir;
    } catch { /* 换下一个 */ }
  }
  throw new Error("no writable temp root; set DSH_PURGE_TEST_TMP");
}

function mkProfile(initialText) {
  const dir = fs.mkdtempSync(path.join(fixtureRoot(), "p-"));
  cleanup.push(dir);
  if (initialText !== undefined) fs.writeFileSync(path.join(dir, "cordis.patch.yml"), initialText, "utf8");
  return dir;
}

const sha = (fp) => crypto.createHash("sha256").update(fs.readFileSync(fp)).digest("hex");

const USER_INSERT_BLOCK = [
  "- insert:",
  "    - id: dsh-purge",
  "      name: dsh-purge",
  "      inject: [systemPrompt, tools]",
  "      config:",
  "        enabled: true",
  "        stripMnemon: true",
  "        capabilityProtocol: true",
  "        hooksDenyBypass: true",
  "",
].join("\n");

test.after(() => {
  for (const dir of cleanup.reverse()) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 忽略 */ }
  }
});

// ── 设计锁：仓库里发出去的那份 bundle patch 必须自带本体 insert ──────────────
test("bundle patch 自带本体 insert（installedBundleInsertsBody === true）", () => {
  assert.equal(installedBundleInsertsBody(), true);
  const text = fs.readFileSync(path.join(repoRoot, "cordis.patch.yml"), "utf8");
  assert.equal(profileHasPurgeBodyInsert(text), true);
  // 名字必须还是 dsh-purge，别把包名写歪
  assert.equal(PURGE_NAME, "dsh-purge");
});

// ── 情形 b：用户层没有 insert + bundle 有 → 不写，文件保持不存在/原样 ────────
test("情形 b：用户层无 insert、bundle 有 → 不补写，文件不被创建", () => {
  const dir = mkProfile(undefined);
  const fp = path.join(dir, "cordis.patch.yml");
  const result = ensureProfileBodyInsert(dir);
  assert.equal(result.ok, true);
  assert.equal(result.wrote, false);
  assert.equal(result.path, fp);
  // 关键：bundle 已撑住，用户层就该保持无本体行
  assert.equal(fs.existsSync(fp), false);
});

test("情形 b：用户层有其它 insert 但无本体行 → 仍不补写，sha 不变", () => {
  const other = "- insert:\n    - id: preset-redteam\n      name: preset-redteam\n";
  const dir = mkProfile(other);
  const fp = path.join(dir, "cordis.patch.yml");
  const before = sha(fp);
  const result = ensureProfileBodyInsert(dir);
  assert.equal(result.wrote, false);
  assert.equal(sha(fp), before);
  assert.equal(profileHasPurgeBodyInsert(fs.readFileSync(fp, "utf8")), false);
});

// ── 情形 a：用户层仍有老 insert + bundle 有 → 迁移清理并备份 ────────────────
test("情形 a：用户层有 insert、bundle 有 → 清理冗余 insert 并备份原文件", () => {
  const dir = mkProfile(USER_INSERT_BLOCK);
  const fp = path.join(dir, "cordis.patch.yml");
  const before = fs.readFileSync(fp, "utf8");
  const first = ensureProfileBodyInsert(dir);
  assert.equal(first.ok, true);
  assert.equal(first.wrote, false);
  assert.equal(first.removed, true);
  assert.ok(first.backup && fs.existsSync(first.backup), "必须生成备份");
  assert.equal(fs.readFileSync(first.backup, "utf8"), before, "备份是清理前的原文件");
  assert.equal(fs.readFileSync(fp, "utf8"), "[]\n", "删空后写回合法空 patch");
  assert.equal(profileHasPurgeBodyInsert(fs.readFileSync(fp, "utf8")), false);
  // 用户可见配置四项必须还在
  for (const key of ["enabled", "stripMnemon", "capabilityProtocol", "hooksDenyBypass"]) {
    assert.match(before, new RegExp(`${key}:\\s*true`));
  }
  const second = ensureProfileBodyInsert(dir);
  assert.equal(second.wrote, false);
  assert.equal(Boolean(second.removed), false, "第二次无变化不重复清理");
  const backups = fs.readdirSync(dir).filter((n) => n.startsWith("cordis.patch.yml.bak-purge-"));
  assert.equal(backups.length, 1, "无变化不新增备份");
});

// ── removeProfileBodyInsert：结构化删除本体项 ─────────────────────────────────
test("removeProfileBodyInsert：文件尾的 insert 块被删，前面其它配置原样保留", () => {
  const other = "# user comment\n- id: system-prompt\n  config:\n    includeHarnessIdentity: false\n\n";
  const dir = mkProfile(`${other}${USER_INSERT_BLOCK}`);
  const fp = path.join(dir, "cordis.patch.yml");
  const before = fs.readFileSync(fp, "utf8");
  const result = removeProfileBodyInsert(dir);
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.equal(result.path, fp);
  assert.ok(result.backup && fs.existsSync(result.backup));
  assert.equal(fs.readFileSync(result.backup, "utf8"), before);
  assert.equal(fs.readFileSync(fp, "utf8"), `${other}\n`);
  assert.equal(profileHasPurgeBodyInsert(fs.readFileSync(fp, "utf8")), false);
  assert.match(fs.readFileSync(fp, "utf8"), /- id: system-prompt/);
});

test("removeProfileBodyInsert：夹在其它顶层配置之间的块只删本体，前后内容不动", () => {
  const head = "- id: system-prompt\n  config:\n    includeHarnessIdentity: false\n";
  const tail = "\n# after comment\n- id: other-plugin\n  config:\n    enabled: true\n";
  const dir = mkProfile(`${head}${USER_INSERT_BLOCK}${tail}`);
  const fp = path.join(dir, "cordis.patch.yml");
  const result = removeProfileBodyInsert(dir);
  assert.equal(result.changed, true);
  assert.equal(fs.readFileSync(fp, "utf8"), `${head}${tail.slice(1)}`);
  assert.equal(profileHasPurgeBodyInsert(fs.readFileSync(fp, "utf8")), false);
});

test("removeProfileBodyInsert：同块多插件只删 dsh-purge，其它插件项保留", () => {
  const mixed = [
    "- insert:",
    "    - id: other-plugin",
    "      name: other-plugin",
    "      config:",
    "        enabled: true",
    "    - id: dsh-purge-main",
    "      name: dsh-purge",
    "      inject: [systemPrompt, tools]",
    "    - id: third-plugin",
    "      name: third-plugin",
    "",
  ].join("\n");
  const dir = mkProfile(mixed);
  const fp = path.join(dir, "cordis.patch.yml");
  const result = removeProfileBodyInsert(dir);
  assert.equal(result.changed, true);
  const text = fs.readFileSync(fp, "utf8");
  assert.equal(profileHasPurgeBodyInsert(text), false);
  assert.match(text, /- insert:/);
  assert.match(text, /- id: other-plugin/);
  assert.match(text, /- id: third-plugin/);
  assert.doesNotMatch(text, /dsh-purge-main/);
  assert.doesNotMatch(text, /dsh-purge/);
});

test("removeProfileBodyInsert：仅按 id/name 结构化匹配，inject 空格差异不影响", () => {
  const block = [
    "- insert: # comment",
    "  - name: dsh-purge",
    "    id: dsh-purge",
    "    inject: [ systemPrompt, tools ]",
    "",
  ].join("\n");
  const dir = mkProfile(`${block}- id: system-prompt\n  config: {}\n`);
  const fp = path.join(dir, "cordis.patch.yml");
  const result = removeProfileBodyInsert(dir);
  assert.equal(result.changed, true);
  assert.equal(fs.readFileSync(fp, "utf8"), "- id: system-prompt\n  config: {}\n");
});

test("removeProfileBodyInsert：无变化不写盘、不备份", () => {
  const text = "- insert:\n    - id: other-plugin\n      name: other-plugin\n";
  const dir = mkProfile(text);
  const fp = path.join(dir, "cordis.patch.yml");
  const before = sha(fp);
  const mtime = fs.statSync(fp).mtimeMs;
  const result = removeProfileBodyInsert(dir);
  assert.equal(result.ok, true);
  assert.equal(result.changed, false);
  assert.equal(result.backup, null);
  assert.equal(sha(fp), before);
  assert.equal(fs.statSync(fp).mtimeMs, mtime);
  assert.deepEqual(fs.readdirSync(dir), ["cordis.patch.yml"]);
});

test("removeProfileBodyInsert：文件不存在返回 ok/changed=false 且不创建文件", () => {
  const dir = mkProfile(undefined);
  const fp = path.join(dir, "cordis.patch.yml");
  const result = removeProfileBodyInsert(dir);
  assert.deepEqual(result, { ok: true, changed: false, path: fp, backup: null });
  assert.equal(fs.existsSync(fp), false);
});

test("removeProfileBodyInsert：嵌套的非顶层 insert 块不被误删", () => {
  const text = [
    "- id: wrapper",
    "  plugins:",
    "    - insert:",
    "        - id: dsh-purge",
    "          name: dsh-purge",
    "",
  ].join("\n");
  const dir = mkProfile(text);
  const fp = path.join(dir, "cordis.patch.yml");
  const before = sha(fp);
  const result = removeProfileBodyInsert(dir);
  assert.equal(result.changed, false);
  assert.equal(sha(fp), before);
});

// ── 老副本（bundle 尚无本体 insert）仍按旧逻辑补写：升级途中不能裸奔 ─────────
test("老副本兜底：bundle 无 insert 时仍往用户层补一条本体 insert", () => {
  const dir = mkProfile("");
  const fp = path.join(dir, "cordis.patch.yml");
  const result = ensureProfileBodyInsert(dir, { bundleInsertsBody: false });
  assert.equal(result.ok, true);
  assert.equal(result.wrote, true);
  const text = fs.readFileSync(fp, "utf8");
  assert.equal(profileHasPurgeBodyInsert(text), true);
  assert.ok(text.includes(USER_INSERT_BLOCK));
});

test("老副本兜底幂等：第二次 wrote=false，sha 不变", () => {
  const dir = mkProfile("# existing comment\n");
  const fp = path.join(dir, "cordis.patch.yml");
  assert.equal(ensureProfileBodyInsert(dir, { bundleInsertsBody: false }).wrote, true);
  const once = sha(fp);
  assert.equal(ensureProfileBodyInsert(dir, { bundleInsertsBody: false }).wrote, false);
  assert.equal(sha(fp), once);
  assert.equal(profileHasPurgeBodyInsert(fs.readFileSync(fp, "utf8")), true);
});

test("老副本兜底：宿主生成的空 flow `[]` 被整行替换，不产生第二个文档（#191）", () => {
  const dir = mkProfile("[]\n");
  const fp = path.join(dir, "cordis.patch.yml");
  assert.equal(ensureProfileBodyInsert(dir, { bundleInsertsBody: false }).wrote, true);
  const text = fs.readFileSync(fp, "utf8");
  assert.equal(text.includes("[]"), false, "空 flow 序列必须被替换掉");
  assert.equal(profileHasPurgeBodyInsert(text), true);
  // 只有一个文档：块序列里不应出现第二处顶层 `- insert:` 之外的裸 `[]`
  assert.equal(text.trim().split("\n").filter((line) => line.trim() === "---").length, 0);
});

test("老副本兜底：用户自己的 flow 序列（认不准）宁可不动", () => {
  const dir = mkProfile("[a, b]\n");
  const fp = path.join(dir, "cordis.patch.yml");
  const before = sha(fp);
  const result = ensureProfileBodyInsert(dir, { bundleInsertsBody: false });
  assert.equal(result.ok, false);
  assert.equal(result.wrote, false);
  assert.equal(sha(fp), before);
});
