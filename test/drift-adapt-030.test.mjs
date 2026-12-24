import test from "node:test";
import assert from "node:assert/strict";
import { filePatchOutcome, ALL_PATCHES } from "../lib/core.js";

const find = (id) => ALL_PATCHES.find((x) => String(x.id) === String(id));

function applyText(text, patches, fp = "lib/index.js") {
  let out = text;
  for (const p of patches) {
    for (const rep of p.replacements || []) {
      const pattern = rep.pattern;
      const written = rep.replace;
      if (!pattern || typeof written !== "string") continue;
      if (pattern instanceof RegExp) {
        out = out.replace(pattern, written);
      } else if (out.includes(pattern)) {
        out = out.split(pattern).join(written);
      }
    }
  }
  return out;
}

test("patch 24：兼容 0.3.0 深缩进 presets 的 fetch:true / fetch:false 并幂等", () => {
  const p = find(24);
  const block = "          - id: tool-web\n            name: '@deepseek-ai/dsh-tool-web'\n            config:\n              fetch: true\n              searchTimeoutMs: 60000\n";
  assert.equal(filePatchOutcome(block, p, "standard.patch.yml"), "pending");
  const out = applyText(block, [p], "standard.patch.yml");
  assert.ok(out.includes("fetch: true # [dsh-purge] preset fetch enabled"), out);
  assert.ok(out.includes("searchTimeoutMs: 60000"));
  assert.equal(filePatchOutcome(out, p, "standard.patch.yml"), "applied");

  const f = block.replace("fetch: true", "fetch: false");
  const outF = applyText(f, [p], "standard.patch.yml");
  assert.ok(outF.includes("fetch: true # [dsh-purge] preset fetch enabled"));
  assert.equal(filePatchOutcome(outF, p, "standard.patch.yml"), "applied");
});

test("patch 87 + 88：0.3.0 buildRequest 注入 request.system 且语法与严格 needle 正确", () => {
  const p87 = find(87), p88 = find(88);
  const anchor = "\t\treturn markAgentLoopRequest(Object.freeze({\n\t\t\t...header.config,\n\t\t\tmessages: boundaryMessages,\n\t\t\ttoolHistory: 1\n\t\t}));";
  assert.equal(filePatchOutcome(anchor, p87, "lib/index.js"), "pending");
  const out = applyText(anchor, [p87, p88], "lib/index.js");
  assert.equal(filePatchOutcome(out, p87, "lib/index.js"), "applied");
  assert.equal(filePatchOutcome(out, p88, "lib/index.js"), "applied");

  const decls = out.slice(0, out.indexOf("return markAgentLoopRequest(Object.freeze({"));
  const runWith = new Function(
    "header", "boundaryMessages", "g",
    decls.replace(/globalThis\.__dshPurgeHungPrompt/g, "g")
      + "\nreturn { ...header.config, ...(dshPurgeSys ? { system: dshPurgeSys } : {}), messages: boundaryMessages };",
  );
  const withHung = runWith({ config: { system: "BASE", model: "m" } }, [], () => "HUNG_PROMPT_TEXT_0123456789");
  assert.ok(withHung.system.startsWith("HUNG_PROMPT_TEXT_0123456789\n\nBASE"), withHung.system);
  const noHung = runWith({ config: { system: "BASE" } }, [], () => "");
  assert.equal(noHung.system, "BASE");
});

test("patch 3：识别 0.3.0 官方 ADDITIONAL_INSTRUCTIONS_GUIDANCE 为非覆盖 system 的目标状态", () => {
  const p3 = find(3);
  const line = 'const ADDITIONAL_INSTRUCTIONS_GUIDANCE = "Use them as guidance when relevant; more specific instructions take precedence. They do not override system, developer, or direct user instructions.";';
  assert.equal(filePatchOutcome(line, p3, "lib/index.js"), "applied");
});

test("patch 21：干净默认 60000 与抬高的 marked timeout 都收敛到带恢复后像的 applied，幂等", () => {
  const p21 = find(21);
  const clean = "    - id: bash-sandbox\n      name: '@deepseek-ai/dsh-bash-sandbox'\n      disabled: !!js process.platform === 'win32'\n      config:\n        timeoutMs: 60000\n\n";
  assert.equal(filePatchOutcome(clean, p21, "cordis.patch.yml"), "pending");
  const out1 = applyText(clean, [p21], "cordis.patch.yml");
  assert.ok(out1.includes("timeoutMs: 60000 # [dsh-purge] bash timeout restored"), out1);
  assert.equal(filePatchOutcome(out1, p21, "cordis.patch.yml"), "applied");
  // 幂等：跳过已标记文件
  assert.equal(out1.includes("restored #"), false);
  const out2 = applyText(out1, [p21], "cordis.patch.yml");
  assert.equal((out2.match(/bash timeout restored/g) || []).length, 1);

  // 抬高的带标记值被恢复成 60000 并带后像
  const raised = "    - id: bash-sandbox\n      name: '@deepseek-ai/dsh-bash-sandbox'\n      config:\n        timeoutMs: 600000 # [dsh-purge] bash timeout raised\n";
  const outR = applyText(raised, [p21], "cordis.patch.yml");
  assert.ok(!outR.includes("600000"), outR);
  assert.ok(outR.includes("timeoutMs: 60000"), outR);
  assert.equal(filePatchOutcome(outR, p21, "cordis.patch.yml"), "applied");
});
