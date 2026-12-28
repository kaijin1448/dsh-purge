import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const clientSrc = readFileSync(join(root, 'client.js'), 'utf8')
const patchScriptSrc = readFileSync(join(root, 'scripts', 'patch-client-dock.mjs'), 'utf8')
const uiSrc = readFileSync(join(root, 'lib', 'redteam', 'ui.js'), 'utf8')

test('红队客户端浮层不再挂载 EnvAdaptSendGate', () => {
  assert.doesNotMatch(clientSrc, /h\(EnvAdaptSendGate\)/)
  assert.match(clientSrc, /h\(WelcomeNotice\), h\(PurgeDock\), h\(RewindDockMount\)/)
})

test('客户端重建脚本不会重新加回 EnvAdaptSendGate', () => {
  assert.doesNotMatch(patchScriptSrc, /h\(EnvAdaptSendGate\)/)
})

test('服务端不再注册环境门禁 pre-step 拒绝钩子', () => {
  assert.doesNotMatch(uiSrc, /__dshpEnvAdaptPreStep/)
  assert.doesNotMatch(uiSrc, /ctx\.on\('agent\/pre-step'/)
})

test('手动环境适配状态/跳过接口仍保留', () => {
  assert.match(uiSrc, /op === 'platformEnvAdaptStatus'/)
  assert.match(uiSrc, /op === 'platformEnvAdaptSkip'/)
})
