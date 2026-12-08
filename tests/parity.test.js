import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { capture } from '../core/cli.js'
import {
  decodeOpening,
  decodeScene,
  editorialInput,
  playPrompt,
  work,
} from '../core/story.js'

test('an original work hands off between desktop and the standalone CLI', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'novelrpg-parity-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const script = fileURLToPath(
    new URL(
      '../vendor/novel-rpg-skill/novel-rpg/scripts/story.py',
      import.meta.url,
    ),
  )
  const skill = async (op, req = {}) =>
    JSON.parse(
      await capture(
        process.platform === 'win32' ? 'python' : 'python3',
        [script, root],
        { input: JSON.stringify({ op, ...req }) },
      ),
    )
  const stamp = (v) => ({ head: v.head, branch: v.branch })
  const brief = {
    genre: '科幻',
    scale: '4–8 卷中篇',
    premise: '请用第一人称。',
  }
  const seed = decodeOpening(
    JSON.stringify({
      title: '轨道邮局',
      setting: '每天只许发出一封信。',
      volume: '第一卷',
      chapter: '夜班',
      scene: '空邮袋里响起铃声。',
      choices: ['接听', '去窗口等候'],
      fields: [
        { group: '背包', label: '车票', value: 2 },
        { group: '状态', label: '体力', value: { current: 4, max: 6 } },
      ],
    }),
    brief,
  )
  await work(root, 'create', { title: seed.title, seed })
  let v = await skill('resume')
  assert.deepEqual(v.choices, ['接听', '去窗口等候', '都不满意，自行输入'])
  assert.equal((await skill('sheet')).fields[0].value, 2)
  await skill('note', {
    request: 'canon',
    expected: v.head,
    facts: [
      { key: 'character:lin', audience: ['player'], value: '林帮我保管信。' },
      { key: 'promise', audience: ['player'], value: '我答应归还钥匙。' },
      { key: 'truth', audience: [], value: '未揭晓的身世' },
    ],
  })
  v = await skill('resume')
  const action = await skill('act', {
    request: 'ticket',
    expected: v.head,
    intent: '把票送给林。',
  })
  v = await work(root, 'view')
  assert.equal(v.pending.action, action.head)
  assert.match(v.companions.lin[0].value, /保管信/)
  assert.match(playPrompt(v), /归还钥匙/)
  assert.doesNotMatch(JSON.stringify(v), /未揭晓的身世/)
  const result = decodeScene(
    JSON.stringify({
      scene: '她收了票，把徽章递给我。',
      choices: ['拿起邮袋', '带路'],
      changes: [{ key: v.fields[0].key, delta: -1 }],
      cardUpdates: [{ group: '装备', label: '徽章', value: '已佩戴' }],
      memories: ['林接过了车票。'],
      checks: [
        {
          choice: '拿起邮袋',
          basis: '邮袋沉重',
          stakes: '拿稳或跌倒',
          rank: 0,
          modifier: -1,
          dc: 8,
        },
      ],
    }),
  )
  await work(root, 'record', { ...stamp(v), id: 'scene', result })
  assert.deepEqual(
    (await skill('sheet')).fields.map((f) => f.value),
    [1, { current: 4, max: 6 }, '已佩戴'],
  )
  v = await work(root, 'view')
  assert.deepEqual(
    v.delta.map((f) => f.label),
    ['车票', '徽章'],
  )
  assert.equal(v.checks[0].dc, 8)
  const ed = editorialInput(v, '第一卷', [v.scenes[1].slot])
  assert.equal(ed.sources.length, 1)
  assert.doesNotMatch(ed.prompt, /空邮袋里响起铃声/)
  await work(root, 'publish', {
    ...stamp(v),
    id: 'chapter',
    chapter: '徽章',
    volume: '第一卷',
    text: '她收了票。',
    sources: ed.sources,
  })
  assert.match((await skill('export', { volume: '第一卷', preview: true })).text, /她收了票/)
  const exported = () => work(root, 'export', { volume: '第一卷' })
  await assert.rejects(exported(), /还差 79,995 字/)
  assert.match((await work(root, 'export', { volume: '第一卷', preview: true })).text, /试读稿/)
  const manuscript = (await work(root, 'view')).chapters.at(-1)
  for (const count of [79999, 80000, 120001]) {
    const body = '## 章题\n　' + '。'.repeat(count - 1) + '𠮷'
    const head = (await skill('resume')).head
    await skill('polish', { request: 'size-' + count, expected: head, slot: manuscript.slot, text: body })
    assert.equal((await work(root, 'view')).chapters.at(-1).bodyCharacters, count)
    if (count < 80000) await assert.rejects(exported(), /还差 1 字/)
    else assert.ok((await exported()).text.includes(body.trim()))
  }
  await skill('fork', { name: '旁线' })
  await skill('switch', { branch: '旁线' })
  v = await work(root, 'view')
  await work(root, 'act', {
    ...stamp(v),
    id: 'next',
    intent: '带路',
    newVolume: '第二卷',
    roll: { rank: 0, modifier: 1, dc: 8, stakes: '赶上车或错过车' },
  })
  v = await work(root, 'view')
  assert.equal(v.pending.newVolume, '第二卷')
  assert.equal(
    (await skill('resume', { viewer: 'gm' })).pending.roll.modifier,
    1,
  )
  await work(root, 'record', {
    ...stamp(v),
    id: 'arrived',
    result: { scene: '汽笛响了。', choices: ['上车', '等人'], changes: [] },
  })
  assert.equal((await skill('resume')).last.volume, '第二卷')
  assert.equal(
    (await skill('resume', { branch: 'main' })).last.volume,
    '第一卷',
  )
})
