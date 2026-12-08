const $ = (s) => document.querySelector(s)
const main = $('#app'),
  bar = $('#bar'),
  modal = $('#modal')
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
const paras = (s) =>
  String(s)
    .split(/\n+/)
    .filter(Boolean)
    .map((p) => '<p>' + esc(p) + '</p>')
    .join('')
const attr = (name, value) => ' data-' + name + '="' + esc(value) + '"'
const button = (text, action, extra = '') =>
  '<button data-action="' +
  action +
  '" ' +
  extra +
  '>' +
  esc(text) +
  '</button>'
const option = (value, label, chosen) =>
  '<option value="' +
  esc(value) +
  '"' +
  (chosen === value ? ' selected' : '') +
  '>' +
  esc(label) +
  '</option>'
let state,
  tab = 'play',
  busy = false,
  selectedVolume,
  focusScene,
  onForm,
  freeText = ''
const volume = () => selectedVolume || state.book?.scenes.at(-1)?.volume
const roleName = (role) => (role === 'gm' ? '游玩主持' : '成文编辑')
const hostName = (provider) => (provider === 'codex' ? 'Codex' : 'Claude Code')
function message(s, stop = false) {
  bar.innerHTML = esc(s) + (stop ? button('停止生成', 'stop') : '')
  bar.hidden = !s
}
window.desk.status((s) => message(s, true))
function stamp() {
  return {
    book: state.active,
    branch: state.book.branch,
    head: state.book.head,
  }
}
async function task(name, data = {}, label = '', cancellable = false) {
  if (busy) return false
  busy = true
  main.inert = true
  message(label || '正在读取…', cancellable)
  try {
    state = await window.desk.call(name, data)
    message('')
    if (name === 'play') freeText = ''
    if (name === 'accept-opening') {
      setupBrief = undefined
      goBook()
    }
    render()
    return true
  } catch (e) {
    try {
      state = await window.desk.call('state')
      render()
    } catch {
      /* Keep the last readable view. */
    }
    message(
      e.message.replace(
        /^Error invoking remote method '[^']+': (Error: )?/,
        '',
      ),
    )
    return false
  } finally {
    main.inert = false
    busy = false
  }
}
function form(title, body, accept, fn) {
  $('#form-body').innerHTML = '<h2>' + esc(title) + '</h2>' + body
  $('#save').textContent = accept
  onForm = fn
  modal.showModal()
}
$('#close').onclick = () => modal.close()
$('#form').onsubmit = (e) => {
  e.preventDefault()
  onForm(new FormData(e.target))
}
function cover(title) {
  return (
    '<div class="cover" aria-hidden="true"><div class="cover-type">潮 汐 文 库</div><div class="cover-art"></div><strong>' +
    esc(title) +
    '</strong><i>NovelRPG</i></div>'
  )
}
let setupBrief,
  actor = 'player',
  inventoryOnly = false
function setupView() {
  const draft = state.setup,
    brief = setupBrief || draft?.brief || {},
    seed = draft?.seed
  const genres = ['都市奇谈', '日式奇幻 · 异世界魔法', '科幻', '武侠', '校园日常', '自定或混合题材']
  const sel = (id, items, selected) =>
    '<select id="' +
    id +
    '">' +
    items.map((x) => option(x, x, selected)).join('') +
    '</select>'
  const fields = seed?.facts.find((f) => f.key === 'sheet.player')?.value || []
  return (
    '<article class="editor setup"><h1>共创开团</h1><label>从哪里开始 ' +
    sel(
      'angle',
      ['从世界观出发', '从人物关系出发', '请主持直接开场'],
      brief.angle,
    ) +
    '</label>' +
    '<label>题材 ' +
    sel(
      'genre',
      genres,
      genres.includes(brief.genre)
        ? brief.genre
        : brief.genre
          ? genres.at(-1)
          : genres[0],
    ) +
    '</label>' +
    '<input id="genre-own" aria-label="自定义题材" placeholder="例如：太空歌剧 × 校园悬疑" value="' +
    esc(brief.genre && !genres.includes(brief.genre) ? brief.genre : '') +
    '">' +
    '<label>全书卷数 ' +
    sel('scale', ['1 卷短篇', '4–8 卷中篇', '6–8 卷中篇', '不限卷长篇'], brief.scale) +
    '</label>' +
    '<label>单卷正文目标 <input id="volume-length" list="volume-lengths" maxlength="80" value="' +
    esc(brief.volumeLength || '8–12 万汉字') +
    '"><datalist id="volume-lengths"><option value="8–12 万汉字"><option value="篇幅随故事"></datalist></label>' +
    '<label>自带设定、主角或文风（可选）<textarea id="premise" rows="3" maxlength="10000" placeholder="例如：我是深空邮局的见习投递员。">' +
    esc(brief.premise) +
    '</textarea></label>' +
    button(seed ? '按上方设定重拟' : '拟定开场与角色卡', 'prepare') +
    (seed
      ? '<div class="rule"></div><h2>' +
        esc(seed.title) +
        '</h2><p>' +
        esc(seed.opening.volume) +
        '</p><div class="prose">' +
        paras(seed.setting) +
        paras(seed.opening.text) +
        '</div><h3>开局角色卡</h3>' +
        fields
          .map((f) => {
            const value = seed.facts.find((item) => item.key === f.key)?.value
            return (
              '<p>' +
              esc(f.label) +
              ' · ' +
              esc(
                typeof value === 'object'
                  ? value.current + '/' + value.max
                  : value,
              ) +
              '</p>'
            )
          })
          .join('') +
        '<ol>' +
        seed.choices.map((x) => '<li>' + esc(x) + '</li>').join('') +
        '<li>都不满意，自行输入</li></ol>' +
        button('采用这份开场', 'accept-opening', 'class="primary"')
      : '') +
    '</article>'
  )
}
function shelf() {
  $('#context').textContent = '本地书架　 /　 v' + state.version
  main.innerHTML =
    '<div class="shelf"><div class="page-head"><div><small>LIBRARY</small><h1>我的书架<span>。</span></h1></div>' +
    '<div class="shelf-actions">' +
    button('共创开团', 'setup') +
    button('开玩前配置', 'defaults') +
    button('打开已有作品', 'open') +
    '</div>' +
    '</div><section class="feature">' +
    cover('回潮站夜话') +
    '<div class="blurb"><small>试玩开篇 · 海滨奇谈</small><h2>回潮站夜话</h2><p>末班船离港之后，断了电的取号机吐出一张船票。日期是明天。</p>' +
    button('以此开篇　→', 'new', 'class="primary"') +
    '</div></section>' +
    '<div class="section-head"><h3>我的作品</h3><span>' +
    state.books.length +
    ' 部</span></div><div class="books">' +
    (state.books
      .map((b) => button(b.title + '　 ↗', 'select', attr('id', b.id)))
      .join('') ||
      '<p class="muted">第一次来书房？可以从上面的候潮室开场，也可以打开已有的 NovelRPG 存档。</p>') +
    '</div></div>'
}
function card() {
  const fields =
    actor === 'player'
      ? state.book.fields
      : state.book.companions?.[actor] || []
  const groups = Map.groupBy(
    inventoryOnly
      ? fields.filter((f) =>
          /背包|装备|持有|物品|道具|库存|行囊|随身|物资/.test(f.group),
        )
      : fields,
    (f) => f.group,
  )
  const blocks = Array.from(
    groups,
    ([group, rows]) =>
      '<section><h4>' +
      esc(group) +
      '</h4>' +
      rows
        .map((f) => {
          const v = f.value
          if (v && Number.isFinite(v.current) && Number.isFinite(v.max)) {
            return (
              '<div class="resource"><label>' +
              esc(f.label) +
              '<b>' +
              esc(v.current) +
              ' / ' +
              esc(v.max) +
              '</b></label><progress value="' +
              esc(v.current) +
              '" max="' +
              esc(Math.max(1, v.max)) +
              '"></progress>' +
              Object.entries(v)
                .filter(([k]) => k !== 'current' && k !== 'max')
                .map(
                  ([k, val]) =>
                    '<small>' + esc(k) + ' · ' + esc(val) + '</small>',
                )
                .join('') +
              '</div>'
            )
          }
          const text =
            typeof v === 'object'
              ? Object.entries(v)
                  .map(([k, x]) => k + ' ' + x)
                  .join(' · ')
              : v
          return (
            '<dl><dt>' + esc(f.label) + '</dt><dd>' + esc(text) + '</dd></dl>'
          )
        })
        .join('') +
      '</section>',
  ).join('')
  return (
    '<aside class="card"><small>CHARACTER SHEET</small><h2>' +
    (actor === 'player' ? '主角手册' : '人物手册') +
    '</h2>' +
    (Object.keys(state.book.companions || {}).length
      ? '<label>查看人物 <select id="actor">' +
        option('player', '主角', actor) +
        Object.keys(state.book.companions)
          .map((x) => option(x, x, actor))
          .join('') +
        '</select></label>'
      : '') +
    button(inventoryOnly ? '完整角色卡' : '只看背包', 'inventory') +
    (blocks ||
      (inventoryOnly
        ? '<p>卡上暂无单列的物品或装备。</p>'
        : '<p>旧存档尚未编入角色卡。</p>')) +
    '</aside>'
  )
}
function cardValue(v) {
  if (v === null) return '新增'
  if (v && typeof v === 'object')
    return Number.isFinite(v.current)
      ? v.current + '/' + v.max
      : JSON.stringify(v)
  return String(v)
}
function sceneSources(scene) {
  if (!scene?.citations?.length) return ''
  return (
    '<details class="scene-sources"><summary>本幕出处（' +
    scene.citations.length +
    '）</summary>' +
    scene.citations
      .map(
        (m) =>
          '<p><strong>' +
          esc(
            [m.volume, m.chapter].filter(Boolean).join(' · ') || '已确认的事实',
          ) +
          '</strong> <small>版本 ' +
          esc(m.revision.slice(0, 8)) +
          '</small><br>' +
          (m.quote ? '原话　' + esc(m.quote) : '摘要　' + esc(m.summary)) +
          '</p>',
      )
      .join('') +
    '</details>'
  )
}
function play() {
  const v = state.book,
    last = v.scenes.at(-1)
  const choices = v.choices.filter((x) => x !== '都不满意，自行输入')
  const menu = choices
    .map(
      (c, i) =>
        '<button class="choice" data-action="choose"' +
        attr('index', i) +
        '><b>' +
        (i + 1) +
        '</b><span>' +
        esc(c) +
        (v.checks?.some((x) => x.choice === c) ? '　· 检定' : '') +
        '</span></button>',
    )
    .join('')
  const p = v.pending
  return (
    '<div class="spread"><article><small>' +
    esc(last?.volume || '现场') +
    '</small><h1>' +
    esc(last?.chapter || v.title) +
    '</h1>' +
    (last?.intent ? '<blockquote>' + esc(last.intent) + '</blockquote>' : '') +
    (last?.roll
      ? '<p class="roll">d20　' +
        esc(last.roll.raw) +
        '　／　合计 ' +
        esc(last.roll.total) +
        '　·　' +
        esc(last.roll.outcome) +
        '</p>'
      : '') +
    '<div class="prose">' +
    paras(last?.text || '写下你的第一个行动。') +
    '</div>' +
    sceneSources(last) +
    (v.delta?.length
      ? '<p class="roll">' +
        v.delta
          .map(
            (f) =>
              esc(f.label) +
              ' ' +
              esc(cardValue(f.before)) +
              ' → ' +
              esc(cardValue(f.after)),
          )
          .join('　·　') +
        '</p>'
      : '') +
    '<div class="rule"></div>' +
    (p
      ? p.private
        ? '<p>本幕的幕后行动已保存。</p>' +
          button('继续生成这一幕', 'resume', 'class="primary"')
        : '<h3>已保存的行动</h3><p>' +
          esc(p.intent) +
          '</p>' +
          (p.roll
            ? '<p>骰点 ' +
              esc(p.roll.raw) +
              ' · 合计 ' +
              esc(p.roll.total) +
              '</p>'
            : '') +
          button('继续生成这一幕', 'resume', 'class="primary"')
      : '<h3>你的行动</h3><div class="choices">' +
        menu +
        '<button class="choice" data-action="free"><b>' +
        (choices.length + 1) +
        '</b>都不满意，自行输入</button></div><div class="action-box"><label for="intent">自由行动或对白</label><textarea id="intent" rows="2" maxlength="4000" placeholder="你打算怎么做？">' +
        esc(freeText) +
        '</textarea>' +
        '<details id="dice"><summary>本地 d20 检定</summary><label><input type="checkbox" id="roll-on"> 本次行动掷骰</label><label><input type="checkbox" id="hidden-roll"> 暗骰（仅主持看见结果）</label><label>难度 <select id="dc">' +
        [8, 12, 16, 20].map((n) => option(n, n, 12)).join('') +
        '</select></label><label>熟练度 <select id="rank">' +
        [0, 2, 4, 6].map((n) => option(n, '+' + n, 0)).join('') +
        '</select></label><label>情境修正 <select id="modifier">' +
        Array.from({ length: 11 }, (_, i) => option(i - 5, i - 5, 0)).join('') +
        '</select></label><label>成功与失败的后果<input id="stakes" placeholder="例如：成功赶上船，失败留在岸上"></label></details>' +
        (Object.keys(v.companions).length
          ? '<label>本幕配角 <select id="performer"><option value="">主持代演</option>' +
            Object.keys(v.companions)
              .map((name) => option(name, name, ''))
              .join('') +
            '</select></label><label id="witness-label" hidden>对方当场看见或听见了什么（可选）<input id="witness" maxlength="600"></label>'
          : '') +
        '<details><summary>下一幕开始新卷</summary><label><input id="new-vol-on" type="checkbox"> 将本行动作为新卷开场</label><label>卷名 <input id="new-vol" maxlength="120" value="第' +
        (new Set(v.scenes.map((x) => x.volume)).size + 1) +
        '卷"></label></details>' +
        button('提交行动', 'send', 'class="primary"') +
        '</div>') +
    '</article>' +
    card() +
    '</div>'
  )
}
function history() {
  const scenes = state.book.scenes,
    selected = scenes.find((p) => p.slot === focusScene) || scenes.at(-1)
  return (
    '<div class="spread history"><section><small>SESSION LOG</small><h2>游历实录</h2>' +
    button('打开作品目录', 'show-work') +
    button('读取最新存档', 'refresh-work') +
    scenes
      .map((s, i) =>
        button(
          String(i + 1).padStart(2, '0') + '　' + s.chapter,
          'scene',
          attr('slot', s.slot) +
            (s.slot === selected?.slot ? ' class="current"' : ''),
        ),
      )
      .join('') +
    '</section><article><small>' +
    esc(selected?.volume) +
    '</small><h1>' +
    esc(selected?.chapter || '暂无实录') +
    '</h1>' +
    (selected?.intent
      ? '<blockquote>' + esc(selected.intent) + '</blockquote>'
      : '') +
    '<div class="prose">' +
    paras(selected?.text || '') +
    '</div>' +
    sceneSources(selected) +
    '</article></div>'
  )
}
function edit() {
  const v = state.book,
    vols = [...new Set(v.scenes.map((p) => p.volume))],
    vol = volume()
  const used = new Set(v.chapters.filter(c => c.volume === vol)
    .flatMap(c => (c.sources || []).map(s => s.slot)))
  const available = v.scenes.filter(p => p.volume === vol && !used.has(p.slot))
  const nextChapter = available.findIndex(p => p.chapter !== available[0].chapter)
  const selected = new Set((nextChapter < 0 ? available : available.slice(0, nextChapter)).map(p => p.slot))
  const han = pages => pages.filter(p => p.volume === vol)
    .reduce((count, p) => count + (p.text.replace(/^ {0,3}#{1,6}(?:[ \t]|$).*$/gm, '').match(/[\p{Unified_Ideograph}〇\uF900-\uFAFF\u{2F800}-\u{2FA1F}]/gu) || []).length, 0)
  const draft = state.draft,
    here = draft?.volume === vol && draft?.branch === v.branch
  return (
    '<article class="editor"><small>MANUSCRIPT</small><h1>卷末编写</h1><label>取材卷 <select id="volume">' +
    vols.map((x) => option(x, x, vol)).join('') +
    '</select></label><p>从本卷 ' +
    v.scenes.filter((x) => x.volume === vol).length +
    ' 幕公开实录整理章节。单卷目标：' + esc(v.volumeLength || '沿用作品已有约定') +
    '。本卷实录 ' + han(v.scenes) + ' 汉字，已定稿 ' + han(v.chapters) +
    ' 汉字。素材不足时可以继续游玩，也可以直接编为短卷。</p>' +
    '<details id="source-list"><summary>选择本章素材</summary>' +
    v.scenes
      .filter((x) => x.volume === vol)
      .map(
        (p, i) =>
          '<label><input type="checkbox" name="source" value="' +
          esc(p.slot) +
          '"' + (selected.has(p.slot) ? ' checked' : '') + '> ' +
          (i + 1) +
          ' · ' +
          esc(p.chapter) +
          '　' +
          esc(p.text.slice(0, 32)) +
          '</label>',
      )
      .join('') +
    '</details>' +
    button(draft ? '重新起草' : '生成章节草稿', 'draft', 'class="primary"') +
    (draft && !here ? '<p>本作另有待采用的草稿，重新起草会替换它。</p>' : '') +
    (here
      ? '<div class="rule"></div><h2>待采用草稿</h2><div class="prose">' +
        paras(draft.text) +
        '</div>' +
        button('命名并采用', 'publish')
      : '') +
    '<div class="rule"></div><h3>已定稿</h3>' +
    v.chapters
      .filter((x) => x.volume === vol)
      .map(
        (c) =>
          '<details><summary>' +
          esc(c.chapter) +
          '</summary><div class="prose">' +
          paras(c.text) +
          '</div></details>',
      )
      .join('') +
    (v.chapters.some((x) => x.volume === vol)
      ? button('导出本卷 Markdown', 'export')
      : '<p class="muted">本卷还没有定稿章节。</p>') +
    '</article>'
  )
}
function agents() {
  const defaults = !state.book

  return (
    '<article class="agents"><h1>' +
    (defaults ? '开玩前配置' : 'Agent 设置') +
    '</h1><p>' +
    (defaults
      ? '设置新作品默认使用的主持和编辑，开团时还可以单独调整。'
      : '分别指定主持和编辑。修改从本作下一次调用生效。') +
    '</p>' +
    roles()
      .map((role) => {
        const pref = (defaults ? state.defaults : state.profiles)[role],
          provider = pref.provider,
          cfg = pref.hosts[provider] || {}
        return (
          '<section class="setting-row"><div><h3>' +
          roleName(role) +
          '</h3><span>' +
          esc(hostName(provider)) +
          '　·　' +
          esc(cfg.model || '沿用 CLI 模型') +
          '　·　' +
          esc(cfg.effort || '默认 effort') +
          '</span></div>' +
          button('配置', 'config', attr('role', role)) +
          '</section>'
        )
      })
      .join('') +
    '<h3>本机命令行</h3>' +
    Object.values(state.hosts)
      .map(
        (h) =>
          '<p>' +
          esc(hostName(h.provider)) +
          '　' +
          esc(h.version || h.error) +
          '</p>',
      )
      .join('') +
    button('重新检测', 'probe') +
    '</article>'
  )
}
function roles() {
  return ['gm', 'editor']
}
function configure(role, creating = false) {
  const defaults = !state.book
  const pref = (defaults ? state.defaults : state.profiles)[role]
  const draft = structuredClone(pref.hosts)
  let host = pref.provider
  const cfg = () => (draft[host] ??= { model: '', effort: '' })
  function draw(customInput = false) {
    const info = state.hosts[host],
      settings = cfg(),
      model = settings.model || ''
    const known = info.models.find((m) => m.id === (model || 'default'))
    const custom = customInput || Boolean(model && !known)
    const levels = known?.efforts ?? info.efforts
    const models = info.models.filter((m) => m.id !== 'default')
    $('#profile-fields').innerHTML =
      '<div class="form-fields"><label>Agent 宿主<select id="provider">' +
      ['codex', 'claude'].map((id) => option(id, hostName(id), host)).join('') +
      '</select></label>' +
      '<label>模型<select id="models">' +
      option('', '沿用 CLI 当前模型', custom ? '__custom' : model) +
      models
        .map((m) =>
          option(
            m.id,
            host === 'claude' && m.label !== m.id
              ? m.label + ' · ' + m.id
              : m.label,
            model,
          ),
        )
        .join('') +
      option('__custom', '自行输入模型 ID', custom ? '__custom' : model) +
      '</select></label>' +
      '<label id="custom-row" ' +
      (custom ? '' : 'hidden') +
      '>模型 ID<input id="model-id" value="' +
      esc(model) +
      '" placeholder="输入当前 CLI 支持的模型或别名"></label>' +
      '<label>推理强度（effort）<select id="effort">' +
      option('', '沿用 CLI 默认', settings.effort || '') +
      levels.map((x) => option(x, x, settings.effort)).join('') +
      '</select></label>' +
      '<p class="muted">' +
      esc(info.error || '沿用当前 CLI 的账号和供应商。修改从下一次调用生效。') +
      '</p></div>'
    $('#provider').onchange = (e) => {
      host = e.target.value
      draw()
    }
    $('#models').onchange = (e) => {
      const id = e.target.value
      settings.model = id === '__custom' ? '' : id
      settings.effort = ''
      draw(id === '__custom')
      if (id === '__custom') $('#model-id').focus()
    }
    $('#model-id').oninput = (e) => {
      settings.model = e.target.value.trim()
      const levels =
        info.models.find((m) => m.id === settings.model)?.efforts ??
        info.efforts
      if (!levels.includes(settings.effort)) settings.effort = ''
      $('#effort').innerHTML =
        option('', '沿用 CLI 默认', settings.effort) +
        levels.map((x) => option(x, x, settings.effort)).join('')
    }
    $('#effort').onchange = (e) => {
      settings.effort = e.target.value
    }
  }
  form(
    creating ? '开团前选择主持' : roleName(role) + ' · 模型与 effort',
    (creating
      ? '<label>本次作品名<input name="title" value="回潮站夜话" maxlength="80" required></label>'
      : '') +
      '<div id="profile-fields"></div><p role="alert" id="profile-error"></p>',
    creating ? '开始游玩' : '保存配置',
    async (data) => {
      if ($('#models').value === '__custom' && !$('#model-id').value.trim()) {
        $('#model-id').focus()
        return
      }
      const input = { provider: host, ...cfg() }
      $('#save').disabled = true
      try {
        if (creating) {
          if (!(await task('create', { title: data.get('title'), gm: input })))
            throw Error(bar.textContent)
          goBook()
          render()
        } else {
          const saved = await window.desk.call('profile', {
            book: state.active,
            scope: defaults ? 'defaults' : 'book',
            role,
            ...input,
          })
          if (saved.active === state.active) {
            state.defaults = saved.defaults
            state.profiles = saved.profiles
          }
          if (tab === 'agents' || tab === 'defaults') render()
          else quickLabel()
        }
        modal.close()
      } catch (e) {
        $('#profile-error').textContent = e.message
      } finally {
        $('#save').disabled = false
      }
    },
  )
  draw()
}
function quickLabel() {
  const el = $('#quick-model'),
    role = tab === 'editor' ? 'editor' : 'gm'
  el.hidden = !state?.book
  if (el.hidden) return
  const p = state.profiles[role],
    cfg = p.hosts[p.provider] || {}
  const m = state.hosts[p.provider].models.find((m) => m.id === cfg.model)
  el.textContent =
    hostName(p.provider) +
    ' · ' +
    (m?.label || cfg.model || '默认模型') +
    ' · ' +
    (cfg.effort || '默认 effort') +
    ' ▾'
  el.title = '调整' + roleName(role) + '的模型和 effort'
}
$('#quick-model').onclick = () => configure(tab === 'editor' ? 'editor' : 'gm')
function usagePanel() {
  const book = state.book
  const rows = book.usage || []
  const current = book.pending?.newVolume || book.scenes.at(-1)?.volume
  function row(label, group) {
    const calls = group.reduce((n, r) => n + r.calls, 0)
    const cells = ['input', 'output', 'cached']
      .map((key) => {
        const known = group.reduce((n, r) => n + r[key + '_known'], 0)
        const sum = group.reduce((n, r) => n + (r[key] || 0), 0)
        const amount = known ? sum.toLocaleString('zh-CN') : '—'
        return (
          '<td>' +
          amount +
          (known < calls
            ? '<small>　' + (calls - known) + ' 次未报告</small>'
            : '') +
          '</td>'
        )
      })
      .join('')
    return (
      '<tr><th scope="row">' +
      esc(label) +
      '</th>' +
      cells +
      '<td>' +
      calls +
      '</td></tr>'
    )
  }
  return (
    '<article class="usage"><h1>Token 用量</h1><table><thead><tr><th>范围</th><th>输入</th><th>输出</th><th>命中缓存</th><th>调用次数</th></tr></thead><tbody>' +
    row('本书', rows) +
    row(
      '本卷 · ' + (current || '待开篇'),
      rows.filter((r) => r.volume === current),
    ) +
    rows
      .filter((r) => r.volume !== current)
      .map((r) => row(r.volume, [r]))
      .join('') +
    '</tbody></table><p>输入包含命中缓存的 token。从 0.1.6 开始，按宿主实际报告累计本客户端的创作调用，含重新生成。旧版用量无法回填。</p></article>'
  )
}
function render() {
  quickLabel()
  if (!state?.book) {
    if (tab === 'setup') {
      main.innerHTML =
        '<div class="workspace">' +
        button('返回书架', 'back-shelf') +
        setupView() +
        '</div>'
      $('#genre-own').hidden = $('#genre').value !== '自定或混合题材'
      return
    }
    if (tab === 'defaults') {
      $('#context').textContent = '本地书架 / 新作品默认设置'
      main.innerHTML =
        '<div class="workspace">' +
        button('返回书架', 'back-shelf') +
        agents() +
        '</div>'
      return
    }
    return shelf()
  }
  $('#context').textContent = state.book.branch + '　 /　 ' + state.book.title
  const tabs = {
    play: '游玩现场',
    history: '历史实录',
    editor: '卷末编写',
    agents: 'Agent 设置',
    usage: 'Token 用量',
  }
  main.innerHTML =
    '<div class="workspace"><nav aria-label="作品工作区">' +
    Object.entries(tabs)
      .map(([k, n]) =>
        button(
          n,
          'tab',
          attr('tab', k) + (tab === k ? ' aria-current="page"' : ''),
        ),
      )
      .join('') +
    '</nav>' +
    { play, history, editor: edit, agents, usage: usagePanel }[tab]() +
    '</div>'
}
async function act(intent, suggestion) {
  if (!intent?.trim()) {
    $('#intent')?.focus()
    return
  }
  let roll
  if ($('#roll-on')?.checked) {
    const stakes = $('#stakes').value.trim()
    if (!stakes) {
      $('#dice').open = true
      $('#stakes').focus()
      return
    }
    roll = {
      stakes,
      hidden: $('#hidden-roll').checked,
      dc: Number($('#dc').value),
      rank: Number($('#rank').value),
      modifier: Number($('#modifier').value),
    }
  }
  const newVolume = $('#new-vol-on')?.checked
    ? $('#new-vol').value.trim()
    : undefined
  const send = (roll) =>
    task(
      'play',
      {
        ...stamp(),
        intent,
        roll,
        newVolume,
        performer: $('#performer')?.value,
        witnessed: $('#witness')?.value,
      },
      '正在保存行动…',
      true,
    )
  if (!roll && suggestion) {
    form(
      '行动前的公开判定',
      '<p>' +
        esc(suggestion.stakes) +
        '</p><p>' +
        esc(suggestion.basis) +
        '</p><p>d20 · 熟练 ' +
        esc(suggestion.rank) +
        ' · 情境 ' +
        esc(suggestion.modifier) +
        ' · 难度 ' +
        esc(suggestion.dc) +
        '</p>',
      '接受并掷骰',
      () => {
        modal.close()
        send(suggestion)
      },
    )
    return
  }
  return send(roll)
}
function goBook() {
  actor = 'player'
  inventoryOnly = false
  tab = 'play'
  selectedVolume = undefined
  focusScene = undefined
  freeText = ''
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('button[data-action]')
  if (!el) return
  const a = el.dataset.action
  if (a === 'stop') {
    await window.desk.call('stop')
    return
  }
  if (busy) return
  if (a === 'setup') {
    tab = 'setup'
    render()
    return
  }
  if (a === 'prepare') {
    const genre =
      $('#genre').value === '自定或混合题材'
        ? $('#genre-own').value.trim()
        : $('#genre').value
    setupBrief = {
      genre,
      scale: $('#scale').value,
      volumeLength: $('#volume-length').value.trim() || '8–12 万汉字',
      angle: $('#angle').value,
      premise: $('#premise').value,
    }
    if (!genre) {
      $('#genre-own').focus()
      return
    }
    return task('prepare', setupBrief, '主持正在准备开场与角色卡…', true)
  }
  if (a === 'accept-opening') return task(a, { id: state.setup.id })
  if (a === 'show-work') return task(a, { book: state.active })
  if (a === 'refresh-work') return task('state')
  if (a === 'defaults') {
    tab = 'defaults'
    render()
    return
  }
  if (a === 'back-shelf') {
    tab = 'play'
    render()
    return
  }
  if (a === 'new') return configure('gm', true)
  if (a === 'open' || a === 'select') {
    goBook()
    await task(a, { id: el.dataset.id })
    return
  }
  if (a === 'tab') {
    tab = el.dataset.tab
    message('')
    render()
    return
  }
  if (a === 'choose') {
    const choice = state.book.choices[Number(el.dataset.index)]
    return act(
      choice,
      state.book.checks?.find((x) => x.choice === choice),
    )
  }
  if (a === 'free') return $('#intent').focus()
  if (a === 'inventory') {
    inventoryOnly = !inventoryOnly
    render()
    return
  }
  if (a === 'send') {
    const value = $('#intent').value.trim()
    if (['看角色卡', '查看角色卡', '看背包', '只看背包'].includes(value)) {
      inventoryOnly = value.includes('背包')
      actor = 'player'
      freeText = ''
      render()
      document.querySelector('.card')?.scrollIntoView({ block: 'nearest' })
      return
    }
    const menu = state.book.choices
    if (menu.length && /^\d+$/.test(value)) {
      const choice = menu[Number(value) - 1]
      if (!choice) {
        message('请选择本幕已列出的编号')
        return
      }
      if (choice === '都不满意，自行输入') {
        freeText = ''
        $('#intent').value = ''
        $('#intent').focus()
        return
      }
      return act(
        choice,
        state.book.checks?.find((x) => x.choice === choice),
      )
    }
    return act(
      value,
      state.book.checks?.find((x) => x.choice === value),
    )
  }
  if (a === 'resume')
    return task('play', stamp(), '正在续写已保存的行动…', true)
  if (a === 'scene') {
    focusScene = el.dataset.slot
    render()
    return
  }
  if (a === 'probe') return task('probe')
  if (a === 'config') return configure(el.dataset.role)
  if (a === 'draft') {
    const run = () =>
      task(
        'draft',
        {
          ...stamp(),
          volume: volume(),
          slots: [
            ...document.querySelectorAll('input[name=source]:checked'),
          ].map((el) => el.value),
        },
        '编辑正在准备素材…',
        true,
      )
    if (state.draft)
      return form(
        '替换当前草稿？',
        '<p>已定稿章节仍可在下方阅读。</p>',
        '重新起草',
        () => {
          modal.close()
          run()
        },
      )
    return run()
  }
  if (a === 'publish')
    return form(
      '为章节命名',
      '<label>章节名<input name="chapter" value="第' +
        (state.book.chapters.filter((c) => c.volume === volume()).length + 1) +
        '章" required maxlength="120"></label>',
      '采用为定稿',
      (d) => {
        modal.close()
        task('publish', { ...stamp(), chapter: d.get('chapter') })
      },
    )
  if (a === 'export') return task('export', { volume: volume() })
})
document.addEventListener('change', (e) => {
  if (e.target.id === 'performer') $('#witness-label').hidden = !e.target.value
  if (e.target.id === 'genre')
    $('#genre-own').hidden = e.target.value !== '自定或混合题材'
  if (e.target.id === 'actor') {
    actor = e.target.value
    inventoryOnly = false
    render()
  }
  if (e.target.id === 'volume') {
    selectedVolume = e.target.value
    render()
  }
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'intent') freeText = e.target.value
})
$('#home').onclick = () => {
  if (!busy) {
    goBook()
    task('shelf')
  }
}
task('state')
