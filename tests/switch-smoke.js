import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'
import electron from 'electron'
import { capture } from '../core/cli.js'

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
   const source = fs.readFileSync(0,'utf8')
   const response = source.includes('为已选定的公开开场') || source.includes('你担任幕后主持')
     ? {series:'核心矛盾',volumePlan:'本卷两条路线',volumeArc:{question:'谁来值班',stages:[{situation:'接到委托',development:'走访两岸、商议条件并承担绕行的代价', consequence:'晚班延时',plannedChars:40000},{situation:'改走水路',development:'走访两岸、商议条件并承担绕行的代价', consequence:'找到替班人',plannedChars:40000}],payoff:'沿途恢复通邮'},cue:'灯亮了。',notes:[]}
     : source.includes('与玩家准备中文单人日轻跑团')
     ? {title:'月面邮局',setting:'月面邮递员',volume:'第一卷',chapter:'夜班初至',scene:'信箱响了。',choices:['开箱','等同事'],fields:[{group:'背包',label:'钥匙',value:1}]}
     : source.includes('等末班车回来，我就还你钥匙。')
     ? {scene:'阿遥说起了当年的承诺。',cited:['promise.key','legacy.ticket'],choices:['留下','返回'],changes:[]}
     : {scene:'第'+(runs.length/2)+'幕已完成。',choices:['留下','返回'],changes:[]}
   console.log(JSON.stringify({result:JSON.stringify(response),usage:{input_tokens:10,cache_read_input_tokens:6,cache_creation_input_tokens:4,output_tokens:3}}))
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
  await p.getByText('主持正在筹备本幕', { exact: false }).waitFor()
  await p.locator('#quick-model').click()
  await p.locator('#models').selectOption('opus')
  await p.locator('#effort').selectOption('high')
  await p.getByRole('button', { name: '保存配置' }).click()
  await p.locator('#modal').waitFor({ state: 'hidden' })
  await writeFile(release, 'ok')
  await p.getByText('第1幕已完成。', { exact: true }).waitFor()
  await p.locator('#intent').fill('1')
  await p.getByRole('button', { name: '提交行动' }).click()
  await p.getByText('第2幕已完成。', { exact: true }).waitFor()
  assert.deepEqual(JSON.parse(await readFile(calls, 'utf8')), [
    ['sonnet', 'low'],
    ['sonnet', 'low'],
    ['opus', 'high'],
    ['opus', 'high'],
  ])
  const s = await p.evaluate(() => window.desk.call('state'))
  assert.equal(s.book.scenes.length, 3)
  assert.deepEqual(s.profiles.gm.hosts.claude, {
    model: 'opus',
    effort: 'high',
  })
  assert.equal(s.book.scenes.at(-1).intent, '留下')
  await p.getByRole('button', { name: 'Token 用量' }).click()
  const totals = p.getByRole('row', { name: /本书/ })
  assert.deepEqual(await totals.locator('td').allTextContents(), [
    '80',
    '12',
    '24',
    '4',
  ])
  await p.locator('#home').click()
  await p.getByRole('button', { name: '开玩前配置' }).click()
  await p.getByRole('button', { name: '配置', exact: true }).first().click()
  await p.locator('#provider').selectOption('claude')
  await p.getByRole('button', { name: '保存配置' }).click()
  await p.getByRole('button', { name: '返回书架', exact: true }).click()
  await p.getByRole('button', { name: '共创开团' }).click()
  await p.getByText(/每卷正文含标点至少 8 万字/).waitFor()
  await p.getByRole('button', { name: '拟定开场与角色卡' }).click()
  await p.getByRole('button', { name: '采用这份开场' }).click()
  await p.getByRole('heading', { name: '夜班初至' }).waitFor()
  await p.getByText('钥匙', { exact: true }).waitFor()
  await p.getByRole('button', { name: '卷末编写' }).click()
  await p.getByText(/已定稿 0 字（含标点）。距正式成卷还差 80,000 字/).waitFor()
  console.log('在途修改已验证：原回合与下一回合分别使用各自的配置。')
  const fixture = path.join(root, '八卷作品')
  const printed = await capture(
    process.platform === 'win32' ? 'python' : 'python3',
    ['tests/recall_fixture.py', fixture],
    { env: { ...process.env, PYTHONIOENCODING: 'cp1252' } },
  )
  assert.equal(path.basename(printed.trimEnd()), path.basename(fixture))
  await desktop.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, fixture)
  await p.locator('#home').click()
  await p.getByRole('button', { name: '打开已有作品' }).click()
  await p.locator('#performer').selectOption('阿遥')
  await p.locator('#intent').fill('我在车站问阿遥还记得当时的约定吗？')
  await p.getByRole('button', { name: '提交行动' }).click()
  const sourcePanel = p.locator('.scene-sources')
  await sourcePanel.locator('summary').waitFor()
  const book = () =>
    p.evaluate(async () => (await window.desk.call('state')).book)
  const before = await book()
  await sourcePanel.locator('summary').click()
  await sourcePanel
    .getByText('原话　等末班车回来，我就还你钥匙。', { exact: false })
    .waitFor()
  assert.match(await sourcePanel.innerText(), /第一卷.*末班车/)
  assert.match(await sourcePanel.innerText(), /摘要.*阿遥收下了旧车票/)
  assert.doesNotMatch(await sourcePanel.innerText(), /仓底压着红封/)
  await p.getByRole('button', { name: '历史实录' }).click()
  await p.locator('.scene-sources summary').click()
  const after = await book()
  assert.equal(after.head, before.head)
  assert.deepEqual(after.choices, before.choices)
  console.log(
    '跨卷出处已验证：打开 Skill 作品、提交重逢行动、在现场和历史核对原话并保留菜单。',
  )
} finally {
  if (desktop) await desktop.close()
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 200,
  })
}
