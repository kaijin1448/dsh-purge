/**
 * 卸载备份的读取与恢复（纯文件系统，跑在临时目录）。
 *
 * 跑法：node test/config-backup.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { listBackups, restoreFromBackup, livePathFor, RESTORABLE } from "../lib/config-backup.js";

function home() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-cb-"));
}

function makeBackup(root, name, files) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), body, "utf8");
  return dir;
}

test("listBackups 只认固定命名，按时间倒序，跳过空目录", () => {
  const root = home();
  makeBackup(root, "dsh-purge.bak-20261021-1200", { "prompt-inject.md": "a" });
  makeBackup(root, "dsh-purge.bak-20261022-0900", { "prompt-inject.md": "b", "panel-settings.json": "{}" });
  makeBackup(root, "dsh-purge.bak-nope", { "prompt-inject.md": "c" });
  makeBackup(root, "dsh-purge.bak-20261023-0900", {});
  const list = listBackups(root);
  assert.equal(list.length, 2);
  assert.equal(list[0].name, "dsh-purge.bak-20261022-0900");
  assert.deepEqual(list[0].files.map((f) => f.name).sort(), ["panel-settings.json", "prompt-inject.md"]);
  assert.equal(list[1].name, "dsh-purge.bak-20261021-1200");
});

test("restoreFromBackup 写回两份文件（原子替换）", () => {
  const root = home();
  const dir = makeBackup(root, "dsh-purge.bak-20261021-1200", {
    "prompt-inject.md": "restored inject",
    "panel-settings.json": '{"autoApplyOnStart":true}',
  });
  const result = restoreFromBackup(root, { dir });
  assert.deepEqual(result.restored.sort(), ["panel-settings.json", "prompt-inject.md"]);
  assert.deepEqual(result.errors, []);
  assert.equal(fs.readFileSync(path.join(root, "prompt-inject.md"), "utf8"), "restored inject");
  assert.equal(
    fs.readFileSync(path.join(root, "dsh-purge", "panel-settings.json"), "utf8"),
    '{"autoApplyOnStart":true}',
  );
});

test("restoreFromBackup 只恢复指定文件", () => {
  const root = home();
  const dir = makeBackup(root, "dsh-purge.bak-20261021-1200", {
    "prompt-inject.md": "x",
    "panel-settings.json": "{}",
  });
  const result = restoreFromBackup(root, { dir, files: ["prompt-inject.md"] });
  assert.deepEqual(result.restored, ["prompt-inject.md"]);
  assert.equal(fs.existsSync(path.join(root, "dsh-purge", "panel-settings.json")), false);
});

test("restoreFromBackup 拒绝 DSH_HOME 之外的目录与非法文件名", () => {
  const root = home();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-out-"));
  assert.throws(() => restoreFromBackup(root, { dir: outside }), /DSH_HOME/);

  const fake = path.join(root, "not-a-backup");
  fs.mkdirSync(fake, { recursive: true });
  assert.throws(() => restoreFromBackup(root, { dir: fake }), /备份目录/);

  const dir = makeBackup(root, "dsh-purge.bak-20261021-1200", { "prompt-inject.md": "x" });
  assert.throws(() => restoreFromBackup(root, { dir, files: ["../../evil"] }), /不可恢复/);
});

test("RESTORABLE 与 livePathFor 约定一致", () => {
  const root = home();
  assert.deepEqual([...RESTORABLE].sort(), ["panel-settings.json", "prompt-inject.md"]);
  assert.equal(livePathFor(root, "prompt-inject.md"), path.join(root, "prompt-inject.md"));
  assert.equal(livePathFor(root, "panel-settings.json"), path.join(root, "dsh-purge", "panel-settings.json"));
  assert.throws(() => livePathFor(root, "other.txt"));
});
