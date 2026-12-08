// Requires an installed Claude CLI. A loopback Anthropic-compatible stub handles the request.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import electron from 'electron'
import { _electron } from 'playwright-core'

const key = randomUUID(),
  dir = await mkdtemp(path.join(tmpdir(), 'novelrpg-gateway-'))
const model = 'desk-test-model',
  calls = []
const text = JSON.stringify({
  scene: '她接住那盏灯。',
  choices: ['走进候潮室', '在屋外等候'],
  changes: [],
})
const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (!req.url.startsWith('/v1/messages')) {
    res.writeHead(404)
    res.end()
    return
  }
  const payload = JSON.parse(Buffer.concat(chunks).toString())
  calls.push({
    model: payload.model,
    authorized: req.headers.authorization === 'Bearer ' + key,
  })
  const message = {
    type: 'message',
    id: 'msg_gateway_smoke',
    role: 'assistant',
    model,
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 0 },
  }
  if (!payload.stream) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        ...message,
        content: [{ type: 'text', text }],
        stop_reason: 'end_turn',
      }),
    )
    return
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const event of [
    { type: 'message_start', message },
    {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    },
    {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text },
    },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 25 },
    },
    { type: 'message_stop' },
  ]) {
    res.write(
      'event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n',
    )
  }
  res.end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
let desktop
try {
  const launch = () =>
    _electron.launch({
      executablePath: electron,
      args: ['.', '--use-mock-keychain', '--user-data-dir=' + dir],
    })
  desktop = await launch()
  let page = await desktop.firstWindow()
  await page.getByRole('button', { name: '以此开篇' }).click()
  await page.locator('#provider').selectOption('claude')
  await page.locator('#route').selectOption('custom')
  await page
    .locator('#endpoint')
    .fill('http://127.0.0.1:' + server.address().port)
  await page.locator('#secret').fill(key)
  await page.locator('#model-id').fill(model)
  await page.getByRole('button', { name: '开始游玩' }).click()
  await page.getByRole('heading', { name: '候潮室' }).waitFor()
  assert.equal(
    (await readFile(path.join(dir, 'library-v1.json'), 'utf8')).includes(key),
    false,
  )
  await desktop.close()
  desktop = await launch()
  page = await desktop.firstWindow()
  await page.locator('.choice').first().click()
  await page
    .getByText('她接住那盏灯。', { exact: true })
    .waitFor({ timeout: 45000 })
  assert.ok(calls.some((c) => c.model === model && c.authorized))
  assert.equal(
    JSON.stringify(
      await page.evaluate(() => window.desk.call('state')),
    ).includes(key),
    false,
  )
  console.log(
    'Custom gateway verified with a real Claude CLI and isolated desktop credential storage',
  )
} finally {
  if (desktop) await desktop.close()
  server.closeAllConnections()
  server.close()
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 200,
  })
}
