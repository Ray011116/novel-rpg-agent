import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { openingPlans, hostTurn } from '../core/hosting.js'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, rename, mkdir, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { addUserBinPaths } from '../core/platform.js'
import { cleanProfile, checkProfile, discover, generate } from '../core/cli.js'
import { metered } from '../core/usage.js'
import {
  decodeManuscript,
  editorialInput,
  openingPrompt,
  decodeOpening,
  work,
} from '../core/story.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const entry = fileURLToPath(new URL('../ui/index.html', import.meta.url))
const roles = ['gm', 'editor']
const blank = () => ({
  provider: hosts.codex.error && !hosts.claude.error ? 'claude' : 'codex',
  hosts: {},
})
let win,
  store,
  hosts,
  storeFile,
  busy = false,
  controller
const active = () => store.books.find((b) => b.id === store.active)
const profile = (book, role) => {
  const selected = book.profiles[role]
  return {
    provider: selected.provider,
    ...(selected.hosts[selected.provider] || {}),
  }
}
const notify = (value) => {
  if (win && !win.isDestroyed()) win.webContents.send('status', value)
}
// Settings can be saved while a draft is finishing. Preserve write order.
let lastWrite = Promise.resolve()
function persist() {
  const snapshot = JSON.stringify(store)
  const write = lastWrite.then(async () => {
    await writeFile(storeFile + '.tmp', snapshot, { mode: 0o600 })
    await rename(storeFile + '.tmp', storeFile)
  })
  lastWrite = write.catch(() => {})
  return write
}
async function state() {
  const b = active()
  return {
    version: app.getVersion(),
    hosts,
    defaults: store.defaults,
    setup: store.setup,
    books: store.books.map(({ id, title }) => ({ id, title })),
    active: b?.id,
    profiles: b?.profiles,
    draft: b?.draft,
    book: b ? await work(b.root, 'view') : null,
  }
}
async function register(root, profiles = store.defaults) {
  root = await realpath(root)
  const view = await work(root, 'view')
  let b = store.books.find((b) => b.root === root)
  if (!b) {
    b = {
      id: randomUUID(),
      title: view.title,
      root,
      profiles: structuredClone(profiles),
    }
    store.books.unshift(b)
  }
  store.active = b.id
  await persist()
}
function current(b, input, view) {
  if (
    input.book !== b?.id ||
    input.head !== view.head ||
    input.branch !== view.branch
  )
    throw Error('作品或现场已变化，请刷新')
  return { head: view.head, branch: view.branch, id: randomUUID() }
}
function setProfile(pref, input) {
  const selected =
    hosts[input.provider]?.error && !input.effort
      ? cleanProfile(input)
      : checkProfile(input, hosts)
  const { provider, ...cfg } = selected
  pref.provider = provider
  pref.hosts[provider] = cfg
}
async function operate(name, input) {
  const b = active()
  switch (name) {
    case 'prepare': {
      if (b) throw Error('请从书架准备新作')
      const p = checkProfile(profile({ profiles: store.defaults }, 'gm'), hosts)
      const prompt = openingPrompt(input)
      const brief = {
        genre: input.genre,
        scale: input.scale,
        angle: input.angle,
        premise: input.premise,
      }
      const receipts =
        JSON.stringify(store.pendingOpening?.brief) === JSON.stringify(brief)
          ? store.pendingOpening.receipts
          : []
      const ask = metered(generate, async (receipt) => {
        receipts.push(receipt)
        store.pendingOpening = { brief, receipts }
        await persist()
      })
      const raw = await ask(p, prompt, controller.signal)
      const seed = decodeOpening(raw, input)
      store.setup = {
        id: randomUUID(),
        seed,
        brief,
        receipts: [...receipts],
      }
      await persist()
      break
    }
    case 'accept-opening': {
      if (b || !store.setup || input.id !== store.setup.id)
        throw Error('开团草案已变化')
      const { seed } = store.setup
      const root = path.join(app.getPath('userData'), 'works', randomUUID())
      const p = checkProfile(profile({ profiles: store.defaults }, 'gm'), hosts)
      notify('主持正在准备全书纲和第一卷')
      const receipts = (store.setup.receipts ??= [])
      const ask = metered(generate, async (receipt) => {
        receipts.push(receipt)
        await persist()
      })
      const plans = await openingPlans(p, seed, controller.signal, ask)
      await work(root, 'create', {
        title: seed.title,
        seed: { ...seed, facts: [...seed.facts, ...plans] },
      })
      await work(root, 'usage-add', { volume: seed.opening.volume, receipts })
      delete store.setup
      delete store.pendingOpening
      await register(root)
      break
    }
    case 'show-work': {
      if (!b || input.book !== b.id) throw Error('请选择作品')
      const error = await shell.openPath(b.root)
      if (error) throw Error(error)
      break
    }
    case 'create': {
      const title = String(input.title || '回潮站夜话').trim()
      if (!title || title.length > 80) throw Error('作品名需为 1 至 80 字')
      const root = path.join(app.getPath('userData'), 'works', randomUUID())
      const profiles = structuredClone(store.defaults)
      if (input.gm) setProfile(profiles.gm, input.gm)
      await work(root, 'create', { title })
      await register(root, profiles)
      break
    }
    case 'open': {
      const pick = await dialog.showOpenDialog(win, {
        properties: ['openDirectory'],
        title: '打开含 story.sqlite 的作品目录',
      })
      if (!pick.canceled) await register(pick.filePaths[0])
      break
    }
    case 'select':
      if (!store.books.some((x) => x.id === input.id))
        throw Error('作品不在书架中')
      await work(store.books.find((x) => x.id === input.id).root, 'view')
      store.active = input.id
      await persist()
      break
    case 'shelf':
      store.active = null
      await persist()
      break
    case 'probe':
      hosts = await discover()
      break
    case 'profile': {
      const target =
        input.scope === 'defaults'
          ? store.defaults
          : b && input.book === b.id
            ? b.profiles
            : null
      if (!target || !roles.includes(input.role))
        throw Error('无效的作品或职责')
      setProfile(target[input.role], input)
      await persist()
      return { active: b?.id, defaults: store.defaults, profiles: b?.profiles }
    }
    case 'play': {
      const view = await work(b.root, 'view')
      const stamp = current(b, input, view)
      const p = checkProfile(profile(b, 'gm'), hosts)
      let saved = view
      if (!view.pending) {
        const action = await work(b.root, 'act', {
          ...stamp,
          intent: input.intent,
          newVolume: input.newVolume,
          roll: input.roll,
          performer: input.performer,
          witnessed: input.witnessed,
        })
        saved = await work(b.root, 'view')
        if (saved.head !== action.head || saved.branch !== stamp.branch)
          throw Error('现场已变化，请刷新')
      }
      notify('行动已保存 · 主持正在续写')
      await hostTurn(
        b.root,
        saved,
        p,
        controller.signal,
        generate,
        notify,
        (volume, receipt) =>
          work(b.root, 'usage-add', { volume, receipts: [receipt] }),
      )
      break
    }
    case 'draft': {
      const view = await work(b.root, 'view')
      current(b, input, view)
      const p = checkProfile(profile(b, 'editor'), hosts)
      const { sources, prompt, continuations } = editorialInput(
        view,
        input.volume,
        input.slots,
      )
      notify('编辑正在整理本卷实录')
      const ask = metered(generate, (receipt) =>
        work(b.root, 'usage-add', {
          volume: input.volume,
          receipts: [receipt],
        }),
      )
      const sections = [decodeManuscript(await ask(p, prompt, controller.signal))]
      for (const continuation of continuations) {
        const tail = sections.at(-1).slice(-1200)
        const next = continuation + '\n本章上一段结尾（衔接，不复述）：\n' + tail
        sections.push(decodeManuscript(await ask(p, next, controller.signal)))
      }
      const text = sections.join('\n\n')
      b.draft = {
        text,
        sources,
        volume: input.volume,
        branch: view.branch,
        profile: p,
      }
      await persist()
      break
    }
    case 'publish': {
      const view = await work(b.root, 'view')
      const stamp = current(b, input, view)
      if (!b.draft || b.draft.branch !== view.branch)
        throw Error('没有本分支的草稿')
      await work(b.root, 'publish', {
        ...stamp,
        text: b.draft.text,
        volume: b.draft.volume,
        sources: b.draft.sources,
        chapter: input.chapter,
      })
      delete b.draft
      await persist()
      break
    }
    case 'export': {
      const preview = input.preview === true
      const result = await work(b.root, 'export', { volume: input.volume, preview })
      const pick = await dialog.showSaveDialog(win, {
        defaultPath: preview ? '分卷试读稿.md' : '分卷成稿.md',
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      })
      if (!pick.canceled) await writeFile(pick.filePath, result.text)
      break
    }
    default:
      throw Error('未知的工作台操作')
  }
  return state()
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 870,
    minWidth: 780,
    minHeight: 590,
    title: 'NovelRPG · 回声书房',
    backgroundColor: '#f5f2eb',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.on('closed', () => {
    controller?.abort()
    win = null
  })
  win.loadFile(entry)
}
if (!app.requestSingleInstanceLock()) app.quit()
else
  app
    .whenReady()
    .then(async () => {
      const dir = app.getPath('userData')
      await mkdir(dir, { recursive: true })
      storeFile = path.join(dir, 'library-v1.json')
      try {
        store = JSON.parse(await readFile(storeFile, 'utf8'))
      } catch (e) {
        if (e.code !== 'ENOENT') throw e
        store = { books: [], active: null }
      }
      addUserBinPaths()
      hosts = await discover()
      store.defaults ??= { gm: blank(), editor: blank() }
      if ('vault' in store) {
        // Older builds could route Claude to a specific account. Resume using
        // the CLI's own defaults for those profiles after removing that feature.
        for (const group of [
          store.defaults,
          ...store.books.map((b) => b.profiles),
        ]) {
          for (const pref of Object.values(group || {})) {
            const cfg = pref.hosts?.claude
            if (cfg?.connection?.mode && cfg.connection.mode !== 'inherit') {
              cfg.model = ''
              cfg.effort = ''
            }
            if (cfg) delete cfg.connection
          }
        }
        for (const book of store.books)
          if (book.draft?.profile) delete book.draft.profile.connection
        delete store.vault
        await persist()
      }
      ipcMain.handle('desk', async (event, name, input = {}) => {
        if (
          event.sender !== win?.webContents ||
          event.senderFrame !== win.webContents.mainFrame
        )
          throw Error('无效窗口')
        if (name === 'stop') {
          controller?.abort()
          return
        }
        if (name === 'state') return state()
        if (name === 'profile') return operate(name, input)
        if (busy) throw Error('已有操作正在进行')
        busy = true
        controller = new AbortController()
        try {
          return await operate(name, input)
        } finally {
          busy = false
          controller = null
        }
      })
      createWindow()
      app.on('activate', () => {
        if (!win) createWindow()
      })
    })
    .catch((e) => {
      dialog.showErrorBox('书架启动失败', e.message)
      app.quit()
    })
app.on('window-all-closed', () => app.quit())
