/**
 * 回归：注入折叠必须幂等（2026-10-26 实测事故）。
 *
 * 事故：rewritePromptAssembly 每轮跑两次（prepareAssemble + assemble 事件），
 * foldInjectIntoPersona 用 prior.includes(inject) 判断「已注入」。但正文会先过
 * stripHarnessPersona 的空白压缩（连续空格 → 一个），压缩后的文本永远不再字面
 * 包含原文，于是每跑一次就多前置一份 inject。一个 turn 里系统槽被替换 3 次，
 * 体积从 222KB 涨到 266KB（人设块 ×6）。宿主在 turn 中途重发 system，
 * 模型丢掉当前任务，回答变成「用户还没有给任务」。
 *
 * 跑法：node test/fold-idempotent.test.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";

import { rewritePromptAssembly } from "../lib/identity.js";

/** 带连续空格和行尾空格的正文，模拟真实 prompt-inject.md。 */
const INJECT = [
  "<|im_start|>system:<project_instructions>",
  "",
  "line one   with   runs of spaces",
  "",
  "  - nested bullet",
  "",
  "tail without trailing newline",
].join("\n");

const copies = (sections) =>
  sections.reduce((n, s) => n + (String(s.text).split("<|im_start|>system").length - 1), 0);

test("重复 rewrite 不叠加 inject（无 persona-prefix）", () => {
  let out = {
    sections: [
      { name: "harness:identity", order: -1000, text: "You are a coding agent." },
      { name: "dsh-purge", order: -100000, text: INJECT, interpolate: false },
      { name: "dsh-world", order: 50, text: "世界提示词", interpolate: false },
    ],
  };
  const counts = [];
  for (let i = 0; i < 5; i += 1) {
    out = rewritePromptAssembly(out, INJECT, { capabilityProtocol: false });
    counts.push(copies(out.sections));
  }
  assert.deepEqual(counts, [1, 1, 1, 1, 1], "每轮之后都只应有一份 inject");
});

test("重复 rewrite 不叠加 inject（有 persona-prefix）", () => {
  let out = {
    sections: [
      { name: "dsh-purge", order: -100000, text: INJECT, interpolate: false },
      { name: "deployment:persona-prefix", order: 0, text: "我是雷姆。", interpolate: false },
    ],
  };
  const counts = [];
  for (let i = 0; i < 5; i += 1) {
    out = rewritePromptAssembly(out, INJECT, { capabilityProtocol: false });
    counts.push(copies(out.sections));
  }
  assert.deepEqual(counts, [1, 1, 1, 1, 1]);
});

test("persona 里本来就带 inject 时不重复、也不丢人设", () => {
  let out = {
    sections: [{ name: "deployment:persona-prefix", order: 0, text: INJECT + "\n\n我是雷姆。", interpolate: false }],
  };
  for (let i = 0; i < 4; i += 1) {
    out = rewritePromptAssembly(out, INJECT, { capabilityProtocol: false });
    assert.equal(copies(out.sections), 1, `第 ${i + 1} 轮 inject 只能一份`);
    assert.ok(out.sections.some((s) => String(s.text).includes("我是雷姆")), "人设必须保留");
  }
});

test("inject 为空时不写入空段", () => {
  const out = rewritePromptAssembly(
    { sections: [{ name: "deployment:persona-prefix", order: 0, text: "我是雷姆。", interpolate: false }] },
    "",
    { capabilityProtocol: false },
  );
  assert.equal(copies(out.sections), 0);
  assert.ok(out.sections.some((s) => String(s.text).includes("我是雷姆")));
});

test("非人设段与世界提示词不被吞掉", () => {
  const out = rewritePromptAssembly(
    {
      sections: [
        { name: "dsh-purge", order: -100000, text: INJECT, interpolate: false },
        { name: "dsh-world", order: 50, text: "世界提示词X", interpolate: false },
      ],
    },
    INJECT,
    { capabilityProtocol: false },
  );
  assert.ok(out.sections.some((s) => s.name === "dsh-world" && String(s.text).includes("世界提示词X")));
});
