import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { capture } from '../core/cli.js'
import { hostTurn, openingPlans } from '../core/hosting.js'
import { decodeOpening, editorialInput, work } from '../core/story.js'

test('volume target, chapter arc, opening risk and changing card state survive a reload', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'novelrpg-volume-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const choices = ['冒险过桥', '等向导']
  const check = { choice: choices[0], rank: 2, modifier: 0, dc: 12, stakes: '及时赶车或错过渡船', basis: '走索 +2' }
  const raw = JSON.stringify({ title: '雾海', setting: '潮汐改变航线', volume: '第一卷', chapter: '渡口',
    scene: '船即将出发。', choices, checks: [check], fields: [{ group: '委托', label: '湿信', value: '结果待定' }] })
  const seed = decodeOpening(raw, { genre: '奇幻', scale: '六卷' })
  const brief = { series: '潮汐成因', volumePlan: '第一班渡船停运' }
  const ask = data => async () => JSON.stringify(data)
  await assert.rejects(openingPlans({}, seed, undefined, ask(brief)), /卷纲缺少发展阶段/)
  const flexible = decodeOpening(raw, { genre: '日常', scale: '一卷', volumeLength: '篇幅随故事' })
  await assert.rejects(openingPlans({}, flexible, undefined, ask(brief)), /卷纲缺少发展阶段/)
  const arc = { question: '哪条路能通航', stages: [{ situation: '渡船停运', development:'走访两岸、商议条件并承担绕行的代价', consequence: '转走山道', plannedChars: 40000 },
    { situation: '山口的约定', development:'走访两岸、商议条件并承担绕行的代价', consequence: '获得领航人', plannedChars: 40000 }], payoff: '航图有了下一站' }
  const long = { ...arc, stages: [{ ...arc.stages[0], plannedChars: 120001 }] }
  assert.match((await openingPlans({}, seed, undefined, ask({ ...brief, volumeArc: long })))[2].value, /120001/)
  const short = { ...arc, stages: arc.stages.map(s => ({ ...s, plannedChars: 2200 })) }
  await assert.rejects(openingPlans({}, seed, undefined, ask({ ...brief, volumeArc: short })), /备卷篇幅与目标不符/)
  const plans = await openingPlans({}, seed, undefined, ask({ ...brief, volumeArc: arc }))
  await work(root, 'create', { title: seed.title, seed: { ...seed, facts: [...seed.facts, ...plans] } })
  let v = await work(root, 'view')
  assert.deepEqual(v.checks, [check])
  assert.equal(v.volumeMinimum, 80000)
  assert.ok(!JSON.stringify(v).includes(arc.payoff))
  let n = 0
  const stamp = () => ({ head: v.head, branch: v.branch, id: 'step-' + ++n })
  for (let i = 0; i < 6; i++) {
    await work(root, 'act', { ...stamp(), intent: choices[1] })
    v = await work(root, 'view')
    await work(root, 'record', { ...stamp(), result: { scene: '湿信已经上船。', choices, changes: [],
      beat: { focus: i < 2 ? '渡河' : '新航路', outcome: '湿信已经上船。' },
      chapter: i === 2 ? '新航路' : undefined,
      cardUpdates: i ? [] : [{ group: '委托', label: '湿信', value: '已经上船' }] } })
    v = await work(root, 'view')
  }
  assert.equal(v.fields.find(f => f.label === '湿信').value, '已经上船')
  assert.deepEqual(v.scenes.slice(-4).map(s => s.chapter), Array(4).fill('新航路'))
  assert.deepEqual(v.checks, [])
  await work(root, 'act', { ...stamp(), intent: '上岸' })
  v = await work(root, 'view')
  const gm = await work(root, 'backstage', stamp())
  assert.equal(gm.journey.scenesPlayed, 7)
  assert.deepEqual(gm.journey.stages.map(s => [s.focus, s.first, s.last]), [['渡河', 2, 3], ['新航路', 4, 7]])
  assert.ok(gm.plans[gm.unitsKey].includes(arc.payoff))
  assert.equal((await work(root, 'view')).head, v.head)
  assert.ok(!editorialInput(v, '第一卷').prompt.includes(arc.payoff))
})

test('private plans, character knowledge, rolls and a disclosure survive a cross-host handoff', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'novelrpg-secrets-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const engine = fileURLToPath(
    new URL(
      '../vendor/novel-rpg-skill/novel-rpg/scripts/story.py',
      import.meta.url,
    ),
  )
  const native = async (op, req = {}) =>
    JSON.parse(
      await capture(
        process.platform === 'win32' ? 'python' : 'python3',
        [engine, root],
        { input: JSON.stringify({ op, ...req }) },
      ),
    )
  const stamp = (v) => ({ branch: v.branch, head: v.head })
  const series = '寄信人是未来的妹妹'
  const oldRoute = '弃站路线'
  const mine = '夏知道钥匙埋在哪里'
  const theirs = '冬听过暗号'
  const disclosed = '柜底露出一枚车票'
  await work(root, 'create', { title: '月背电台' })
  const plans = await openingPlans({}, {}, undefined, async () =>
    JSON.stringify({ series, volumePlan: oldRoute, volumeArc: { question: '目的地', stages: [{ situation: '冒险', development:'走访两岸、商议条件并承担绕行的代价', consequence: '局势改变', plannedChars: 80000 }], payoff: '到站' } }),
  )
  let v = await work(root, 'view')
  await native('note', {
    request: 'setup',
    expected: v.head,
    facts: [
      ...plans,
      { key: 'character:夏', value: '站长夏', audience: ['夏', 'player'] },
      { key: 'summer', value: mine, audience: ['夏'] },
      { key: 'winter', value: theirs, audience: ['冬'] },
    ],
  })
  await native('fork', { name: '走海路' })
  await native('switch', { branch: '走海路' })
  v = await work(root, 'view')
  await work(root, 'act', {
    ...stamp(v),
    id: 'choose',
    intent: '我检查失物柜',
    newVolume: '第二卷',
    performer: '夏',
    witnessed: '你看见我摇了一下柜门',
  })
  v = await work(root, 'view')
  await assert.rejects(
    work(root, 'direction', {
      ...stamp(v),
      id: 'bad-cue',
      proposal: { volumePlan: '卷纲草案', unitPlan: '各单元估算', cue: series },
    }),
    /未揭晓/,
  )
  assert.equal((await work(root, 'view')).head, v.head)
  const stages = []
  const narrator = JSON.stringify({
    scene: disclosed,
    contacts: ['青'],
    choices: ['翻面', '装进口袋'],
    changes: [],
  })
  let hold = true
  const ask = async (_, prompt) => {
    if (prompt.startsWith('你是指定的故事配角')) {
      stages.push('role')
      assert.ok(prompt.includes(mine))
      assert.ok(prompt.includes('你看见我摇了一下柜门'))
      for (const secret of [series, oldRoute, theirs])
        assert.ok(!prompt.includes(secret))
      return '我站在柜台边上。'
    }
    if (prompt.startsWith('你担任幕后主持')) {
      stages.push('gm')
      for (const secret of [
        series,
        oldRoute,
        mine,
        theirs,
        '我站在柜台边上。',
        'plan.volume.02',
      ])
        assert.ok(prompt.includes(secret))
      return JSON.stringify({
        cue: disclosed,
        volumePlan: '两条新路', volumeArc: { question: '目的地', stages: [{ situation: '冒险', development:'走访两岸、商议条件并承担绕行的代价', consequence: '局势改变', plannedChars: 80000 }], payoff: '到站' },
        seriesRevision: '沿海路达成原来的终局',
        discoveries: [disclosed],
        notes: [{ text: '夏认出了签名', knownBy: ['夏'] }],
        hiddenCheck: {
          dc: 12,
          rank: 0,
          modifier: 0,
          stakes: '是否听清',
          successCue: '听清铃声',
          failureCue: '风声盖过铃声',
        },
      })
    }
    stages.push('public')
    assert.ok(prompt.includes(disclosed))
    for (const secret of [
      series,
      oldRoute,
      mine,
      theirs,
      '夏认出了签名',
      '是否听清',
    ])
      assert.ok(!prompt.includes(secret))
    if (hold) throw Error('模拟掉线')
    return narrator
  }
  await assert.rejects(hostTurn(root, v, {}, undefined, ask), /模拟掉线/)
  v = await work(root, 'view')
  const gm = await work(root, 'backstage', stamp(v))
  assert.ok(gm.priorBackgroundRoll.result.raw > 0)
  assert.ok(!JSON.stringify(v).includes(disclosed))
  assert.ok(!JSON.stringify(v).includes('两条新路'))
  hold = false
  await hostTurn(root, v, {}, undefined, ask)
  assert.deepEqual(stages, ['role', 'gm', 'public', 'public'])
  v = await work(root, 'view')
  assert.equal(v.scenes.at(-1).volume, '第二卷')
  assert.ok(v.memory.some((f) => f.value === disclosed))
  assert.ok(v.companions['青'])
  const edit = editorialInput(v, '第二卷').prompt
  for (const secret of [
    series,
    oldRoute,
    mine,
    theirs,
    '是否听清',
    '夏认出了签名',
  ]) {
    assert.ok(!edit.includes(secret))
    assert.ok(!JSON.stringify(v).includes(secret))
  }
  assert.ok(
    (await native('role', { viewer: '夏' })).observations.includes(
      '夏认出了签名',
    ),
  )
  assert.ok(
    !(await native('role', { viewer: '冬' })).observations.includes(
      '夏认出了签名',
    ),
  )
  assert.equal(
    (await native('lookup', { viewer: 'gm', query: 'backstage.roll.' })).facts
      .length,
    1,
  )
  await native('switch', { branch: 'main' })
  assert.equal(
    (await native('lookup', { viewer: 'gm', query: 'plan.volume.02' })).facts
      .length,
    0,
  )
  assert.equal(
    (await native('lookup', { viewer: 'gm', query: 'plan.series' })).facts[0]
      .value,
    series,
  )
  v = await work(root, 'view')
  await native('act', {
    request: 'hidden',
    expected: v.head,
    private: true,
    intent: '有人藏起原信',
    roll: { key: 'quiet', hidden: true, rank: 0, dc: 12, stakes: '听见脚步' },
  })
  v = await work(root, 'view')
  assert.deepEqual(v.pending, { private: true })
  const original = (await native('resume', { viewer: 'gm' })).pending.result
  await hostTurn(root, v, {}, undefined, async (_, prompt) => {
    if (prompt.startsWith('你担任幕后主持')) {
      assert.ok(prompt.includes('有人藏起原信'))
      assert.ok(prompt.includes(JSON.stringify(original)))
      return JSON.stringify({ cue: '门缝漏进一线光。' })
    }
    assert.ok(!prompt.includes('有人藏起原信'))
    return narrator
  })
  v = await work(root, 'view')
  assert.equal(v.pending, null)
  assert.equal(v.scenes.at(-1).text, disclosed)
  assert.ok(!JSON.stringify(v).includes('有人藏起原信'))
  assert.ok(!v.scenes.at(-1).roll)
})
