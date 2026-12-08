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

export function craft(file, from, until) {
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

function boundedText(value, name, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw Error('请检查' + name + '的内容或长度')
  return value.trim()
}

const publicChecks = '逐项检查可选行动。结果不确定且成败会改变后续时，在 checks 给出 {choice,rank,modifier,dc,stakes,basis}。choice 须与选项原文一致，rank 取 0/2/4/6，modifier 为 -5 到 5，dc 取 8/12/16/20。说明熟练和情境依据、成功与失败的不同后果，交给玩家在行动前决定。有把握的常规操作直接结算；所有建议都无实质风险时填 []。'

const volumeLength = '通常 8–12 万字，含标点，至少 8 万字，可更长'

export function openingPrompt(input) {
  const genre = boundedText(input.genre, '题材', 100),
    scale = boundedText(input.scale, '篇幅', 60)
  const angle = boundedText(input.angle, '起点', 100),
    premise = String(input.premise || '').trim()
  if (premise.length > 10000) throw Error('自带设定最多 10000 字')
  return (
    '与玩家准备中文单人日轻跑团。只提供玩家开局知道的公开内容。沿用以下约定，按当下角色能做的事情建卡。给出可以立即游玩的第一幕与三个真正不同的行动，保留玩家的发言权。' +
    ' 把玩家的职业当作介入世界的手段。先构造该题材特有的一件事，再写这个人物为何愿意插手。核对道具在谁手中、各人在什么位置。' +
    (/奇幻|异世界|魔法/.test(genre)
      ? '\n玩家选择了幻想世界。在 setting 写一条具体的当地规律和限制，让它在 scene 中产生玩家看得见的效果，并使至少两种做法有不同代价。依玩家要求决定魔法常见还是罕见；主角不会施法也能同施法者、生物或当地习俗发生有趣的互动。公路故事还要让一趟行程和一位有自己目的的旅伴或过客成为行动的一部分。对照第一幕：若普通工具能原样替代全部奇幻元素而选择和后果都不变，重构这件事再输出。'
      : '') +
    '\n只返回 JSON {title,setting,volume,chapter,scene,choices,fields}。所有除 choices、fields 外的字段都是字符串；choices 必须是三个行动文字字符串的数组，例如 ["接起电话","关掉电源","请同伴听一听"]，每条不超过 500 字，不加编号、对象或自定义项。fields 是若干 {group,label,value}，value 为简短文字、非负整数或 {current,max}。包括身份、手艺（按实际擅长程度注明熟练 +0/+2/+4/+6）、持有物和适合本作的专属项。短期悬念留在现场，开场有值得冒险的选项时提供 checks。' +
    '\n' +
    publicChecks + '\n' +
    craft('presets.md', '题材可以自由命名', '## 建卡与查看') +
    '\n玩家的开团约定\n' +
    JSON.stringify({ genre, scale, volumeLength, angle, premise })
  )
}

export function decodeOpening(raw, input) {
  const d = structuredReply(raw)
  const title = boundedText(d.title, '作品名', 80)
  const setting = boundedText(d.setting, '世界约定', 8000)
  const opening = {
    volume: boundedText(d.volume, '卷名', 120),
    chapter: boundedText(d.chapter, '章名', 120),
    text: boundedText(d.scene, '开场', 24000),
  }
  const { choices, checks } = decodeScene(
    JSON.stringify({ scene: opening.text, choices: d.choices, checks: d.checks, changes: [] }),
  )
  if (!Array.isArray(d.fields) || d.fields.length < 1 || d.fields.length > 32)
    throw Error('开局需要一张有效的角色卡')
  const rows = [],
    facts = []
  for (const f of d.fields) {
    const group = boundedText(f.group, '卡片分栏', 80),
      label = boundedText(f.label, '卡项名', 80),
      v = f.value
    if (rows.some((r) => r.group === group && r.label === label))
      throw Error('卡项重复')
    const key = 'player.field.' + (rows.length + 1)
    const value =
      typeof v === 'string'
        ? boundedText(v, '卡项', 500)
        : Number.isSafeInteger(v) && v >= 0
          ? v
          : v &&
              Number.isSafeInteger(v.current) &&
              Number.isSafeInteger(v.max) &&
              0 <= v.current &&
              v.current <= v.max
            ? { current: v.current, max: v.max }
            : null
    if (value === null) throw Error('卡项值无效')
    rows.push({ group, label, key })
    facts.push({ key, value, audience: ['player'] })
  }
  facts.push({ key: 'book.volumeLength', value: volumeLength, audience: ['player'], pinned: true })
  if (checks.length) facts.push({ key: 'desk.checks', value: checks, audience: ['player'] })
  facts.unshift({ key: 'sheet.player', value: rows, audience: ['player'] })
  return {
    title,
    setting: [input.genre, input.scale, '单卷成书目标：' + volumeLength, input.premise, setting]
      .filter(Boolean)
      .join('\n\n'),
    opening,
    choices,
    facts,
  }
}

export function playPrompt(state, references = [], discoveries = []) {
  const context = {
    volume: state.pending?.newVolume || state.scenes.at(-1)?.volume,
    recent: state.scenes
      .slice(-4)
      .map((p) => p.context)
      .filter(Boolean),
    references,
    discoveries,
    card: state.fields.map(({ key, group, label, value }) => ({ key, group, label, value })),
    setting: state.setting?.slice(0, 10000),
    memory: [
      ...(state.memory || []).filter((f) => f.pinned),
      ...(state.memory || []).filter((f) => !f.pinned).slice(-48),
    ].map((f) => f.value),
    companions: state.companions,
    chapter: state.pending?.newVolume ? undefined : state.scenes.at(-1)?.chapter,
    action: state.pending,
  }
  return (
    '你是中文单人跑团的公开叙述者。根据提供的实际行动、已知资源及已有骰点写后果。写到已提交行动与条件分支的后果落地。重要交锋写足反应，普通检修、等待或赶路可以一笔带过，跨到值得玩家决定的一刻。保留玩家对白。不得另掷骰或替玩家决定。只使用给出的材料，无需调用工具。\n' +
    '只返回 JSON 对象，含 scene（现场正文，不含菜单），choices（三个做法不同的具体行动字符串，自定义项由客户端补），changes（已发生的数值增减，数组成员仅含 key 与整数 delta，无变化填 []）。仅能调整卡上已经存在的数字或 current/max 资源。不要擅自补齐未知属性。\n' +
    '新结识且已知道姓名的配角可列在 contacts（姓名字符串数组）。可附 memories（本幕新确认、主角知道的承诺、线索、人物关系，短句数组）和 cardUpdates（新增物品/手艺、已改变的文字状态，元素仅含 group,label,value）。正文回答了卡片上待定的事项，就按原 group 和 label 覆写该项，包括成功、错过或交接。已有数值只用 changes。无需变化时留空。\n' +
    '只有现场已经进入另一段独立经历时，才用 chapter 给新单元一个无剧透的公开章名。上一件事的常规步骤、普通换场或一次选择仍在原章，省略 chapter 即沿用原章。可附 beat={focus,outcome}。focus 沿用本卷同一局部问题的短名称；outcome 摘录 scene 中一句已经发生的公开变化。只记结果，续幕将据此判断是否仍在原地。旧事回扣时，references 中的 quote 才是当时原话；只有 summary 时只作转述。cited 是本幕实际使用的 references 的 key 数组。玩家知道的往事也要按配角各自所知演绎。新出现的重要承诺或对白可附 recollections 数组，每项 {summary,people,places,heardBy,quote,promise}。quote 为 scene 中唯一的连续原句；heardBy 只列此句明确听见的配角 ID，不清楚就留空。公开和私下谈话分别写。promise 可省略，未兑现填 open，已兑现填 fulfilled。\n' +
    publicChecks + '\n新卷从已发生的后果切入。\n' +
    '有人作证时把“谁亲历哪件事、谁听谁转述”写进 summary；heardBy 包含实际说出这段话的具名角色。只依据本幕演出的内容登记新记忆。若玩家请知情者复述原话且现场材料已经核实，请让这句话逐字出现在对白中，读清 summary 里是谁向谁承诺。已明确兑现旧承诺时，可用 settled 数组给出 references 中该承诺的 key。到达新地点时用 location 写玩家已确认的地名，供下次重逢取材。\n' +
    '写完 scene 再拟菜单。先让被问的人实际回答，让已承诺去做的事落到结果；把道具持有人、人物是否已经抵达、亲耳听见与转述分别核对。选项里用到的新证据必须先在 scene 中让玩家看见或听见。删掉上一幕已经证伪或已经执行完的办法。若正文中呈现了 discoveries 中的事实，附 reveals 数组，每项 {index,excerpt}，index 从 1 开始，excerpt 是本幕正文中呈现这件事的完整原句。\n' +
    craft('roles.md', '一次出场的人物', '\u0000') +
    '\n' +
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
  const { memories = [], cardUpdates = [] } = data
  if (
    !Array.isArray(memories) ||
    memories.length > 8 ||
    memories.some(
      (x) => typeof x !== 'string' || !x.trim() || x.length > 500,
    ) ||
    !Array.isArray(cardUpdates) ||
    cardUpdates.length > 12
  )
    throw Error('公开状态记录格式无效')
  const contacts = data.contacts ?? []
  const cited = data.cited ?? [],
    recollections = data.recollections ?? [],
    settled = data.settled ?? []
  if (
    !Array.isArray(cited) ||
    cited.length > 16 ||
    cited.some((x) => typeof x !== 'string') ||
    !Array.isArray(settled) ||
    settled.length > 8 ||
    settled.some((x) => typeof x !== 'string') ||
    !Array.isArray(recollections) ||
    recollections.length > 8 ||
    recollections.some(
      (m) =>
        !m ||
        typeof m.summary !== 'string' ||
        !m.summary.trim() ||
        m.summary.length > 500 ||
        !Array.isArray(m.heardBy),
    )
  )
    throw Error('旧事或听众格式无效，请重试')
  if (
    !Array.isArray(contacts) ||
    contacts.length > 8 ||
    contacts.some(
      (x) =>
        typeof x !== 'string' ||
        !x.trim() ||
        x.length > 80 ||
        ['gm', 'player', '*'].includes(x.trim()),
    )
  )
    throw Error('配角姓名格式无效')
  const checks = data.checks ?? []
  if (
    !Array.isArray(checks) ||
    checks.length > choices.length ||
    checks.some(
      (c) =>
        !choices.includes(c?.choice) ||
        ![0, 2, 4, 6].includes(c.rank) ||
        !Number.isInteger(c.modifier) ||
        Math.abs(c.modifier) > 5 ||
        ![8, 12, 16, 20].includes(c.dc) ||
        typeof c.stakes !== 'string' ||
        !c.stakes.trim() ||
        typeof c.basis !== 'string' ||
        !c.basis.trim(),
    )
  )
    throw Error('选项的检定建议无效，请重试')
  return {
    scene: data.scene.trim(),
    beat: data.beat,
    chapter: data.chapter == null ? undefined : boundedText(data.chapter, '公开章名', 120),
    reveals: Array.isArray(data.reveals) ? data.reveals.filter(r =>
      Number.isSafeInteger(r?.index) && r.index > 0 && typeof r.excerpt === 'string' &&
      r.excerpt.trim() && data.scene.includes(r.excerpt)) : [],
    choices,
    changes: data.changes,
    memories,
    cited,
    recollections,
    settled,
    location:
      data.location == null
        ? undefined
        : boundedText(data.location, '地点', 100),
    cardUpdates,
    contacts: [...new Set(contacts.map((x) => x.trim()))],
    checks,
  }
}

export function editorialInput(state, volume, selected) {
  const all = state.scenes.filter((p) => p.volume === volume)
  if (selected !== undefined && !Array.isArray(selected))
    throw Error('所选素材格式无效')
  const pages =
    selected === undefined ? all : all.filter((p) => selected.includes(p.slot))
  if (selected !== undefined && pages.length !== selected.length)
    throw Error('所选素材已变化，请刷新')
  if (!pages.length) throw Error('本卷还没有实录')
  const earlier = new Set(all.slice(0, all.indexOf(pages[0])).map(p => p.slot))
  const previous = state.chapters?.filter(p => p.volume === volume && p.sources?.length &&
    p.sources.every(s => earlier.has(s.slot))).at(-1)
  const parts = []
  const limit = 24000
  let part = ''
  for (const page of pages) {
    const excerpt = page.intent
      ? '玩家的行动和原话（以随后的实录为准）\n' + page.intent + '\n现场\n' + page.text
      : page.text
    if (part && part.length + excerpt.length > limit) {
      parts.push(part)
      part = ''
    }
    for (const paragraph of excerpt.split('\n')) {
      // Preserve the complete source, including long paragraphs and astral characters.
      for (const char of paragraph + '\n') {
        if (part.length + char.length > limit) {
          parts.push(part)
          part = ''
        }
        part += char
      }
    }
    part += '\n'
  }
  if (part.trim()) parts.push(part)
  const instructions =
      '将以下亲历场景重组为一章中文轻小说，保持视角与人物声音一致，保留关键对白。只返回一个 JSON 对象，text 字段放完整小说正文，用换行分段。去掉菜单、骰值和界面提示，忠于已发生的事实。全部素材已附在下方。\n\n' +
      '本卷单卷目标：' + volumeLength +
      '。一个独立叙事单元成一章，保留关键行动、选择、转折与余韵。素材不足时如实写试读稿。' +
      '\n本卷此前定稿的最后一段（仅供衔接）：' +
      (previous?.text || '').slice(-900) + '\n' +
      craft('writing.md', '对照这卷约定的目标', '## 首读、核实和交稿') +
      '\n' +
      craft('writing.md', '1. 从头只读成稿', '3. 定稿时') +
      '\n公开写作约定\n' +
      (state.setting || '').slice(0, 8000) +
      '\n'
  const prompts = parts.map((text, i) => instructions +
    (parts.length > 1 ? '当前是同一章的第 ' + (i + 1) + '/' + parts.length +
      ' 段素材。仅写本段，不加章题；中间段接续行动，最后一段再收束。\n' : '') +
    '\n公开场景\n' + text)
  return { sources: pages.map(p => ({ slot: p.slot, revision: p.source })),
    prompt: prompts[0], continuations: prompts.slice(1) }
}
