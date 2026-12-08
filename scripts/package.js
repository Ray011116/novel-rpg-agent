import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { packager } from '@electron/packager'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const root = path.resolve(import.meta.dirname, '..')
const temp = await mkdtemp(path.join(tmpdir(), 'novelrpg-build-'))
const win = process.platform === 'win32'
try {
  const bin = path.join(temp, 'bin')
  const python =
    process.env.NOVELRPG_BUILD_PYTHON || (win ? 'python' : 'python3')
  execFileSync(
    python,
    [
      '-m',
      'PyInstaller',
      '--onefile',
      '--name',
      'novelrpg-work',
      '--paths',
      path.join(root, 'vendor/novel-rpg-skill/novel-rpg/scripts'),
      '--add-data',
      path.join(root, 'core/opening.json') + path.delimiter + '.',
      '--distpath',
      bin,
      '--workpath',
      path.join(temp, 'build'),
      '--specpath',
      temp,
      path.join(root, 'core/work.py'),
    ],
    { stdio: 'inherit' },
  )
  const dir = path.join(temp, 'app')
  await mkdir(dir)
  for (const item of ['package.json', 'app', 'core', 'ui'])
    await cp(path.join(root, item), path.join(dir, item), { recursive: true })
  await mkdir(path.join(dir, 'core/rules'))
  for (const file of ['play.md', 'writing.md', 'presets.md', 'roles.md'])
    await cp(
      path.join(root, 'vendor/novel-rpg-skill/novel-rpg/references', file),
      path.join(dir, 'core/rules', file),
    )
  const paths = await packager({
    dir,
    out: path.join(root, 'dist'),
    name: 'NovelRPG',
    appBundleId: 'io.novelrpg.desktop',
    platform: process.platform,
    arch: process.arch,
    electronZipDir: process.env.NOVELRPG_ELECTRON_ZIPS,
    electronVersion: require('electron/package.json').version,
    extraResource: [path.join(bin, 'novelrpg-work' + (win ? '.exe' : ''))],
    asar: true,
    prune: false,
    overwrite: true,
  })
  const output = paths[0]
  const version = require('../package.json').version
  const archive = path.join(
    root,
    'dist',
    'NovelRPG-' +
      version +
      '-' +
      process.platform +
      '-' +
      process.arch +
      '.zip',
  )
  if (win)
    execFileSync(
      'tar.exe',
      ['-a', '-cf', archive, '-C', path.dirname(output), path.basename(output)],
      { stdio: 'inherit' },
    )
  else
    execFileSync(
      '/usr/bin/ditto',
      [
        '-c',
        '-k',
        '--sequesterRsrc',
        '--keepParent',
        path.join(output, 'NovelRPG.app'),
        archive,
      ],
      { stdio: 'inherit' },
    )
  console.log(archive)
} finally {
  await rm(temp, { recursive: true, force: true })
}
