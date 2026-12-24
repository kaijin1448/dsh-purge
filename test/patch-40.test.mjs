/**
 * 补丁 #40（complete 预设保留注入）在 0.2.1-rc.2 上的回归。
 *
 * 背景：0.2.1 的 assemble 在 return 前多了 requiredContexts 一行，contexts 也从
 * `[] : transformed.contexts` 改成「只留 required 的过滤」。老 pattern 全不匹配，
 * 结果 patchStatus 说 applied/skipped、重启门禁 hostCleanMarkersPresent 判成
 * 「没写进宿主」，面板就成了「清洗没有全部完成，已取消重启」。
 *
 * 跑法：node test/patch-40.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";

import { ALL_PATCHES, applyReplacementsToText, hostPromptKeepsInject } from "../lib/core.js";

const PATCH_40 = ALL_PATCHES.find((p) => p.id === 40);

/** 0.2.1-rc.2 里 assemble 的真实形状（tab 缩进，含 requiredContexts）。 */
const FIXTURE = [
  "\tasync assemble(context = {}) {",
  "\t\tconst assembly = this.snapshot();",
  "\t\tconst transformed = await this.ctx.waterfall(scopeTarget(this, scope), \"system-prompt/assemble\", assembly, context, () => Promise.resolve(assembly));",
  "\t\tif (completeSection === void 0 && !runtimeContextSuppressed) return transformed;",
  "\t\tconst requiredContexts = new Set([...contextByName.values()].filter((entry) => entry.required === true).map((entry) => entry.name));",
  "\t\treturn {",
  "\t\t\t...transformed,",
  "\t\t\tsections: completeSection === void 0 ? transformed.sections : [completeSection],",
  "\t\t\tcontexts: runtimeContextSuppressed ? transformed.contexts.filter((entry) => requiredContexts.has(entry.name)) : transformed.contexts",
  "\t\t};",
  "\t}",
  "",
  "// system-prompt/assemble",
].join("\n");

test("patch #40 命中 0.2.1 形状并写上注入保留标记", () => {
  assert.ok(PATCH_40, "patch 40 存在");
  const { text, changed } = applyReplacementsToText(FIXTURE, PATCH_40, "lib/index.js");
  assert.equal(changed, true, "应当发生替换");
  assert.match(text, /\[dsh-purge\] complete prompt keeps waterfall inject/);
  // 注入段在 complete 之前，而不是被 [completeSection] 顶掉
  assert.match(text, /sections: completeSection === void 0 \? \[\.\.\.dshPurgeSections, \.\.\.dshPurgeRest\]/);
});

test("patch #40 原样保留 0.2.1 的 contexts 表达式与 requiredContexts", () => {
  const { text } = applyReplacementsToText(FIXTURE, PATCH_40, "lib/index.js");
  assert.match(text, /const requiredContexts = new Set\(\[\.\.\.contextByName\.values\(\)\]/);
  assert.match(
    text,
    /contexts: runtimeContextSuppressed \? transformed\.contexts\.filter\(\(entry\) => requiredContexts\.has\(entry\.name\)\) : transformed\.contexts/,
  );
  assert.doesNotMatch(text, /sections: completeSection === void 0 \? transformed\.sections : \[completeSection\]/);
});

test("打完 #40 的宿主文本能通过 hostPromptKeepsInject 门禁", () => {
  const withIdentity = `${FIXTURE}\n// [dsh-purge] identity stripped\n`;
  const { text } = applyReplacementsToText(withIdentity, PATCH_40, "lib/index.js");
  assert.equal(hostPromptKeepsInject(text), true);
  // 没打过的原文必须判 false，否则门禁形同虚设
  assert.equal(hostPromptKeepsInject(withIdentity), false);
});

test("patch #40 幂等：已打过的文本再跑一次不重复插入", () => {
  const once = applyReplacementsToText(FIXTURE, PATCH_40, "lib/index.js").text;
  const twice = applyReplacementsToText(once, PATCH_40, "lib/index.js");
  assert.equal(twice.text, once);
  assert.equal((twice.text.match(/keeps waterfall inject/g) || []).length, 1);
});
