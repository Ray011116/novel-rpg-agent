import { randomUUID } from 'node:crypto'

const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null)

export function reportedUsage(provider, stdout) {
  if (provider === 'claude') {
    let u
    try {
      u = JSON.parse(stdout).usage
    } catch {
      return null
    }
    if (!u) return null
    const fresh = count(u.input_tokens),
      cached = count(u.cache_read_input_tokens),
      written = count(u.cache_creation_input_tokens)
    return {
      input: [fresh, cached, written].includes(null)
        ? null
        : fresh + cached + written,
      output: count(u.output_tokens),
      cached,
    }
  }
  const turns = []
  for (const line of stdout.split('\n')) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (event.type === 'turn.completed' && event.usage) turns.push(event.usage)
  }
  if (!turns.length) return null
  function sum(key) {
    const values = turns.map((u) => count(u[key]))
    return values.includes(null) ? null : values.reduce((a, b) => a + b, 0)
  }
  return {
    input: sum('input_tokens'),
    output: sum('output_tokens'),
    cached: sum('cached_input_tokens'),
  }
}

// One receipt per actual model invocation, including unreported/interrupted calls.
export function metered(generate, save) {
  return async (profile, prompt, signal) => {
    const receipt = {
      id: randomUUID(),
      input: null,
      output: null,
      cached: null,
    }
    try {
      return await generate(profile, prompt, signal, (usage) =>
        Object.assign(receipt, usage),
      )
    } finally {
      await save(receipt)
    }
  }
}
