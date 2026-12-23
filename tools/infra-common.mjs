import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const toolsDir = dirname(fileURLToPath(import.meta.url))
export const rootDir = join(toolsDir, '..')
export const localDir = join(rootDir, '.local')
export const statePath = join(localDir, 'supabase-state.json')
export const serverEnvPath = join(localDir, 'server.env')
export const credentialsPath = join(localDir, 'household-credentials.json')
export const accessTokenPath = join(localDir, 'supabase-access-token')
export const managementApiUrl = 'https://api.supabase.com'

export function ensurePrivateDirectory() {
  mkdirSync(localDir, { recursive: true, mode: 0o700 })
  chmodSync(localDir, 0o700)
}

export function writePrivateFile(path, contents) {
  ensurePrivateDirectory()
  const tempPath = `${path}.${process.pid}.tmp`
  writeFileSync(tempPath, contents, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
  chmodSync(tempPath, 0o600)
  renameSync(tempPath, path)
  chmodSync(path, 0o600)
}

export function readJson(path, description) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new Error(`Could not read ${description}: ${error.message}`)
  }
}

export function readState({ required = true } = {}) {
  if (!existsSync(statePath)) {
    if (!required) return null
    throw new Error(`Missing ${statePath}. Run the provision phase first.`)
  }
  assertPrivateFile(statePath)
  return readJson(statePath, 'Supabase state')
}

export function writeState(state) {
  writePrivateFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
}

export function assertPrivateFile(path) {
  const mode = statSync(path).mode & 0o777
  if ((mode & 0o077) !== 0) {
    throw new Error(`${path} permissions are ${mode.toString(8)}; expected 600 or stricter.`)
  }
}

export function readAccessToken() {
  const envToken = process.env.SUPABASE_ACCESS_TOKEN?.trim()
  if (envToken) return envToken
  if (existsSync(accessTokenPath)) {
    assertPrivateFile(accessTokenPath)
    const token = readFileSync(accessTokenPath, 'utf8').trim()
    if (!token) throw new Error(`${accessTokenPath} is empty.`)
    return token
  }
  if (process.platform === 'darwin') {
    try {
      const token = execFileSync(
        '/usr/bin/security',
        ['find-generic-password', '-s', 'Supabase CLI', '-a', 'supabase', '-w'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      ).trim()
      if (token) return token
    } catch {
      // Continue to the actionable error without exposing Keychain output.
    }
  }
  throw new Error(
    `Missing Supabase access token. Log in with the Supabase CLI, set SUPABASE_ACCESS_TOKEN, or save it in ${accessTokenPath} with mode 600.`,
  )
}

export function readServerEnv() {
  if (!existsSync(serverEnvPath)) {
    throw new Error(`Missing ${serverEnvPath}. Run the provision phase first.`)
  }
  assertPrivateFile(serverEnvPath)
  const values = {}
  for (const line of readFileSync(serverEnvPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue
    const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/)
    if (!match) throw new Error(`Malformed entry in ${serverEnvPath}.`)
    values[match[1]] = match[2]
  }
  return values
}

export function redact(value, secrets = []) {
  let text = String(value ?? '')
  for (const secret of secrets.filter(Boolean)) text = text.split(secret).join('[REDACTED]')
  return text
    .replace(/sbp_[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/eyJ[A-Za-z0-9._-]{40,}/g, '[REDACTED]')
    .replace(/("?(?:password|db_pass|service_role_key|apikey|authorization)"?\s*[:=]\s*)[^,\s}\]]+/gi, '$1[REDACTED]')
}

export function printFatal(error, secrets = []) {
  console.error(`Error: ${redact(error instanceof Error ? error.message : error, secrets)}`)
  process.exitCode = 1
}

export async function managementRequest(token, method, path, body) {
  let response
  try {
    response = await fetch(`${managementApiUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    throw new Error(`${method} ${path} failed: ${error.message}`)
  }

  const responseText = await response.text()
  let data = null
  if (responseText) {
    try {
      data = JSON.parse(responseText)
    } catch {
      data = responseText
    }
  }
  if (!response.ok) {
    const detail = typeof data === 'string' ? data : JSON.stringify(data)
    throw new Error(`${method} ${path} returned ${response.status}: ${redact(detail, [token]).slice(0, 500)}`)
  }
  return data
}

export async function projectRequest(url, serviceKey, method, path, body) {
  let response
  try {
    response = await fetch(`${url}${path}`, {
      method,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    throw new Error(`${method} ${path} failed: ${error.message}`)
  }
  const responseText = await response.text()
  let data = null
  if (responseText) {
    try {
      data = JSON.parse(responseText)
    } catch {
      data = responseText
    }
  }
  if (!response.ok) {
    const detail = typeof data === 'string' ? data : JSON.stringify(data)
    throw new Error(`${method} ${path} returned ${response.status}: ${redact(detail, [serviceKey]).slice(0, 500)}`)
  }
  return data
}

export async function runSql(token, projectRef, query) {
  const data = await managementRequest(token, 'POST', `/v1/projects/${projectRef}/database/query`, {
    query,
  })
  return Array.isArray(data) ? data : (data?.result ?? [])
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function sqlLiteral(value) {
  if (value === null || value === undefined) return 'null'
  return `'${String(value).replaceAll("'", "''")}'`
}

export function parseArgs(argv, allowedOptions = []) {
  const positional = []
  const options = {}
  const allowed = new Set(allowedOptions)
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg.startsWith('--')) {
      positional.push(arg)
      continue
    }
    const name = arg.slice(2)
    if (!allowed.has(name)) throw new Error(`Unknown option --${name}.`)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`Option --${name} requires a value.`)
    options[name] = value
    index += 1
  }
  return { positional, options }
}

export function assertProjectOwnedByState(project, state) {
  const ref = project.ref ?? project.id
  if (!state || state.project_ref !== ref || state.project_name !== 'nomarion') {
    throw new Error(
      `Refusing to modify existing project ${ref}. It is not recorded as created by Nomarion provisioning in ${statePath}.`,
    )
  }
}
