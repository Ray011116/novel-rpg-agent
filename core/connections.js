import path from 'node:path'

export function claudeConnection(input = {}) {
  const mode = input.mode || 'inherit'
  if (mode === 'inherit' || mode === 'subscription') return { mode }
  if (mode !== 'custom') throw Error('未知的 Claude 接入方式')
  let url
  try {
    url = new URL(input.endpoint)
  } catch {
    throw Error('请输入完整的供应商 Base URL')
  }
  if (
    url.protocol !== 'https:' &&
    !(
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    )
  ) {
    throw Error('供应商地址需使用 HTTPS，本机服务可使用 HTTP')
  }
  if (url.username || url.password || url.search || url.hash)
    throw Error('Base URL 不能包含账号、密钥或查询参数')
  const auth = input.auth || 'bearer'
  if (!['bearer', 'apiKey'].includes(auth)) throw Error('未知的鉴权方式')
  const connection = { mode, endpoint: url.href.replace(/\/$/, ''), auth }
  if (input.keyId) connection.keyId = String(input.keyId)
  return connection
}

// An explicit route starts without the surrounding CLI's endpoint, credentials,
// model aliases or cloud-provider toggles. Inherit mode never touches that context.
export function claudeContext(
  connection,
  userData,
  secret,
  inherited = process.env,
) {
  if (!connection || connection.mode === 'inherit')
    return { args: [], env: undefined }
  const env = { ...inherited }
  for (const name of Object.keys(env)) {
    if (
      /^(ANTHROPIC_|CLAUDE_CODE_|CLAUDE_CONFIG_DIR$|CLAUDE_ENV_FILE$|CLAUDE_AGENT_SDK_)/i.test(
        name,
      )
    )
      delete env[name]
  }
  env.CLAUDE_CONFIG_DIR = path.join(userData, 'claude-' + connection.mode)
  if (connection.mode === 'custom') {
    if (!secret) throw Error('请在 Agent 配置中填写供应商密钥')
    env.ANTHROPIC_BASE_URL = connection.endpoint
    env[
      connection.auth === 'apiKey'
        ? 'ANTHROPIC_API_KEY'
        : 'ANTHROPIC_AUTH_TOKEN'
    ] = secret
  }
  return { args: ['--setting-sources', ''], env }
}

export function isSubscription(status) {
  return (
    status.loggedIn === true &&
    status.authMethod === 'claude.ai' &&
    (!status.apiProvider || status.apiProvider === 'firstParty')
  )
}
