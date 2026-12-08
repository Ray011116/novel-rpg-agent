import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const win = process.platform === 'win32'
const bundle = (await readdir('dist', { withFileTypes: true })).find(
  (d) =>
    d.isDirectory() &&
    d.name.endsWith('-' + process.platform + '-' + process.arch),
)
assert.ok(bundle, 'Expected packaged application')
const binary = path.join(
  'dist',
  bundle.name,
  ...(win
    ? ['resources', 'novelrpg-work.exe']
    : ['NovelRPG.app', 'Contents', 'Resources', 'novelrpg-work']),
)
const root = await mkdtemp(path.join(tmpdir(), 'novelrpg-packaged-'))
try {
  const call = (req) =>
    JSON.parse(
      execFileSync(binary, [root], {
        input: JSON.stringify(req),
        encoding: 'utf8',
      }),
    )
  call({ op: 'create', title: '回潮站 · 出版校样' })
  assert.equal(call({ op: 'view' }).title, '回潮站 · 出版校样')
  assert.equal(call({ op: 'view' }).fields.length, 7)
  console.log('Packaged story engine verified')
} finally {
  await rm(root, { recursive: true, force: true })
}
