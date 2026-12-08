// Runs paid CLI calls against a disposable work, using the host configurations named below.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { generate } from '../core/cli.js'
import {
  decodeManuscript,
  decodeScene,
  editorialInput,
  playPrompt,
  work,
} from '../core/story.js'

const root = await mkdtemp(path.join(tmpdir(), 'novelrpg-smoke-'))
try {
  await work(root, 'create', { title: '临时验收' })
  let v = await work(root, 'view')
  await work(root, 'act', {
    branch: v.branch,
    head: v.head,
    id: 'live-1',
    intent: '我把灯移到一边，问她叫什么名字。',
  })
  v = await work(root, 'view')
  const scene = decodeScene(
    await generate(
      { provider: 'codex', model: 'gpt-6-luna', effort: 'low' },
      playPrompt(v),
    ),
  )
  await work(root, 'record', {
    branch: v.branch,
    head: v.head,
    id: 'live-2',
    result: scene,
  })
  v = await work(root, 'view')
  assert.equal(v.scenes.length, 2)
  console.log(
    'Luna 已完成现场，字数',
    scene.scene.length,
    '选项数',
    v.choices.length,
  )
  const volume = v.scenes[0].volume
  const ed = editorialInput(v, volume)
  const text = decodeManuscript(
    await generate({ provider: 'claude', model: '', effort: '' }, ed.prompt),
  )
  await work(root, 'publish', {
    branch: v.branch,
    head: v.head,
    id: 'live-3',
    chapter: '灯下',
    volume,
    text,
    sources: ed.sources,
  })
  assert.equal((await work(root, 'view')).chapters[0].text, text.trim())
  console.log('Claude 默认配置已完成定稿，字数', text.length)
} finally {
  await rm(root, { recursive: true, force: true })
}
