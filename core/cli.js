import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { launcher } from './platform.js'
import { reportedUsage } from './usage.js'

export const providers = ['codex', 'claude']
const effortNames = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
]

export function cleanProfile(value) {
  if (!value || !providers.includes(value.provider))
    throw Error('请选择已支持的 CLI')
  const model = String(value.model ?? '').trim()
  const effort = String(value.effort ?? '')
  if (model && !/^[a-zA-Z0-9][\w.:/@+-]{0,150}$/.test(model))
    throw Error('模型 ID 格式不正确')
  if (effort && !effortNames.includes(effort)) throw Error('未知的推理强度')
  return { provider: value.provider, model, effort }
}

export function capture(
  command,
  args,
  { cwd, input = '', signal, timeout = 150000, env, onOutput } = {},
) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Error('已停止'))
    const [bin, ...prefix] = launcher(command)
    const child = spawn(bin, [...prefix, ...args], {
      cwd,
      env,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: 'pipe',
    })
    let out = '',
      err = '',
      failure
    const stop = (message) => {
      failure = Error(message)
      try {
        if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL')
        else if (child.pid) {
          const killer = spawn(
            'taskkill.exe',
            ['/pid', String(child.pid), '/T', '/F'],
            { windowsHide: true, stdio: 'ignore' },
          )
          killer.on('error', () => child.kill())
        }
      } catch {
        /* The child may already have exited. */
      }
    }
    const abort = () => stop('已停止')
    const timer = setTimeout(
      () => stop('等待 CLI 超时，请检查连接后重试'),
      timeout,
    )
    signal?.addEventListener('abort', abort, { once: true })
    child.stdin.on('error', () => {})
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      out += chunk
      if (out.length > 8_000_000) stop('CLI 输出超过上限')
    })
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      err = (err + chunk).slice(-8000)
    })
    child.once('error', (e) => {
      failure = Error(e.code === 'ENOENT' ? '找不到命令 ' + command : e.message)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      onOutput?.(out)
      if (failure) return reject(failure)
      if (code !== 0) {
        // Claude sometimes writes a structured provider error to stdout.
        let reason = err.trim().split('\n').filter(Boolean).slice(-2).join(' ')
        try {
          reason = JSON.parse(out).result || reason
        } catch {
          /* Not a JSON envelope. */
        }
        return reject(
          Error(command + ' · ' + (reason || '退出码 ' + code).slice(-650)),
        )
      }
      resolve(out)
    })
    child.stdin.end(input)
  })
}

async function modelCatalog() {
  const home = process.env.CODEX_HOME || path.join(homedir(), '.codex')
  try {
    const cache = JSON.parse(
      await readFile(path.join(home, 'models_cache.json'), 'utf8'),
    )
    return cache.models
      .filter((m) => m.visibility !== 'hide' && typeof m.slug === 'string')
      .map((m) => ({
        id: m.slug,
        label: m.display_name || m.slug,
        efforts: (m.supported_reasoning_levels || [])
          .map((l) => l.effort)
          .filter((e) => effortNames.includes(e)),
      }))
  } catch {
    return []
  }
}

export async function claudeCatalog() {
  const dir = await mkdtemp(path.join(tmpdir(), 'novelrpg-models-'))
  try {
    const request = {
      type: 'control_request',
      request_id: 'catalog',
      request: { subtype: 'initialize' },
    }
    const stream = await capture(
      'claude',
      [
        '-p',
        '--verbose',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--tools',
        '',
        '--strict-mcp-config',
        '--settings',
        JSON.stringify({ disableAllHooks: true }),
        '--no-session-persistence',
      ],
      {
        cwd: dir,
        input: JSON.stringify(request) + '\n',
        timeout: 9000,
      },
    )
    for (const line of stream.trim().split('\n')) {
      const msg = JSON.parse(line)
      if (
        msg.type !== 'control_response' ||
        msg.response?.request_id !== 'catalog'
      )
        continue
      return (msg.response.response?.models || [])
        .filter((m) => typeof m.value === 'string')
        .map((m) => ({
          id: m.value,
          label: m.displayName || m.value,
          efforts:
            m.supportsEffort === false
              ? []
              : m.supportedEffortLevels?.filter((e) => effortNames.includes(e)),
        }))
    }
    return []
  } catch {
    return []
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export function availableEfforts(host, model) {
  const known = host.models.find((m) => m.id === (model || 'default'))
  return known?.efforts ?? host.efforts
}

export async function discover() {
  const hosts = await Promise.all(
    providers.map(async (provider) => {
      try {
        const version = (
          await capture(provider, ['--version'], { timeout: 8000 })
        ).trim()
        if (provider === 'codex')
          return {
            provider,
            version,
            models: await modelCatalog(),
            efforts: ['low', 'medium', 'high'],
          }
        const help = await capture('claude', ['--help'], { timeout: 8000 })
        const levels =
          help.match(/--effort <level>[^(]{0,140}\(([^)]+)\)/)?.[1] || ''
        return {
          provider,
          version,
          models: await claudeCatalog(),
          efforts: levels.split(/,\s*/).filter((x) => effortNames.includes(x)),
        }
      } catch (e) {
        return { provider, error: e.message, models: [], efforts: [] }
      }
    }),
  )
  return Object.fromEntries(hosts.map((h) => [h.provider, h]))
}

export function checkProfile(value, hosts) {
  const p = cleanProfile(value)
  const host = hosts[p.provider]
  if (!host || host.error) throw Error(host?.error || 'CLI 不可用')
  const levels = availableEfforts(host, p.model)
  if (p.effort && !levels?.includes(p.effort))
    throw Error('当前模型或宿主没有声明支持这个 effort，请改选或沿用默认')
  return p
}

export function overrides(profile) {
  const { provider, model, effort } = cleanProfile(profile)
  const args = model ? ['--model', model] : []
  if (effort)
    args.push(
      ...(provider === 'codex'
        ? ['-c', 'model_reasoning_effort="' + effort + '"']
        : ['--effort', effort]),
    )
  return args
}

export async function generate(profile, prompt, signal, report) {
  const dir = await mkdtemp(path.join(tmpdir(), 'novelrpg-run-'))
  const onOutput =
    report && ((out) => report(reportedUsage(profile.provider, out)))
  try {
    if (profile.provider === 'claude') {
      const args = [
        '-p',
        '--output-format',
        'json',
        '--tools',
        '',
        '--strict-mcp-config',
        '--settings',
        JSON.stringify({ disableAllHooks: true }),
        '--disable-slash-commands',
        '--no-session-persistence',
        '--system-prompt',
        '你在本地小说客户端内担任文字创作者。素材全部由用户消息提供，本次只回复约定格式的文字，无需读取文件或调用工具。',
        ...overrides(profile),
      ]
      const reply = JSON.parse(
        await capture('claude', args, {
          cwd: dir,
          input: prompt,
          signal,
          onOutput,
          env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
        }),
      )
      if (reply.is_error || !reply.result)
        throw Error(reply.result || 'Claude 没有返回正文')
      return reply.result
    }
    const servers = JSON.parse(
      await capture(
        'codex',
        ['--disable', 'plugins', 'mcp', 'list', '--json'],
        { cwd: dir, signal, timeout: 15000 },
      ),
    )
    const args = [
      'exec',
      '--json',
      '--ephemeral',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--disable',
      'shell_tool',
      '--disable',
      'unified_exec',
      '--disable',
      'plugins',
      '-c',
      'web_search="disabled"',
    ]
    args.push('-c', 'project_doc_max_bytes=0')
    for (const feature of [
      'memories',
      'hooks',
      'multi_agent',
      'apps',
      'browser_use',
      'computer_use',
      'view_image',
      'image_generation',
    ])
      args.push('-c', 'features.' + feature + '=false')
    for (const server of servers) {
      if (!/^[a-zA-Z0-9_-]+$/.test(server.name))
        throw Error('此版无法隔离该 MCP 配置名')
      args.push('-c', 'mcp_servers.' + server.name + '.enabled=false')
    }
    const file = path.join(dir, 'reply.txt')
    args.push(...overrides(profile), '--output-last-message', file, '-')
    await capture('codex', args, { cwd: dir, input: prompt, signal, onOutput })
    return await readFile(file, 'utf8')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
