import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'
import electron from 'electron'

const root = await mkdtemp(path.join(tmpdir(), 'novelrpg-model-change-'))
const bin = path.join(root, 'bin')
const stub =
  process.platform === 'win32'
    ? path.join(bin, 'node_modules/@anthropic-ai/claude-code/cli.js')
    : path.join(bin, 'claude')
const calls = path.join(root, 'calls'),
  release = path.join(root, 'release')
await mkdir(path.dirname(stub), { recursive: true })
await writeFile(
  stub,
  `#!/usr/bin/env node
const fs=require('node:fs')
const args=process.argv.slice(2)
if(args.includes('--version')) console.log('test-cli')
else if(args.includes('--help')) console.log('--effort <level> (low, high)')
else if(args.includes('--input-format')) console.log(JSON.stringify({type:'control_response',response:{request_id:'catalog',response:{models:[
 {value:'sonnet',displayName:'Flash',supportedEffortLevels:['low']},{value:'opus',displayName:'Pro',supportedEffortLevels:['high']}]}}}))
else {
  const runs=fs.existsSync(process.env.TEST_CALLS)?JSON.parse(fs.readFileSync(process.env.TEST_CALLS)): []
  runs.push([args[args.indexOf('--model')+1],args[args.indexOf('--effort')+1]])
  fs.writeFileSync(process.env.TEST_CALLS,JSON.stringify(runs))
  const timer=setInterval(()=>{if(fs.existsSync(process.env.TEST_RELEASE)){
   clearInterval(timer)
   console.log(JSON.stringify({result:JSON.stringify({scene:'第'+runs.length+'幕已完成。',choices:['留下','返回'],changes:[]})}))
  }},100)
}
`,
  { mode: 0o755 },
)
let desktop
try {
  const env = { ...process.env, TEST_CALLS: calls, TEST_RELEASE: release }
  for (const k of Object.keys(env))
    if (k.toUpperCase() === 'PATH') delete env[k]
  env.PATH = bin + path.delimiter + process.env.PATH
  desktop = await _electron.launch({
    executablePath: electron,
    args: ['.', '--user-data-dir=' + path.join(root, 'ui')],
    env,
  })
  const p = await desktop.firstWindow()
  await p.getByRole('button', { name: '以此开篇' }).click()
  await p.locator('#provider').selectOption('claude')
  await p.locator('#models').selectOption('sonnet')
  await p.locator('#effort').selectOption('low')
  await p.getByRole('button', { name: '开始游玩' }).click()
  await p.locator('.choice').first().click()
  await p.getByText('行动已保存 · 主持正在续写', { exact: false }).waitFor()
  await p.locator('#quick-model').click()
  await p.locator('#models').selectOption('opus')
  await p.locator('#effort').selectOption('high')
  await p.getByRole('button', { name: '保存配置' }).click()
  await p.locator('#modal').waitFor({ state: 'hidden' })
  await writeFile(release, 'ok')
  await p.getByText('第1幕已完成。', { exact: true }).waitFor()
  await p.locator('.choice').first().click()
  await p.getByText('第2幕已完成。', { exact: true }).waitFor()
  assert.deepEqual(JSON.parse(await readFile(calls, 'utf8')), [
    ['sonnet', 'low'],
    ['opus', 'high'],
  ])
  const s = await p.evaluate(() => window.desk.call('state'))
  assert.equal(s.book.scenes.length, 3)
  assert.deepEqual(s.profiles.gm.hosts.claude, {
    model: 'opus',
    effort: 'high',
  })
  console.log('在途修改已验证：原回合与下一回合分别使用各自的配置。')
} finally {
  if (desktop) await desktop.close()
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 200,
  })
}
