import { safeStorage } from 'electron'
import { mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { capture } from '../core/cli.js'
import { claudeContext, isSubscription } from '../core/connections.js'

// The renderer receives only opaque key IDs. Each encrypted entry is bound to
// its destination so editing the URL cannot forward a saved key to another host.
export async function bindCredential(connection, supplied, vault) {
  if (connection?.mode !== 'custom') return
  if (!supplied) {
    if (
      !connection.keyId ||
      vault[connection.keyId]?.endpoint !== connection.endpoint
    )
      throw Error('请为这个供应商地址填写密钥')
    return
  }
  const value = String(supplied).trim()
  if (!value || value.length > 8192 || /[\r\n]/.test(value))
    throw Error('供应商密钥格式不正确')
  if (!(await safeStorage.isAsyncEncryptionAvailable()))
    throw Error('系统凭据加密不可用，请先解锁系统凭据存储')
  const blob = await safeStorage.encryptStringAsync(value)
  connection.keyId = randomUUID()
  vault[connection.keyId] = {
    endpoint: connection.endpoint,
    ciphertext: blob.toString('base64'),
  }
}

export async function subscription(userData, login, signal) {
  const ctx = claudeContext({ mode: 'subscription' }, userData)
  const cwd = ctx.env.CLAUDE_CONFIG_DIR
  await mkdir(cwd, { recursive: true, mode: 0o700 })
  if (login) {
    await capture('claude', [...ctx.args, 'auth', 'login', '--claudeai'], {
      cwd,
      env: ctx.env,
      signal,
      timeout: 240000,
    })
  }
  // Older CLI versions return a nonzero status for a logged-out JSON response.
  try {
    const reply = await capture(
      'claude',
      [...ctx.args, 'auth', 'status', '--json'],
      { cwd, env: ctx.env, signal, timeout: 15000 },
    )
    return isSubscription(JSON.parse(reply))
  } catch {
    return false
  }
}

export async function runContext(profile, userData, vault, signal) {
  const c = profile.connection
  if (profile.provider !== 'claude' || !c || c.mode === 'inherit') return {}
  if (
    c.mode === 'subscription' &&
    !(await subscription(userData, false, signal))
  )
    throw Error('请先在 Agent 配置中登录 Claude 官方订阅')
  let secret
  if (c.mode === 'custom') {
    const key = vault[c.keyId]
    if (!key || key.endpoint !== c.endpoint)
      throw Error('无法读取此地址的密钥，请重新配置')
    secret = (
      await safeStorage.decryptStringAsync(
        Buffer.from(key.ciphertext, 'base64'),
      )
    ).result
  }
  const ctx = claudeContext(c, userData, secret)
  await mkdir(ctx.env.CLAUDE_CONFIG_DIR, { recursive: true, mode: 0o700 })
  return ctx
}
