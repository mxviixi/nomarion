#!/usr/bin/env node
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  managementRequest,
  printFatal,
  readAccessToken,
  rootDir,
  runSql,
  writePrivateFile,
} from './infra-common.mjs'

process.umask(0o077)

const PROJECT_REF = 'ylxolzykondssodacylm'
const PROJECT_NAME = 'house-planr'
const sourceRoot = resolve(rootDir, '..', 'house-planr')
const sourceEnvPath = join(sourceRoot, 'tools', '.env')
const snapshotStamp = new Date().toISOString().replaceAll(':', '').replaceAll('.', '')
const snapshotRoot = join(rootDir, '.local', `house-planr-preservation-${snapshotStamp}`)
const manifest = {
  format_version: 1,
  project_ref: PROJECT_REF,
  expected_project_name: PROJECT_NAME,
  captured_at: new Date().toISOString(),
  cloud_mutations: false,
  database: {},
  storage: {},
  source: {},
  configs: {},
  limitations: [],
}

function mkdirPrivate(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  chmodSync(path, 0o700)
}

function privateWrite(path, contents) {
  mkdirPrivate(dirname(path))
  writeFileSync(path, contents, { encoding: 'utf8', mode: 0o600 })
  chmodSync(path, 0o600)
}

function privateJson(path, value) {
  privateWrite(path, `${JSON.stringify(value, null, 2)}\n`)
}

function copyPrivate(source, destination) {
  mkdirPrivate(dirname(destination))
  copyFileSync(source, destination)
  chmodSync(destination, 0o600)
}

function parseEnv(path) {
  const values = {}
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue
    const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/)
    if (match) values[match[1]] = match[2]
  }
  return values
}

function executable(name, candidates = []) {
  for (const candidate of candidates) if (existsSync(candidate)) return candidate
  try {
    return execFileSync('/usr/bin/which', [name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}

function runCaptured(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    timeout: 120_000,
    ...options,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim().slice(0, 800)
    throw new Error(`${basename(command)} exited ${result.status}${detail ? `: ${detail}` : ''}`)
  }
  return result.stdout
}

async function captureEndpoint(token, label, path) {
  try {
    const data = await managementRequest(token, 'GET', path)
    privateJson(join(snapshotRoot, 'cloud-config', `${label}.json`), data)
    manifest.configs[label] = { captured: true }
    return data
  } catch (error) {
    manifest.configs[label] = { captured: false }
    manifest.limitations.push(`${label}: ${error.message}`)
    return null
  }
}

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function walkFiles(path) {
  const files = []
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const fullPath = join(path, entry.name)
    if (entry.isDirectory()) files.push(...walkFiles(fullPath))
    else if (entry.isFile()) files.push(fullPath)
  }
  return files
}

function safeObjectPath(bucket, name) {
  const segments = [bucket, ...name.split('/')]
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.includes('\0'))) {
    throw new Error(`Unsafe Storage object path in bucket ${bucket}.`)
  }
  const destination = resolve(snapshotRoot, 'storage', 'objects', ...segments)
  const root = resolve(snapshotRoot, 'storage', 'objects') + sep
  if (!destination.startsWith(root)) throw new Error(`Storage object escaped preservation root in bucket ${bucket}.`)
  return destination
}

function encodedObjectPath(bucket, name) {
  return [bucket, ...name.split('/')].map(encodeURIComponent).join('/')
}

async function downloadStorageObject(projectUrl, serviceKey, object) {
  const url = `${projectUrl}/storage/v1/object/authenticated/${encodedObjectPath(object.bucket_id, object.name)}`
  const response = await fetch(url, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  })
  if (!response.ok) throw new Error(`Storage download returned ${response.status}.`)
  const destination = safeObjectPath(object.bucket_id, object.name)
  mkdirPrivate(dirname(destination))
  const bytes = Buffer.from(await response.arrayBuffer())
  writeFileSync(destination, bytes, { mode: 0o600 })
  chmodSync(destination, 0o600)
  return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}

async function captureStorage(token, apiKeys) {
  let objects = []
  let expectedCount
  try {
    const [{ count } = {}] = await runSql(
      token,
      PROJECT_REF,
      'select count(*)::text as count from storage.objects',
    )
    expectedCount = Number(count)
    const pageSize = 500
    for (let offset = 0; offset < expectedCount; offset += pageSize) {
      const page = await runSql(
        token,
        PROJECT_REF,
        `select bucket_id, name, owner_id, metadata, created_at, updated_at, last_accessed_at
         from storage.objects order by bucket_id, name limit ${pageSize} offset ${offset}`,
      )
      objects.push(...page)
    }
    if (objects.length !== expectedCount) {
      throw new Error(`Storage SQL count is ${expectedCount}, but metadata export returned ${objects.length}.`)
    }
  } catch (error) {
    manifest.storage = { captured: false, object_count: expectedCount ?? null, metadata_rows: objects.length }
    manifest.limitations.push(`storage object inventory: ${error.message}`)
    return
  }
  privateJson(join(snapshotRoot, 'storage', 'objects-metadata.json'), objects)

  const serviceEntry = apiKeys?.find((entry) => entry.name === 'service_role')
    ?? apiKeys?.find((entry) => entry.type === 'secret')
  const serviceKey = serviceEntry?.api_key ?? serviceEntry?.key
  if (!serviceKey) {
    manifest.storage = { captured: false, object_count: objects.length, downloaded: 0 }
    manifest.limitations.push('Storage binaries were not downloaded because no service key was retrievable.')
    return
  }

  const projectUrl = `https://${PROJECT_REF}.supabase.co`
  const inventory = []
  for (const object of objects) {
    try {
      inventory.push({ ...object, ...(await downloadStorageObject(projectUrl, serviceKey, object)) })
    } catch (error) {
      inventory.push({ ...object, download_error: error.message })
      manifest.limitations.push(`Storage ${object.bucket_id}/${object.name}: ${error.message}`)
    }
  }
  privateJson(join(snapshotRoot, 'storage', 'download-manifest.json'), inventory)
  manifest.storage = {
    captured: inventory.every((object) => !object.download_error),
    object_count: objects.length,
    downloaded: inventory.filter((object) => !object.download_error).length,
    bytes: inventory.reduce((sum, object) => sum + (object.bytes ?? 0), 0),
  }
}

function captureSource() {
  const sourceDir = join(snapshotRoot, 'source')
  mkdirPrivate(sourceDir)
  const tarPath = join(sourceDir, 'house-planr-source.tar.gz')
  runCaptured(
    '/usr/bin/tar',
    [
      '-czf',
      tarPath,
      '--exclude=.git',
      '--exclude=node_modules',
      '--exclude=dist',
      '--exclude=.wrangler',
      '--exclude=.env',
      '--exclude=.env.*',
      '--exclude=tools/.env',
      '-C',
      sourceRoot,
      '.',
    ],
    { cwd: sourceRoot },
  )
  chmodSync(tarPath, 0o600)

  for (const source of [sourceEnvPath, join(sourceRoot, '.env.local')]) {
    if (existsSync(source)) copyPrivate(source, join(sourceDir, 'private-config', relative(sourceRoot, source)))
  }

  privateWrite(
    join(sourceDir, 'git-status.txt'),
    runCaptured('/usr/bin/git', ['-C', sourceRoot, 'status', '--porcelain=v2', '--branch']),
  )
  privateWrite(
    join(sourceDir, 'working-tree.patch'),
    runCaptured('/usr/bin/git', ['-C', sourceRoot, 'diff', '--binary', '--no-ext-diff']),
  )
  privateWrite(
    join(sourceDir, 'index.patch'),
    runCaptured('/usr/bin/git', ['-C', sourceRoot, 'diff', '--cached', '--binary', '--no-ext-diff']),
  )
  const bundlePath = join(sourceDir, 'house-planr-git.bundle')
  try {
    runCaptured('/usr/bin/git', ['-C', sourceRoot, 'bundle', 'create', bundlePath, '--all'])
    chmodSync(bundlePath, 0o600)
    runCaptured('/usr/bin/git', ['bundle', 'verify', bundlePath])
    manifest.source.git_bundle = true
  } catch (error) {
    manifest.source.git_bundle = false
    manifest.limitations.push(`git bundle: ${error.message}`)
  }
  manifest.source.archive = true
  manifest.source.preexisting_worktree_changes_included = true
}

function captureDatabase(pooler, envValues) {
  const pgDump = executable('pg_dump', [
    '/private/tmp/nomarion-pgtools/Postgres.app/Contents/Versions/18/bin/pg_dump',
    '/opt/homebrew/bin/pg_dump',
    '/usr/local/bin/pg_dump',
    '/Applications/Postgres.app/Contents/Versions/latest/bin/pg_dump',
  ])
  const pgRestore = executable('pg_restore', [
    '/private/tmp/nomarion-pgtools/Postgres.app/Contents/Versions/18/bin/pg_restore',
    '/opt/homebrew/bin/pg_restore',
    '/usr/local/bin/pg_restore',
    '/Applications/Postgres.app/Contents/Versions/latest/bin/pg_restore',
  ])
  const pgDumpall = executable('pg_dumpall', [
    '/private/tmp/nomarion-pgtools/Postgres.app/Contents/Versions/18/bin/pg_dumpall',
    '/opt/homebrew/bin/pg_dumpall',
    '/usr/local/bin/pg_dumpall',
    '/Applications/Postgres.app/Contents/Versions/latest/bin/pg_dumpall',
  ])
  if (!pgDump) {
    manifest.database = { captured: false, reason: 'pg_dump unavailable' }
    manifest.limitations.push('Canonical database dump unavailable because pg_dump is not installed.')
    return
  }
  const primary = pooler?.find((entry) => entry.database_type === 'PRIMARY') ?? pooler?.[0]
  if (!primary || !envValues.SUPABASE_DB_PASSWORD) {
    manifest.database = { captured: false, reason: 'pooler configuration or password unavailable' }
    manifest.limitations.push('Canonical database dump lacks a pooler endpoint or database password.')
    return
  }
  const databaseDir = join(snapshotRoot, 'database')
  mkdirPrivate(databaseDir)
  const dumpPath = join(databaseDir, 'house-planr.dump')
  const schemaPath = join(databaseDir, 'schema.sql')
  const extractedPath = join(databaseDir, 'restore.sql')
  const rolesPath = join(databaseDir, 'roles.sql')
  const commonArgs = [
    '--host', primary.db_host,
    '--port', String(primary.db_port),
    '--username', primary.db_user,
    '--dbname', primary.db_name,
  ]
  const childEnv = {
    ...process.env,
    PGPASSWORD: envValues.SUPABASE_DB_PASSWORD,
    PGSSLMODE: 'require',
    PGCONNECT_TIMEOUT: '15',
  }
  try {
    runCaptured(pgDump, [...commonArgs, '--format=custom', '--file', dumpPath], { env: childEnv })
    chmodSync(dumpPath, 0o600)
    runCaptured(pgDump, [...commonArgs, '--schema-only', '--file', schemaPath], { env: childEnv })
    chmodSync(schemaPath, 0o600)
    let archiveEntries = null
    if (pgRestore) {
      const listing = runCaptured(pgRestore, ['--list', dumpPath])
      privateWrite(join(databaseDir, 'archive-list.txt'), listing)
      archiveEntries = listing.split(/\r?\n/).filter((line) => line && !line.startsWith(';')).length
      runCaptured(pgRestore, ['--file', extractedPath, dumpPath])
      chmodSync(extractedPath, 0o600)
    } else {
      manifest.limitations.push('pg_restore is unavailable, so the custom dump archive could not be listed locally.')
    }
    let rolesCaptured = false
    if (pgDumpall) {
      try {
        runCaptured(
          pgDumpall,
          [
            '--host', primary.db_host,
            '--port', String(primary.db_port),
            '--username', primary.db_user,
            '--roles-only',
            '--file', rolesPath,
          ],
          { env: childEnv },
        )
        chmodSync(rolesPath, 0o600)
        rolesCaptured = true
      } catch (error) {
        manifest.limitations.push(`Database roles dump unavailable: ${error.message}`)
      }
    } else {
      manifest.limitations.push('pg_dumpall is unavailable, so database roles were not captured separately.')
    }
    manifest.database = {
      captured: true,
      format: 'PostgreSQL custom archive plus plain schema SQL',
      archive_entries: archiveEntries,
      dump_bytes: statSync(dumpPath).size,
      dump_sha256: sha256File(dumpPath),
      schema_bytes: statSync(schemaPath).size,
      schema_sha256: sha256File(schemaPath),
      extracted_sql_bytes: existsSync(extractedPath) ? statSync(extractedPath).size : null,
      extracted_sql_sha256: existsSync(extractedPath) ? sha256File(extractedPath) : null,
      roles_captured: rolesCaptured,
      roles_bytes: rolesCaptured ? statSync(rolesPath).size : null,
      roles_sha256: rolesCaptured ? sha256File(rolesPath) : null,
      pg_dump_version: runCaptured(pgDump, ['--version']).trim(),
    }
  } catch (error) {
    manifest.database = { captured: false, reason: error.message }
    manifest.limitations.push(`Canonical database dump failed: ${error.message}`)
  }
}

async function main() {
  mkdirPrivate(snapshotRoot)
  const token = readAccessToken()
  if (!existsSync(sourceEnvPath)) throw new Error(`Missing House Planr server environment at ${sourceEnvPath}.`)
  const envValues = parseEnv(sourceEnvPath)
  if (envValues.SUPABASE_PROJECT_REF !== PROJECT_REF) {
    throw new Error('House Planr local server environment references a different Supabase project.')
  }

  const project = await managementRequest(token, 'GET', `/v1/projects/${PROJECT_REF}`)
  if (project.name !== PROJECT_NAME || (project.ref ?? project.id) !== PROJECT_REF) {
    throw new Error('Live project identity does not match the fixed House Planr preservation target.')
  }
  privateJson(join(snapshotRoot, 'cloud-config', 'project.json'), project)
  manifest.project_status = project.status

  const captures = await Promise.all([
    captureEndpoint(token, 'backups', `/v1/projects/${PROJECT_REF}/database/backups`),
    captureEndpoint(token, 'backup-schedule', `/v1/projects/${PROJECT_REF}/database/backups/schedule`),
    captureEndpoint(token, 'auth', `/v1/projects/${PROJECT_REF}/config/auth`),
    captureEndpoint(token, 'storage', `/v1/projects/${PROJECT_REF}/config/storage`),
    captureEndpoint(token, 'storage-buckets', `/v1/projects/${PROJECT_REF}/storage/buckets`),
    captureEndpoint(token, 'postgres', `/v1/projects/${PROJECT_REF}/config/database/postgres`),
    captureEndpoint(token, 'pooler', `/v1/projects/${PROJECT_REF}/config/database/pooler`),
    captureEndpoint(token, 'api-keys', `/v1/projects/${PROJECT_REF}/api-keys`),
    captureEndpoint(token, 'edge-functions', `/v1/projects/${PROJECT_REF}/functions`),
    captureEndpoint(token, 'service-config', `/v2/projects/${PROJECT_REF}/config`),
  ])
  const [backups, , , , , , pooler, apiKeys] = captures
  manifest.backups = backups

  captureSource()
  captureDatabase(pooler, envValues)
  await captureStorage(token, apiKeys)

  manifest.pause_restore_window = {
    duration: '1 year',
    source: 'https://supabase.com/docs/guides/platform/free-project-pausing',
    note: 'The platform restore window is not a substitute for this independently verified local preservation bundle.',
  }
  manifest.completed_at = new Date().toISOString()
  privateJson(join(snapshotRoot, 'manifest.json'), manifest)

  const checksumLines = walkFiles(snapshotRoot)
    .filter((path) => basename(path) !== 'SHA256SUMS')
    .sort()
    .map((path) => `${sha256File(path)}  ${relative(snapshotRoot, path)}`)
  privateWrite(join(snapshotRoot, 'SHA256SUMS'), `${checksumLines.join('\n')}\n`)

  console.log(`House Planr preservation bundle: ${snapshotRoot}`)
  console.log(
    `Database: ${manifest.database.captured ? `${manifest.database.dump_bytes} bytes, ${manifest.database.archive_entries ?? 'unlisted'} archive entries` : 'INCOMPLETE'}`,
  )
  console.log(
    `Storage: ${manifest.storage.downloaded ?? 0}/${manifest.storage.object_count ?? 'unknown'} objects, ${manifest.storage.bytes ?? 0} bytes`,
  )
  console.log(`Artifacts checksummed: ${checksumLines.length}. Limitations recorded: ${manifest.limitations.length}.`)
  if (!manifest.database.captured || !manifest.storage.captured) process.exitCode = 2
}

main().catch((error) => printFatal(error))
