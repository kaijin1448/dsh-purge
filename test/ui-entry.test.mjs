/**
 * 入口与页面的形状测试（纯源码断言，不渲染 React）。
 *
 * 两个真实踩过的坑：
 * 1. 撤掉常驻入口后，提示词/演练台在设置页里没有入口 → 功能不可达；
 * 2. 两个按钮都打开同一个带页签条的面板 → 用户看到的是"同一个页面"。
 *
 * 跑法：node test/ui-entry.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const src = fs.readFileSync(new URL("../client.js", import.meta.url), "utf8");

test("常驻入口全部撤干净（tab 标签 / 右下悬浮按钮 / 首页挂件）", () => {
  assert.doesNotMatch(src, /h\(PurgeLauncher\)/);
  assert.doesNotMatch(src, /h\(TabRowPurgeMount\)/);
  assert.doesNotMatch(src, /h\(HeroNewSessionMount\)/);
});

test("浮层按需渲染：PurgeDockHost 在 open 为假时返回 null", () => {
  const at = src.indexOf("function PurgeDockHost()");
  assert.ok(at > 0, "PurgeDockHost 存在");
  const body = src.slice(at, at + 260);
  assert.match(body, /if \(!st\.open\) return null;/);
  assert.match(body, /return h\(PurgeDock\)/);
});

test("清洗与演练台拆成两页：没有页签条，标题带页码", () => {
  assert.doesNotMatch(src, /className: "dshp-dock-tabs"/, "页签条已移除");
  assert.match(src, /const pageName = st\.tab === "clean" \? t\("dock\.clean"\) : t\("dock\.drill"\)/);
  assert.match(src, /"data-page": st\.tab === "clean" \? "clean" : "drill"/);
});

test("设置页两个按钮分别打开清洗页与演练台", () => {
  assert.match(src, /onClick: \(\) => \{ try \{ openDockClean\(\); \} catch \{ \/\* ignore \*\/ \} \}/);
  assert.match(src, /onClick: \(\) => \{ try \{ requestDrill\(\); \} catch \{ \/\* ignore \*\/ \} \}/);
  assert.match(src, /}, "清洗与提示词"\)/);
  assert.match(src, /}, "演练台"\)\)\)/);
});

test("openDockClean 落 clean 页，requestDrill 落 drill 页", () => {
  assert.match(src, /function openDockClean\(\) \{\s*setDock\(\{ open: true, tab: "clean"/);
  assert.match(src, /setDock\(\{ open: true, tab: "drill"/);
});
