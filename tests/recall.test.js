import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { capture } from '../core/cli.js'
import { work } from '../core/story.js'
import { hostTurn } from '../core/hosting.js'

const py = process.platform === 'win32' ? 'python' : 'python3'
const line = '等末班车回来，我就还你钥匙。'
const file = (p) => fileURLToPath(new URL(p, import.meta.url))

test('volume eight: actual recipient prompts, durable sources, fork and standalone handoff', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'novelrpg-recall-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await capture(py, [file('./recall_fixture.py'), root])
  const skill = async (req) =>
    JSON.parse(
      await capture(
        py,
        [file('../vendor/novel-rpg-skill/novel-rpg/scripts/story.py'), root],
        { input: JSON.stringify(req) },
      ),
    )
  for (const [branch, actor] of [
    ['main', '阿遥'],
    ['站长视角', '站长'],
    ['相约之前', '阿遥'],
  ]) {
    await skill({ op: 'switch', branch })
    let v = await work(root, 'view')
    await work(root, 'act', {
      branch,
      head: v.head,
      id: 'meet',
      intent: '我在车站和' + actor + '打招呼。',
      performer: actor,
    })
    v = await work(root, 'view')
    const before = branch === '相约之前'
    const received = []
    await hostTurn(root, v, {}, undefined, async (_, prompt) => {
      for (const sample of ['私人收藏标记松石', '玩家猜测标记玄铁'])
        assert.ok(!prompt.includes(sample))
      if (prompt.startsWith('你是指定的故事配角')) {
        received.push('role')
        assert.equal(prompt.includes(line), !before && actor === '阿遥')
        assert.equal(
          prompt.includes('仓底压着红封。'),
          !before && actor === '站长',
        )
        assert.equal(prompt.includes('请在黄线外等候。'), !before)
        return '我在听。'
      }
      assert.equal(prompt.includes(line), !before)
      if (prompt.startsWith('你担任幕后主持')) {
        received.push('gm')
        assert.equal(prompt.includes('仓底压着红封。'), !before)
        return JSON.stringify({
          series: '重逢',
          volumePlan: '交接', volumeArc: { question: '目的地', stages: [{ situation: '冒险', development:'走访两岸、商议条件并承担绕行的代价', consequence: '局势改变', plannedChars: 80000 }], payoff: '到站' },
          cue: '两人站在站台上。',
        })
      }
      received.push('public')
      assert.ok(!prompt.includes('仓底压着红封。'))
      return JSON.stringify({
        scene: '我把钥匙放进阿遥手里，说：“留给下一班车吧。”',
        choices: ['等待', '回家'],
        changes: [],
        cited: ['promise.key', 'legacy.ticket', 'station.private'],
        settled: before ? [] : ['promise.key'],
        recollections: [
          {
            summary: '给下一班车留了钥匙',
            quote: '留给下一班车吧。',
            heardBy: ['阿遥'],
            people: ['阿遥'],
          },
        ],
      })
    })
    assert.deepEqual(received, ['role', 'gm', 'public'])
    const after = await work(root, 'view')
    const refs = after.scenes.at(-1).citations
    assert.equal(
      refs.some((m) => m.quote === line && m.volume === '第一卷'),
      !before,
    )
    assert.ok(!JSON.stringify(refs).includes('仓底压着红封'))
    if (!before) {
      const ref = refs.find((m) => m.quote === line)
      assert.ok(
        (
          await skill({ op: 'read', slot: ref.slot, revision: ref.revision })
        ).text.includes(line),
      )
      assert.ok(!refs.find((m) => m.key === 'legacy.ticket').quote)
    }
    const { items } = await skill({
      op: 'recall',
      viewer: actor,
      people: ['阿遥'],
      places: ['车站'],
    })
    assert.equal(
      items.some((m) => m.quote === '留给下一班车吧。'),
      actor === '阿遥',
    )
    if (!before && actor === '阿遥') {
      const settled = items.find((m) => m.key === 'promise.key')
      assert.equal(settled.quote, line)
      assert.equal(settled.promise, 'fulfilled')
    }
    const resume = await skill({ op: 'resume' })
    assert.equal(resume.head, after.head)
    assert.deepEqual(resume.choices, after.choices)
  }
})
