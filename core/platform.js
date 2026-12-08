import { existsSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Finder and Explorer may start an app with a shorter PATH than a login shell.
export function addUserBinPaths() {
  const home = os.homedir()
  const extra = [path.join(home, '.local', 'bin')]
  if (process.platform === 'win32') {
    if (process.env.APPDATA) extra.push(path.join(process.env.APPDATA, 'npm'))
  } else {
    extra.push(
      '/opt/homebrew/bin',
      '/usr/local/bin',
      path.join(home, '.pyenv', 'shims'),
    )
    const versions = path.join(
      process.env.NVM_DIR || path.join(home, '.nvm'),
      'versions',
      'node',
    )
    if (existsSync(versions)) {
      for (const v of readdirSync(versions).sort((a, b) =>
        b.localeCompare(a, 'en', { numeric: true }),
      )) {
        extra.push(path.join(versions, v, 'bin'))
      }
    }
  }
  process.env.PATH = [
    ...new Set([
      ...(process.env.PATH || '').split(path.delimiter),
      ...extra.filter(existsSync),
    ]),
  ].join(path.delimiter)
}

export function windowsCommand(name, dirs, exists = existsSync) {
  // npm's .cmd wrappers require a command interpreter. Invoke the JS entry point
  // or the native executable directly so prompts and model IDs are never shell code.
  for (const dir of dirs.filter(Boolean)) {
    const exe = path.win32.join(dir, name + '.exe')
    if (exists(exe)) return [exe]
    if (!['codex', 'claude'].includes(name)) continue
    const pkg = path.win32.join(
      dir,
      'node_modules',
      ...(name === 'codex'
        ? ['@openai', 'codex']
        : ['@anthropic-ai', 'claude-code']),
    )
    const js = path.win32.join(
      pkg,
      name === 'codex' ? 'bin/codex.js' : 'cli.js',
    )
    if (exists(js)) return ['node.exe', js]
    const native = path.win32.join(pkg, 'bin', name + '.exe')
    if (exists(native)) return [native]
  }
  return [name + '.exe']
}

export function launcher(name) {
  if (process.platform !== 'win32' || path.isAbsolute(name)) return [name]
  return windowsCommand(name, (process.env.PATH || '').split(';'))
}
