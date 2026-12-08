import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { capture } from './cli.js'

const bridge = fileURLToPath(new URL('./work.py', import.meta.url))
export async function work(root, op, params = {}) {
  const opts = { input: JSON.stringify({ op, ...params }) }
  const win = process.platform === 'win32'
  const binary = path.join(
    process.resourcesPath || '',
    'novelrpg-work' + (win ? '.exe' : ''),
  )
  if (process.resourcesPath && existsSync(binary))
    return JSON.parse(await capture(binary, [root], opts))
  if (win) {
    try {
      return JSON.parse(await capture('py', ['-3', bridge, root], opts))
    } catch (e) {
      if (!e.message.includes('找不到命令 py')) throw e
    }
  }
  return JSON.parse(
    await capture(win ? 'python' : 'python3', [bridge, root], opts),
  )
}

function craft(file, from, until) {
  const bundled = new URL('./rules/' + file, import.meta.url)
  const source = existsSync(fileURLToPath(bundled))
    ? bundled
    : new URL(
        '../vendor/novel-rpg-skill/novel-rpg/references/' + file,
        import.meta.url,
      )
  const text = readFileSync(source, 'utf8')
  const start = text.indexOf(from)
  if (start < 0) throw Error('主持规则与本版不匹配')
  const stop = text.indexOf(until, start)
  return text.slice(start, stop < 0 ? undefined : stop).trim()
}

export function playPrompt(state) {
  const context = {
    volume: state.scenes.at(-1)?.volume,
    recent: state.scenes.slice(-4).map((p) => p.text),
    card: state.fields.map(({ key, label, value }) => ({ key, label, value })),
    action: state.pending,
  }
  return (
    '你是中文单人跑团的公开叙述者。根据提供的实际行动、已知资源及已有骰点写后果。用三到六个自然段还原在场者的反应，停在值得玩家决定的一刻。保留玩家对白。不得另掷骰或替玩家决定。只使用给出的材料，无需调用工具。\n' +
    '只返回 JSON 对象，含 scene（现场正文，不含菜单），choices（三个做法不同的具体行动字符串，自定义项由客户端补），changes（已发生的数值增减，数组成员仅含 key 与整数 delta，无变化填 []）。仅能调整卡上已经存在的数字或 current/max 资源。不要擅自补齐未知属性。\n' +
    craft('play.md', '先兑现上一次行动', '例如一幕无战斗') +
    '\n现场资料\n' +
    JSON.stringify(context)
  )
}

function structuredReply(raw) {
  return JSON.parse(
    raw
      .trim()
      .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
      .replace(/\s*\x60\x60\x60$/, ''),
  )
}

export function decodeManuscript(raw) {
  const text = structuredReply(raw)?.text
  if (
    typeof text !== 'string' ||
    !text.trim() ||
    /[|｜]DSML[|｜]|<tool_call>/i.test(text)
  ) {
    throw Error('编辑没有返回有效的小说正文，请重试')
  }
  return text.trim()
}

export function decodeScene(raw) {
  const data = structuredReply(raw)
  if (
    typeof data.scene !== 'string' ||
    !data.scene.trim() ||
    data.scene.length > 24000 ||
    !Array.isArray(data.choices) ||
    data.choices.length < 2 ||
    data.choices.length > 4 ||
    data.choices.some(
      (x) => typeof x !== 'string' || !x.trim() || x.length > 500,
    ) ||
    !Array.isArray(data.changes)
  )
    throw Error('主持返回的现场格式不完整，请重试本次续写')
  const choices = [
    ...new Set(
      data.choices
        .map((x) => x.trim())
        .filter((x) => x !== '都不满意，自行输入'),
    ),
  ]
  if (choices.length < 2) throw Error('主持需要给出至少两种不同做法')
  return { scene: data.scene.trim(), choices, changes: data.changes }
}

export function editorialInput(state, volume) {
  const pages = state.scenes.filter((p) => p.volume === volume)
  if (!pages.length) throw Error('本卷还没有实录')
  const excerpts = pages.map((p) => p.text).join('\n\n——\n\n')
  if (excerpts.length > 64000)
    throw Error('本卷超过此版单次编写上限（64000 字）')
  return {
    sources: pages.map((p) => ({ slot: p.slot, revision: p.source })),
    prompt:
      '将以下亲历场景重组为一章中文轻小说，保持视角与人物声音一致，保留关键对白。只返回一个 JSON 对象，text 字段放完整小说正文，用换行分段。去掉菜单、骰值和界面提示，忠于已发生的事实。全部素材已附在下方。\n\n' +
      craft('writing.md', '写新章时问', '## 首读、核实和交稿') +
      '\n公开场景\n' +
      excerpts,
  }
}
