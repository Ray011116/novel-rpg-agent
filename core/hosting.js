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
  'series 与 volumePlan 都是非空字符串，各不超过 10000 字。series 交代主问题、升级和能收束的条件。volumePlan 写本卷的问题、人物动机、两三条路线各自的触发、代价和收束。让自由行动改变路线。'

async function privately(fn, signal) {
  try {
    return await fn()
  } catch {
    // A host's stderr or JSON parser error may quote the confidential reply.
    throw Error(
      signal?.aborted ? '已停止' : '幕后筹备未完成，请重试或检查主持模型配置',
    )
  }
}

export async function openingPlans(profile, seed, signal, ask = generate) {
  return privately(async () => {
    const result = json(
      await ask(
        profile,
        '为已选定的公开开场备戏。只返回 JSON {series,volumePlan}。' +
          planFormat +
          '\n' +
          rules() +
          '\n' +
          JSON.stringify(seed),
        signal,
      ),
    )
    return [
      ['plan.series', result.series],
      ['plan.volume.01', result.volumePlan],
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
    '你担任幕后主持。只返回 JSON {cue,series,volumePlan,notes,discoveries,hiddenCheck}。' +
    planFormat +
    ' 玩家明确请知情者复述旧话时，若此人是 quote 的听众，请在 cue 中写出完整原话与说话人。保留承诺双方身份。' +
    ' 已有的总纲与本卷纲沿用，不必重写。在分支自己的事实基础上推演。换卷时如实录已改变通往终局的方式，可附 seriesRevision 写修订后完整总纲，保留已锁定的真相。旧卷没有展开的可能性不是正史。' +
    '\ncue 是给另一位公开叙述者的字符串（最多 3500 字）：仅写此刻玩家能亲历的动作、台词和证据，不写隐藏意图、未选路线、幕后解释、暗骰或待揭晓的答案。达到揭示条件时可写实际发现。notes 是本幕新增的私密事实数组，每项 {text,knownBy}；knownBy 是实际知情配角的 ID 数组，只有主持知道就填 []。不要将猜测记为真相。discoveries 是本幕已经通过证据向玩家揭晓、需要永久记住的短句数组，没有就填 []。' +
    '\n配角只依其受众内的知识行动，提议的台词需经主持裁定谁听到。主角只执行已经提交的意图。已存骰点（含 priorBackgroundRoll）直接结算。没有既有判定且确需暗中判断时可给 hiddenCheck={stakes,rank,modifier,dc,successCue,failureCue}，无须检定时填 null。rank 取 0/2/4/6，modifier 取 -5 至 5，dc 取 8/12/16/20；两个 Cue 只写相应可见现象，基础 cue 不预判成功。骰子由本地引擎执行。' +
    '\n' +
    rules() +
    '\n幕后资料\n' +
    JSON.stringify({
      backstage,
      roleProposal: role
        ? { name: role.name, proposal: performance }
        : undefined,
      setting: state.setting,
      recent: state.scenes
        .slice(-4)
        .map((s) => s.context)
        .filter(Boolean),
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
      }
    let performance
    if (gm.role) {
      status('配角正在回应')
      performance = await request(
        profile,
        '你是指定的故事配角。根据你知道的事提出此时想做的动作或台词，最多 300 字。问到当年的原话时，照录 recollections 中自己听见的 quote；只有 summary 时只作转述。没有亲眼见到的事情不要假定，也不要替其他人作决定。\n' +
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
    return work(root, 'direction', { ...stamp, id: randomUUID(), proposal })
  }, signal)
  status('主持正在续写公开现场')
  const text = await request(
    profile,
    playPrompt(state, direction.references) +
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
