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
function shelf() {
  $('#context').textContent = '本地书架　 /　 v' + state.version
  main.innerHTML =
    '<div class="shelf"><div class="page-head"><div><small>LIBRARY</small><h1>我的书架<span>。</span></h1></div>' +
    '<div class="shelf-actions">' +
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
  const groups = Map.groupBy(state.book.fields, (x) => x.group)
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
    '<aside class="card"><small>CHARACTER SHEET</small><h2>主角手册</h2>' +
    (blocks || '<p>旧存档尚未编入角色卡。</p>') +
    '</aside>'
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
    '</div><div class="rule"></div>' +
    (p
      ? p.private
        ? '<p>这一幕有幕后结算，请先用独立 Skill 完成。</p>'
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
        '<details id="dice"><summary>本地 d20 检定</summary><label><input type="checkbox" id="roll-on"> 本次行动掷骰</label><label>难度 <select id="dc">' +
        [8, 12, 16, 20].map((n) => option(n, n, 12)).join('') +
        '</select></label><label>熟练度 <select id="rank">' +
        [0, 2, 4, 6].map((n) => option(n, '+' + n, 0)).join('') +
        '</select></label><label>成功与失败的后果<input id="stakes" placeholder="例如：成功赶上船，失败留在岸上"></label></details>' +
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
    '</div></article></div>'
  )
}
function edit() {
  const v = state.book,
    vols = [...new Set(v.scenes.map((p) => p.volume))],
    vol = volume()
  const draft = state.draft,
    here = draft?.volume === vol && draft?.branch === v.branch
  return (
    '<article class="editor"><small>MANUSCRIPT</small><h1>卷末编写</h1><label>取材卷 <select id="volume">' +
    vols.map((x) => option(x, x, vol)).join('') +
    '</select></label><p>从本卷 ' +
    v.scenes.filter((x) => x.volume === vol).length +
    ' 幕公开实录整理章节，生成后可以先读草稿。</p>' +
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
const routeNames = {
  inherit: '沿用现有 CLI',
  subscription: 'Claude 官方订阅',
  custom: '自定义供应商',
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
          (provider === 'claude'
            ? ' · ' + esc(routeNames[cfg.connection?.mode || 'inherit'])
            : '') +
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
  let host = pref.provider,
    secret = '',
    authenticating = false
  const cfg = () => (draft[host] ??= {})
  const conn = () => (cfg().connection ??= { mode: 'inherit' })
  function draw() {
    const h = state.hosts[host],
      settings = cfg(),
      model = settings.model || ''
    const isClaude = host === 'claude',
      c = isClaude ? conn() : {},
      custom = c.mode === 'custom'
    const models =
      isClaude && c.mode === 'subscription'
        ? ['sonnet', 'opus', 'haiku'].map((id) => ({ id, label: id }))
        : h.models
    const levels = isClaude
      ? h.efforts
      : (models.find((x) => x.id === model)?.efforts ?? h.efforts)
    const customModel = custom || (model && !models.some((x) => x.id === model))
    const fields = $('#profile-fields')
    fields.innerHTML =
      '<div class="form-fields"><label>Agent 宿主<select id="provider">' +
      ['codex', 'claude'].map((x) => option(x, hostName(x), host)).join('') +
      '</select></label>' +
      (isClaude
        ? '<label>Claude 接入方式<select id="route">' +
          Object.entries(routeNames)
            .map(([k, v]) => option(k, v, c.mode))
            .join('') +
          '</select></label>'
        : '') +
      (c.mode === 'subscription'
        ? '<div><button type="button" id="login">登录官方订阅</button> <button type="button" id="check-login">检查登录状态</button><p id="auth-status" role="status"></p></div>'
        : '') +
      (custom
        ? '<label>供应商 Base URL<input required id="endpoint" type="url" placeholder="https://你的供应商/anthropic" value="' +
          esc(c.endpoint) +
          '"></label>' +
          '<label>鉴权方式<select id="auth">' +
          option('bearer', 'Bearer Token', c.auth || 'bearer') +
          option('apiKey', 'x-api-key', c.auth) +
          '</select></label>' +
          '<label>供应商密钥<input id="secret" type="password" autocomplete="new-password" placeholder="' +
          (c.keyId ? '已保存，留空继续使用' : '输入供应商提供的密钥') +
          '"></label>'
        : '') +
      '<label ' +
      (custom ? 'hidden' : '') +
      '>模型<select id="models">' +
      option('', '沿用 CLI 当前模型', model) +
      models.map((m) => option(m.id, m.label, model)).join('') +
      option('__custom', '自行输入模型 ID', customModel ? '__custom' : null) +
      '</select></label>' +
      '<label id="custom-row" ' +
      (customModel ? '' : 'hidden') +
      '>模型 ID<input id="model-id" placeholder="输入供应商支持的模型 ID" value="' +
      esc(model) +
      '"></label>' +
      '<label>推理强度（effort）<select id="effort">' +
      option('', '沿用 CLI 默认', settings.effort || '') +
      levels.map((x) => option(x, x, settings.effort)).join('') +
      '</select></label>' +
      '<p class="muted">' +
      esc(
        h.error ||
          (isClaude
            ? c.mode === 'inherit'
              ? '使用本机 Claude Code 已配置的账号或供应商。'
              : custom
                ? '使用兼容 Anthropic Messages 的地址。effort 最终由该服务执行。'
                : '在浏览器完成登录，订阅凭据由 Claude Code 管理。'
            : '已知模型显示其支持的档位，自定义模型的档位由 CLI 验证。'),
      ) +
      '</p></div>'
    $('#provider').onchange = (e) => {
      host = e.target.value
      draw()
    }
    if (isClaude)
      $('#route').onchange = (e) => {
        const mode = e.target.value
        cfg().connection = { ...c, mode }
        cfg().model = ''
        cfg().effort = ''
        draw()
      }
    if (custom) {
      $('#secret').value = secret
      $('#secret').oninput = (e) => {
        secret = e.target.value
      }
      $('#endpoint').oninput = (e) => {
        c.endpoint = e.target.value
      }
      $('#auth').onchange = (e) => {
        c.auth = e.target.value
      }
    }
    if (c.mode === 'subscription') {
      async function authorize(login) {
        if (authenticating) return
        authenticating = true
        const status = $('#auth-status')
        status.textContent = login ? '请在浏览器中完成登录…' : '正在检查…'
        $('#save').disabled = true
        fields.inert = true
        try {
          const r = await window.desk.call(
            login ? 'subscription-login' : 'subscription-status',
          )
          status.textContent = r.signedIn
            ? '官方订阅已登录'
            : '尚未登录官方订阅'
        } catch {
          status.textContent = '未能完成登录，请重新尝试'
        } finally {
          authenticating = false
          $('#save').disabled = false
          fields.inert = false
        }
      }
      $('#login').onclick = () => authorize(true)
      $('#check-login').onclick = () => authorize(false)
    }
    $('#models').onchange = (e) => {
      const id = e.target.value
      settings.model = id === '__custom' ? '' : id
      settings.effort = ''
      if (id === '__custom') {
        $('#custom-row').hidden = false
        $('#model-id').value = ''
        $('#model-id').focus()
        if (!isClaude)
          $('#effort').innerHTML =
            option('', '沿用 CLI 默认', '') +
            h.efforts.map((x) => option(x, x, '')).join('')
      } else draw()
    }
    $('#model-id').oninput = (e) => {
      settings.model = e.target.value
    }
    $('#effort').onchange = (e) => {
      settings.effort = e.target.value
    }
  }
  form(
    creating ? '开团前选择主持' : roleName(role),
    (creating
      ? '<label>本次作品名<input name="title" value="回潮站夜话" maxlength="80" required></label>'
      : '') +
      '<div id="profile-fields"></div><p role="alert" id="profile-error"></p>',
    creating ? '开始游玩' : '保存配置',
    async (data) => {
      if (authenticating || busy) return
      const input = { provider: host, ...cfg() }
      if (host === 'claude' && conn().mode === 'custom') input.secret = secret
      if ($('#models').value === '__custom' && !$('#model-id').value.trim()) {
        $('#model-id').focus()
        return
      }
      $('#save').disabled = true
      const ok = creating
        ? await task('create', { title: data.get('title'), gm: input })
        : await task('profile', {
            book: state.active,
            scope: defaults ? 'defaults' : 'book',
            role,
            ...input,
          })
      $('#save').disabled = false
      if (ok) {
        secret = ''
        modal.close()
        if (creating) {
          goBook()
          render()
        }
      } else $('#profile-error').textContent = bar.textContent
    },
  )
  const cleanup = () => {
    if (authenticating) window.desk.call('stop')
    $('#form-body').replaceChildren()
    onForm = null
    secret = ''
  }
  modal.addEventListener('close', cleanup, { once: true })
  draw()
}
function render() {
  if (!state?.book) {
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
    { play, history, editor: edit, agents }[tab]() +
    '</div>'
}
async function act(intent) {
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
      dc: Number($('#dc').value),
      rank: Number($('#rank').value),
    }
  }
  await task('play', { ...stamp(), intent, roll }, '正在保存行动…', true)
}
function goBook() {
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
  if (a === 'choose') return act(state.book.choices[Number(el.dataset.index)])
  if (a === 'free') return $('#intent').focus()
  if (a === 'send') return act($('#intent').value)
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
      task('draft', { ...stamp(), volume: volume() }, '编辑正在准备素材…', true)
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
