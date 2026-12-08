// The renderer can request a turn. Only the main process receives GM packets.
import { randomUUID } from 'node:crypto'
import { craft, decodeScene, playPrompt, work } from './story.js'
import { generate } from './cli.js'
import { metered } from './usage.js'

function json(text) {
  return JSON.parse(
    text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, ''),
  )
}
const rules = () => craft('play.md', '## 一份全书提纲', '\u0000')
const planFormat =
  'series 与 volumePlan 都是非空字符串，各不超过 10000 字。series 交代主问题、升级和能收束的条件。中篇分卷公路故事按约定卷数草拟不同目的地：每站写出当地的一段完整故事、它带给主线的具体变化，以及哪项早期伏笔有机会在终卷兑现。volumePlan 以约定的单卷篇幅为尺度，分别写出开场事件、本卷问题、数段相继改变人物处境的经历和卷末对全书的推进。几种处理同一事件的办法只算一段。涉及谜团时，定下局部成因与可分辨的证据。让所选题材的世界规律改变路线与代价。局部危机解决、失败落地或有人接手后，用其实际后果引出本卷下一段经历。本卷问题得到回答或玩家明确收卷时写余韵和下一程线索，自由行动可改写预想收束。'

// Persist the shared Skill's ordinary plan text. Standard volumes first need a
// usable arc beyond the opening errand; flexible and existing plans remain valid.
const standardLength = '8–12 万汉字'
const arcFormat = ' 本次需新备标准卷。另返回 volumeArc={question,stages:[{situation,consequence,plannedHan}],payoff}。至少两段先后可发展的不同事件，写出每段如何改变下一段的起点；每段列出足以展开的相遇、冲突和重要取舍。plannedHan 是预计能支撑的成稿汉字数，整数，全卷合计 80000 至 120000。发现某段只有一次操作却分到几万字时，重新设计经历。几个互斥解法不能充当先后阶段。payoff 写卷末可观察的主线推进。允许跳过或改写这些预想。'

class VolumePlanError extends Error {}

function withArc(proposal) {
  const arc = proposal.volumeArc
  const line = value => {
    if (typeof value !== 'string' || !value.trim()) throw new VolumePlanError('卷纲缺少内容，请重新备卷')
    return value.trim()
  }
  if (!Array.isArray(arc?.stages) || arc.stages.length < 2) throw new VolumePlanError('卷纲缺少发展阶段，请重新备卷')
  const stages = arc.stages.map(s => {
    if (!Number.isSafeInteger(s.plannedHan) || s.plannedHan <= 0) throw new VolumePlanError('卷纲缺少素材篇幅估算，请重新备卷')
    return { situation: line(s.situation), consequence: line(s.consequence), plannedHan: s.plannedHan }
  })
  if (new Set(stages.map(s => s.situation)).size !== stages.length) throw new VolumePlanError('卷纲阶段重复，请重新备卷')
  const total = stages.reduce((sum, s) => sum + s.plannedHan, 0)
  if (total < 80000 || total > 120000) throw new VolumePlanError('备卷篇幅与目标不符，请重新备卷')
  return [line(proposal.volumePlan), '本卷问题：' + line(arc.question),
    ...stages.map(s => s.situation + ' → ' + s.consequence + '（备戏估算 ' + s.plannedHan + ' 字）'), '全书进展：' + line(arc.payoff)].join('\n')
}

async function privately(fn, signal) {
  try {
    return await fn()
  } catch (error) {
    if (error instanceof VolumePlanError) throw error
    // A host's stderr or JSON parser error may quote the confidential reply.
    throw Error(
      signal?.aborted ? '已停止' : '幕后筹备未完成，请重试或检查主持模型配置',
    )
  }
}

export async function openingPlans(profile, seed, signal, ask = generate) {
  return privately(async () => {
    const standard = seed.facts?.some(f => f.key === 'book.volumeLength' && f.value === standardLength)
    const result = json(
      await ask(
        profile,
        '为已选定的公开开场备戏。返回 JSON，包含 series 和 volumePlan 以及下文要求的备卷字段。' +
          planFormat + (standard ? arcFormat : '') +
          '\n' +
          rules() +
          '\n' +
          JSON.stringify(seed),
        signal,
      ),
    )
    return [
      ['plan.series', result.series],
      ['plan.volume.01', standard ? withArc(result) : result.volumePlan],
    ].map(([key, value]) => {
      if (typeof value !== 'string' || !value.trim() || value.length > 10000)
        throw Error()
      return { key, value, audience: [], pinned: true }
    })
  }, signal)
}

function gmPrompt(state, gm, performance) {
  const { cached, role, playerMemories, ...backstage } = gm
  return (
    '你担任幕后主持。返回 JSON，包含 cue、notes、discoveries、hiddenCheck。只在需要建立或修订提纲时填写相应备卷字段。' +
    planFormat + (gm.volumeLength === standardLength && !gm.plans[gm.volumeKey] ? arcFormat : '') +
    ' 先读 journey，它按本分支、本卷列出已经实际走过的局部问题及行动。相同焦点几幕无新局面时，直接结算所选办法，呈现可离开或转向的实质后果；尊重玩家明确要求细演。不要把离开一个物件视作自动结束整卷。本次裁定先落实已提交的行动、NPC的答复及普通步骤，再选一个新取舍交还玩家。如果同一物件已经反复检查，在本次给出能区分原因的发现、明确的失败代价或可实行的替代方案。汇总可一并处理的常规步骤。轻松旅途靠人物互相帮忙、出糗或争执和各地奇异习俗来表现。' +
    ' 玩家明确请知情者复述旧话时，若此人是 quote 的听众，请在 cue 中写出完整原话与说话人。保留承诺双方身份。' +
    ' 已有的总纲与本卷纲沿用，不必重写。在分支自己的事实基础上推演。换卷时如实录已改变通往终局的方式，可附 seriesRevision 写修订后完整总纲，保留已锁定的真相。旧卷没有展开的可能性不是正史。' +
    '\ncue 是给另一位公开叙述者的字符串（最多 3500 字）：仅写此刻玩家能亲历的动作、台词和证据，不写隐藏意图、未选路线、幕后解释、暗骰或待揭晓的答案。达到揭示条件时可写实际发现。notes 是本幕新增的私密事实数组，每项 {text,knownBy}；knownBy 是实际知情配角的 ID 数组，只有主持知道就填 []。不要将猜测记为真相。discoveries 是本幕已经通过证据向玩家揭晓、需要永久记住的短句数组，没有就填 []。' +
    '\n对照证词的出处和说话人；后来自报名的人可能就是先前按职务称呼的当事人。配角提议与已演出的证词冲突时核对原话，资料不足可让他只答能确认的部分。只依其受众内的知识行动，提议的台词需经主持裁定谁听到。主角只执行已经提交的意图。已存骰点（含 priorBackgroundRoll）直接结算。没有既有判定且确需暗中判断时可给 hiddenCheck={stakes,rank,modifier,dc,successCue,failureCue}，无须检定时填 null。rank 取 0/2/4/6，modifier 取 -5 至 5，dc 取 8/12/16/20；两个 Cue 只写相应可见现象，基础 cue 不预判成功。骰子由本地引擎执行。' +
    '\n' +
    rules() +
    '\n幕后资料\n' +
    JSON.stringify({
      backstage,
      roleProposal: role
        ? { name: role.name, proposal: performance, recollections: role.recollections }
        : undefined,
      setting: state.setting,
      recent: state.scenes
        .slice(-4)
        .filter((s) => s.context)
        .map((s) => ({action: s.intent, observed: s.context})),
      card: state.fields,
    })
  )
}

// One native action, one persisted direction, then a fresh public narration call.
export async function hostTurn(
  root,
  state,
  profile,
  signal,
  ask = generate,
  status = () => {},
  saveUsage,
) {
  const stamp = { head: state.head, branch: state.branch }
  let request = ask
  const direction = await privately(async () => {
    const gm = await work(root, 'backstage', stamp)
    if (saveUsage)
      request = metered(ask, (receipt) => saveUsage(gm.volume, receipt))
    if (gm.cached)
      return {
        head: stamp.head,
        cue: gm.cached.cue,
        references: gm.cached.references,
        discoveries: gm.cached.discoveries,
      }
    let performance
    if (gm.role) {
      status('配角正在回应')
      performance = await request(
        profile,
          '你是指定的故事配角。根据你知道的事提出此时想做的动作或台词，最多 300 字。问到当年的原话时，照录 recollections 中自己听见的 quote；只有 summary 时只作转述。分别核对亲见和别人转述的是哪一件事。资料没有写清时可以迟疑，避免擅自断言自己从未亲历或推翻早先证词。\n' +
          JSON.stringify(gm.role),
        signal,
      )
      performance = performance.slice(0, 1500)
    }
    status('主持正在筹备本幕')
    const proposal = json(
      await request(profile, gmPrompt(state, gm, performance), signal),
    )
    if (
      !Array.isArray(proposal.notes ?? []) ||
      (proposal.notes?.length ?? 0) > 12
    )
      throw Error()
    if (gm.volumeLength === standardLength && !gm.plans[gm.volumeKey]) proposal.volumePlan = withArc(proposal)
    return work(root, 'direction', { ...stamp, id: randomUUID(), proposal })
  }, signal)
  status('主持正在续写公开现场')
  const text = await request(
    profile,
    playPrompt(state, direction.references, direction.discoveries) +
      '\n此刻玩家可观察到的后果\n' +
      direction.cue,
    signal,
  )
  await work(root, 'record', {
    head: direction.head,
    branch: stamp.branch,
    id: randomUUID(),
    result: decodeScene(text),
  })
}
