import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cleanProfile, checkProfile, overrides } from '../core/cli.js'
import { windowsCommand } from '../core/platform.js'
import { decodeScene, editorialInput, work } from '../core/story.js'

test('provider inheritance and explicit capability-checked effort', () => {
  assert.deepEqual(overrides({ provider: 'claude' }), [])
  assert.deepEqual(
    overrides({ provider: 'codex', model: 'gpt-6-luna', effort: 'low' }),
    ['--model', 'gpt-6-luna', '-c', 'model_reasoning_effort="low"'],
  )
  assert.deepEqual(overrides({ provider: 'claude', effort: 'high' }), [
    '--effort',
    'high',
  ])
  const hosts = {
    codex: { models: [{ id: 'luna', efforts: ['low'] }] },
    claude: { efforts: [] },
  }
  assert.throws(() =>
    checkProfile({ provider: 'codex', model: 'luna', effort: 'high' }, hosts),
  )
  assert.throws(() =>
    checkProfile({ provider: 'claude', effort: 'low' }, hosts),
  )
  assert.throws(() => cleanProfile({ provider: 'codex', model: '--settings' }))
})
test('Windows launch selects npm script or native executable in paths containing spaces', () => {
  const dir = 'C:\\User With Spaces\\npm'
  const js = path.win32.join(
    dir,
    'node_modules',
    '@openai',
    'codex',
    'bin',
    'codex.js',
  )
  assert.deepEqual(
    windowsCommand('codex', [dir], (p) => p === js),
    ['node.exe', js],
  )
  const exe = path.win32.join(dir, 'claude.exe')
  assert.deepEqual(
    windowsCommand('claude', [dir], (p) => p === exe),
    [exe],
  )
})
test('choice, persisted die, retry, public card and sourced chapter survive process restarts', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'novelrpg-tests-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await work(root, 'create', { title: '测试' })
  const old = await work(root, 'view')
  const stamp = (v) => ({ head: v.head, branch: v.branch })
  await work(root, 'act', {
    ...stamp(old),
    id: 'act',
    intent: '借光',
    roll: { stakes: '找到灯芯或错过船', dc: 12, rank: 2 },
  })
  const pending = await work(root, 'view')
  assert.ok(pending.pending.roll.raw >= 1 && pending.pending.roll.raw <= 20)
  await assert.rejects(
    work(root, 'act', { ...stamp(old), id: 'again', intent: '借光' }),
  )
  const result = decodeScene(
    JSON.stringify({
      scene: '灯亮了。',
      choices: ['等船', '回家'],
      changes: [{ key: 'player.wick', delta: -1 }],
    }),
  )
  await assert.rejects(
    work(root, 'record', {
      ...stamp(pending),
      id: 'bad',
      result: { ...result, changes: [{ key: 'player.wick', delta: -99 }] },
    }),
  )
  assert.deepEqual((await work(root, 'view')).pending, pending.pending)
  await work(root, 'record', { ...stamp(pending), id: 'record', result })
  const saved = await work(root, 'view')
  assert.equal(saved.fields.find((f) => f.key === 'player.wick').value, 1)
  assert.equal(saved.choices.at(-1), '都不满意，自行输入')
  const volume = saved.scenes.at(-1).volume,
    input = editorialInput(saved, volume)
  assert.equal(input.sources.length, 2)
  await work(root, 'publish', {
    ...stamp(saved),
    id: 'pub',
    volume,
    chapter: '灯',
    text: '灯又亮了。',
    sources: input.sources,
  })
  assert.equal((await work(root, 'view')).chapters[0].text, '灯又亮了。')
})

test('explicit Claude routes isolate subscription credentials from gateway tokens', async () => {
  const { claudeContext, claudeConnection, isSubscription } =
    await import('../core/connections.js')
  const base = {
    PATH: 'system',
    ANTHROPIC_BASE_URL: 'https://old.invalid',
    ANTHROPIC_API_KEY: 'old',
    CLAUDE_CODE_OAUTH_TOKEN: 'oauth',
    CLAUDE_CODE_USE_BEDROCK: '1',
    ANTHROPIC_MODEL: 'old-model',
  }
  assert.equal(
    claudeContext({ mode: 'inherit' }, '/app', null, base).env,
    undefined,
  )
  const official = claudeContext({ mode: 'subscription' }, '/app', null, base)
  assert.deepEqual(official.args, ['--setting-sources', ''])
  assert.deepEqual(Object.keys(official.env).sort(), [
    'CLAUDE_CONFIG_DIR',
    'PATH',
  ])
  assert.ok(
    isSubscription({
      loggedIn: true,
      authMethod: 'claude.ai',
      apiProvider: 'firstParty',
    }),
  )
  assert.equal(isSubscription({ loggedIn: true, authMethod: 'api_key' }), false)
  const custom = claudeConnection({
    mode: 'custom',
    endpoint: 'https://service.invalid/anthropic/',
    auth: 'apiKey',
  })
  const { env } = claudeContext(custom, '/app', 'new', base)
  assert.equal(env.ANTHROPIC_API_KEY, 'new')
  assert.equal(env.ANTHROPIC_BASE_URL, 'https://service.invalid/anthropic')
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, undefined)
  assert.notEqual(env.CLAUDE_CONFIG_DIR, official.env.CLAUDE_CONFIG_DIR)
  assert.throws(() =>
    claudeConnection({
      mode: 'custom',
      endpoint: 'https://user:secret@service.invalid',
    }),
  )
})
