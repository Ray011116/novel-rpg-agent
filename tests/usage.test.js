import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { reportedUsage, metered } from '../core/usage.js'
import { work } from '../core/story.js'

test('host counters include cache reads once and preserve unreported fields', () => {
  const turn = JSON.stringify({
    type: 'turn.completed',
    usage: { input_tokens: 80, cached_input_tokens: 50, output_tokens: 7 },
  })
  assert.deepEqual(reportedUsage('codex', '{}\n' + turn), {
    input: 80,
    output: 7,
    cached: 50,
  })
  assert.deepEqual(
    reportedUsage(
      'claude',
      JSON.stringify({
        usage: {
          input_tokens: 30,
          cache_creation_input_tokens: 10,
          cache_read_input_tokens: 40,
          output_tokens: 7,
        },
      }),
    ),
    { input: 80, output: 7, cached: 40 },
  )
  assert.equal(reportedUsage('codex', '{}'), null)
  assert.deepEqual(reportedUsage('claude', '{"usage":{"output_tokens":3}}'), {
    input: null,
    output: 3,
    cached: null,
  })
})

test('metering survives retries, unknown reports and reopening without advancing the story', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rpg-usage-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await work(root, 'create', { title: '用量' })
  const before = await work(root, 'view')
  const write = (volume, receipt) =>
    work(root, 'usage-add', { volume, receipts: [receipt] })
  let first
  await metered(
    async (p, s, signal, report) => {
      report({ input: 77, output: 9, cached: 21 })
      return '正文'
    },
    async (receipt) => {
      first = receipt
      await write('上卷', receipt)
    },
  )()
  await write('上卷', first)
  await assert.rejects(
    metered(
      async () => {
        throw Error('stopped')
      },
      (r) => write('下卷', r),
    )(),
  )
  const after = await work(root, 'view')
  assert.deepEqual(
    after.usage.map((r) => [
      r.volume,
      r.calls,
      r.input,
      r.output,
      r.cached,
      r.cached_known,
    ]),
    [
      ['上卷', 1, 77, 9, 21, 1],
      ['下卷', 1, null, null, null, 0],
    ],
  )
  assert.equal(before.head, after.head)
  assert.deepEqual(before.choices, after.choices)
})
