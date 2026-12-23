#!/usr/bin/env node
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  assertPrivateFile,
  assertProjectOwnedByState,
  credentialsPath,
  localDir,
  managementRequest,
  parseArgs,
  printFatal,
  projectRequest,
  readAccessToken,
  readJson,
  readServerEnv,
  readState,
  rootDir,
  runSql,
  serverEnvPath,
  sha256,
  sqlLiteral,
  statePath,
  writePrivateFile,
  writeState,
} from './infra-common.mjs'

import { readSeedIdentities } from './seed-identities.mjs'

const PROJECT_NAME = 'nomarion'
const PROJECT_URL = (ref) => `https://${ref}.supabase.co`
const SITE_URL = 'https://nomarion.com'
const REDIRECT_URLS = [
  'https://nomarion.com',
  'https://nomarion.com/auth/update-password',
  'https://www.nomarion.com',
  'https://www.nomarion.com/auth/update-password',
  'http://localhost:5173',
  'http://localhost:5173/auth/update-password',
  'http://localhost:4173',
  'http://localhost:4173/auth/update-password',
]
const DEFAULT_REGION_GROUP = 'americas'
const FREE_ACTIVE_PROJECT_LIMIT = 2
const PROVISIONER = 'nomarion-infra-v1'
const SEED_VERSION = 'initial-household-v1'
const HOOK_FUNCTION = 'hook_validate_invited_signup'
const HOOK_URI = `pg-functions://postgres/public/${HOOK_FUNCTION}`
const MIGRATIONS_DIR = join(rootDir, 'supabase', 'migrations')
const PUBLIC_ENV_PATH = join(rootDir, '.env.local')

function usage() {
  console.log(`Usage: node tools/infra-supabase.mjs <phase> [options]

Phases:
  inspect                 Read organizations, plans, projects, and free capacity
  provision [--org SLUG] Create a dedicated free Nomarion project and lock signups
  migrate                 Apply pending SQL files with a remote checksum ledger
  seed                    Create the two accounts, seed Liu, then enable invite-gated signup

The token is read from SUPABASE_ACCESS_TOKEN, ${join(localDir, 'supabase-access-token')},
or the macOS Keychain entry created by Supabase CLI login.
No phase selects or modifies an existing project unless ${statePath} records that this
provisioner created it.`)
}

function projectRef(project) {
  return project.ref ?? project.id
}

function isActiveProject(project) {
  return project.status !== 'INACTIVE'
}

async function inventory(token) {
  const [organizations, projects] = await Promise.all([
    managementRequest(token, 'GET', '/v1/organizations'),
    managementRequest(token, 'GET', '/v1/projects'),
  ])
  const details = await Promise.all(
    organizations.map(async (organization) => ({
      ...organization,
      ...(await managementRequest(
        token,
        'GET',
        `/v1/organizations/${encodeURIComponent(organization.slug)}`,
      )),
    })),
  )
  const organizationsById = new Map(details.map((organization) => [organization.id, organization]))
  const freeActiveProjects = projects.filter((project) => {
    const organization = organizationsById.get(project.organization_id)
    return organization?.plan === 'free' && isActiveProject(project)
  })
  return {
    organizations: details,
    projects,
    freeActiveProjects,
    freeCapacity: Math.max(0, FREE_ACTIVE_PROJECT_LIMIT - freeActiveProjects.length),
  }
}

function printInventory(current) {
  console.log('Supabase organizations:')
  for (const organization of current.organizations) {
    const count = current.projects.filter((project) => project.organization_id === organization.id).length
    console.log(`  ${organization.name} (${organization.slug}): plan=${organization.plan}, projects=${count}`)
  }
  console.log('Supabase projects:')
  if (!current.projects.length) console.log('  none')
  for (const project of current.projects) {
    console.log(
      `  ${project.name} (${projectRef(project)}): org=${project.organization_slug ?? project.organization_id}, status=${project.status}`,
    )
  }
  console.log(
    `Visible active free projects: ${current.freeActiveProjects.length}/${FREE_ACTIVE_PROJECT_LIMIT}; free capacity=${current.freeCapacity}.`,
  )
  console.log(
    'Supabase also applies the free-project limit across organizations where account members are Owner or Admin; project creation remains subject to the server-side quota check.',
  )
}

function chooseFreeOrganization(current, requestedSlug) {
  const freeOrganizations = current.organizations.filter((organization) => organization.plan === 'free')
  if (requestedSlug) {
    const organization = current.organizations.find((candidate) => candidate.slug === requestedSlug)
    if (!organization) throw new Error(`Organization ${requestedSlug} is not visible to this token.`)
    if (organization.plan !== 'free') {
      throw new Error(`Organization ${requestedSlug} uses plan ${organization.plan}; only plan=free is allowed.`)
    }
    return organization
  }
  if (freeOrganizations.length === 0) throw new Error('No Free Plan organization is available.')
  if (freeOrganizations.length > 1) {
    throw new Error('More than one Free Plan organization is available. Re-run with --org <slug>.')
  }
  return freeOrganizations[0]
}

async function waitForProject(token, ref) {
  process.stdout.write('Waiting for the project services')
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const project = await managementRequest(token, 'GET', `/v1/projects/${ref}`)
    if (project.status === 'ACTIVE_HEALTHY') {
      console.log(' ready.')
      return project
    }
    if (project.status && /FAILED|REMOVED|UNKNOWN/.test(project.status)) {
      throw new Error(`Project entered terminal status ${project.status}.`)
    }
    process.stdout.write('.')
    await new Promise((resolve) => setTimeout(resolve, 5000))
  }
  throw new Error('Project did not become ACTIVE_HEALTHY within five minutes.')
}

async function getOwnedProject(token) {
  const state = readState()
  if (state.provisioner !== PROVISIONER) {
    throw new Error(`${statePath} was not written by ${PROVISIONER}.`)
  }
  const current = await inventory(token)
  const project = current.projects.find((candidate) => projectRef(candidate) === state.project_ref)
  if (!project) throw new Error(`Provisioned project ${state.project_ref} is not visible to this token.`)
  assertProjectOwnedByState(project, state)
  const organization = current.organizations.find((candidate) => candidate.id === project.organization_id)
  if (!organization || organization.plan !== 'free') {
    throw new Error('The provisioned project is no longer in a verified Free Plan organization; refusing mutation.')
  }
  return { state, current, project, organization }
}

async function inspect(token) {
  const current = await inventory(token)
  printInventory(current)
  const state = readState({ required: false })
  if (state) {
    const project = current.projects.find((candidate) => projectRef(candidate) === state.project_ref)
    if (project) {
      assertProjectOwnedByState(project, state)
      console.log(`Local state owns Nomarion project ${state.project_ref}.`)
    } else {
      console.log(`Local state references unavailable project ${state.project_ref}; mutation phases will stop.`)
    }
  } else {
    console.log('No locally owned Nomarion project is recorded.')
  }
}

async function provision(token, requestedOrg) {
  const current = await inventory(token)
  printInventory(current)
  const previousState = readState({ required: false })
  const matches = current.projects.filter((project) => project.name === PROJECT_NAME)
  let project
  let state = previousState

  if (matches.length) {
    if (matches.length !== 1) throw new Error('Multiple projects named nomarion exist; refusing to select one.')
    project = matches[0]
    assertProjectOwnedByState(project, previousState)
    console.log(`Reusing locally owned Nomarion project ${projectRef(project)}.`)
  } else {
    if (previousState) {
      throw new Error(`${statePath} exists but its project is unavailable; refusing to create a replacement.`)
    }
    if (current.freeCapacity < 1) {
      throw new Error('The visible active Free Plan project quota is full; no project was created.')
    }
    const organization = chooseFreeOrganization(
      current,
      requestedOrg ?? process.env.SUPABASE_ORG_SLUG?.trim(),
    )
    const dbPassword = `${randomBytes(30).toString('base64url')}!`
    const body = {
      name: PROJECT_NAME,
      organization_slug: organization.slug,
      db_pass: dbPassword,
      region_selection: process.env.SUPABASE_REGION
        ? { type: 'specific', code: process.env.SUPABASE_REGION }
        : { type: 'smartGroup', code: process.env.SUPABASE_REGION_GROUP ?? DEFAULT_REGION_GROUP },
    }
    console.log(`Creating ${PROJECT_NAME} in Free Plan organization ${organization.slug}.`)
    project = await managementRequest(token, 'POST', '/v1/projects', body)
    const ref = projectRef(project)
    state = {
      version: 1,
      provisioner: PROVISIONER,
      project_name: PROJECT_NAME,
      project_ref: ref,
      organization_id: organization.id,
      organization_slug: organization.slug,
      created_at: new Date().toISOString(),
      seeded_users: {},
    }
    writeState(state)
    writePrivateFile(
      serverEnvPath,
      `SUPABASE_URL=${PROJECT_URL(ref)}\nSUPABASE_DB_PASSWORD=${dbPassword}\nSUPABASE_PROJECT_REF=${ref}\n`,
    )
    console.log(`Created project ${ref}; local ownership state and database password were saved privately.`)
  }

  const ref = projectRef(project)
  project = await waitForProject(token, ref)
  const organization = current.organizations.find((candidate) => candidate.id === project.organization_id)
  if (!organization || organization.plan !== 'free') {
    throw new Error('Project organization is not verified as Free Plan; refusing configuration.')
  }

  const seeded = Boolean(state.seed_completed_at)
  await managementRequest(token, 'PATCH', `/v1/projects/${ref}/config/auth`, seeded
    ? {
        disable_signup: false,
        site_url: SITE_URL,
        uri_allow_list: REDIRECT_URLS.join(','),
        hook_before_user_created_enabled: true,
        hook_before_user_created_uri: HOOK_URI,
      }
    : {
        disable_signup: true,
        site_url: SITE_URL,
        uri_allow_list: REDIRECT_URLS.join(','),
        hook_before_user_created_enabled: false,
      })
  console.log(
    seeded
      ? 'Auth remains protected by invite-gated signup; site and redirect URLs refreshed.'
      : 'Auth is locked: public signup disabled; site and redirect URLs configured.',
  )

  const keys = await managementRequest(token, 'GET', `/v1/projects/${ref}/api-keys`)
  const publicEntry = keys.find((key) => key.name === 'anon')
    ?? keys.find((key) => key.type === 'publishable')
  const serviceEntry = keys.find((key) => key.name === 'service_role')
    ?? keys.find((key) => key.type === 'secret')
  const publicKey = publicEntry?.api_key ?? publicEntry?.key
  const serviceKey = serviceEntry?.api_key ?? serviceEntry?.key
  if (!publicKey || !serviceKey) throw new Error('The public and service project keys could not both be retrieved.')

  const existingServer = existsSync(serverEnvPath) ? readServerEnv() : {}
  writePrivateFile(
    PUBLIC_ENV_PATH,
    `VITE_SUPABASE_URL=${PROJECT_URL(ref)}\nVITE_SUPABASE_ANON_KEY=${publicKey}\n`,
  )
  writePrivateFile(
    serverEnvPath,
    [
      `SUPABASE_URL=${PROJECT_URL(ref)}`,
      `SUPABASE_SERVICE_ROLE_KEY=${serviceKey}`,
      ...(existingServer.SUPABASE_DB_PASSWORD
        ? [`SUPABASE_DB_PASSWORD=${existingServer.SUPABASE_DB_PASSWORD}`]
        : []),
      `SUPABASE_PROJECT_REF=${ref}`,
      '',
    ].join('\n'),
  )
  console.log('Wrote public browser configuration to .env.local and private server credentials to .local/server.env.')
}

function localMigrations() {
  if (!existsSync(MIGRATIONS_DIR)) throw new Error(`Missing migration directory ${MIGRATIONS_DIR}.`)
  const files = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith('.sql')).sort()
  if (!files.length) throw new Error(`No SQL migrations found in ${MIGRATIONS_DIR}.`)
  const migrations = files.map((filename) => {
    const match = filename.match(/^(\d{8,14})_([a-z0-9][a-z0-9_-]*)\.sql$/)
    if (!match) {
      throw new Error(`${filename} must use <8-14 digit version>_<name>.sql naming.`)
    }
    const sql = readFileSync(join(MIGRATIONS_DIR, filename), 'utf8')
    if (!sql.trim()) throw new Error(`${filename} is empty.`)
    return { filename, version: match[1], name: match[2], sql, checksum: sha256(sql) }
  })
  const versions = new Set()
  for (const migration of migrations) {
    if (versions.has(migration.version)) throw new Error(`Duplicate migration version ${migration.version}.`)
    versions.add(migration.version)
  }
  return migrations
}

async function migrationHistory(token, ref) {
  const [{ standard_table: standardTable, checksum_table: checksumTable } = {}] = await runSql(
    token,
    ref,
    `select
      to_regclass('supabase_migrations.schema_migrations')::text as standard_table,
      to_regclass('supabase_migrations.nomarion_migration_checksums')::text as checksum_table`,
  )
  const standard = standardTable
    ? await runSql(token, ref, 'select version, name from supabase_migrations.schema_migrations order by version')
    : []
  const checksums = checksumTable
    ? await runSql(
        token,
        ref,
        'select version, filename, sha256 from supabase_migrations.nomarion_migration_checksums order by version',
      )
    : []
  return { standard, checksums }
}

function validateMigrationHistory(migrations, history) {
  const localByVersion = new Map(migrations.map((migration) => [migration.version, migration]))
  const standardByVersion = new Map(history.standard.map((migration) => [migration.version, migration]))
  const checksumByVersion = new Map(history.checksums.map((migration) => [migration.version, migration]))

  for (const version of new Set([...standardByVersion.keys(), ...checksumByVersion.keys()])) {
    const local = localByVersion.get(version)
    if (!local) throw new Error(`Remote migration ${version} has no matching local file.`)
    const standard = standardByVersion.get(version)
    const checksum = checksumByVersion.get(version)
    if (!standard || !checksum) {
      throw new Error(`Remote migration ${version} lacks one of the standard/checksum ledger entries.`)
    }
    if (checksum.sha256 !== local.checksum || checksum.filename !== local.filename) {
      throw new Error(`Checksum mismatch for already-applied migration ${local.filename}; no SQL was run.`)
    }
  }

  let sawPending = false
  return migrations.filter((migration) => {
    const applied = standardByVersion.has(migration.version)
    if (!applied) sawPending = true
    else if (sawPending) throw new Error(`Applied migration ${migration.filename} follows a pending migration.`)
    return !applied
  })
}

function migrationQuery(migration) {
  return `begin;
${migration.sql.trim()}\n
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[] not null default array[]::text[],
  name text
);
alter table supabase_migrations.schema_migrations add column if not exists statements text[];
alter table supabase_migrations.schema_migrations add column if not exists name text;
create table if not exists supabase_migrations.nomarion_migration_checksums (
  version text primary key,
  filename text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz not null default now()
);
insert into supabase_migrations.schema_migrations(version, name, statements)
values (${sqlLiteral(migration.version)}, ${sqlLiteral(migration.name)}, array[${sqlLiteral(migration.sql)}]);
insert into supabase_migrations.nomarion_migration_checksums(version, filename, sha256)
values (${sqlLiteral(migration.version)}, ${sqlLiteral(migration.filename)}, ${sqlLiteral(migration.checksum)});
commit;`
}

async function migrate(token) {
  const { project } = await getOwnedProject(token)
  const ref = projectRef(project)
  await waitForProject(token, ref)
  const migrations = localMigrations()
  const history = await migrationHistory(token, ref)
  const pending = validateMigrationHistory(migrations, history)
  if (!pending.length) {
    console.log(`All ${migrations.length} migration(s) match the remote checksum ledger.`)
    return
  }
  for (const migration of pending) {
    console.log(`Applying ${migration.filename}.`)
    await runSql(token, ref, migrationQuery(migration))
    const updated = await migrationHistory(token, ref)
    validateMigrationHistory(
      migrations.filter((candidate) => candidate.version <= migration.version),
      {
        standard: updated.standard.filter((candidate) => candidate.version <= migration.version),
        checksums: updated.checksums.filter((candidate) => candidate.version <= migration.version),
      },
    )
  }
  console.log(`Applied ${pending.length} migration(s); all checksums verified.`)
}

function loadCredentials() {
  const people = readSeedIdentities()
  if (!existsSync(credentialsPath)) {
    throw new Error(`Missing ${credentialsPath}. Run node tools/infra-generate-credentials.mjs first.`)
  }
  assertPrivateFile(credentialsPath)
  const credentials = readJson(credentialsPath, 'household credentials')
  if (credentials.version !== 1 || !Array.isArray(credentials.users) || credentials.users.length !== 2) {
    throw new Error('Household credentials do not match version 1 of the two-user format.')
  }
  const emails = new Set(credentials.users.map((user) => user.email))
  if (!emails.has(people[0].email) || !emails.has(people[1].email)) {
    throw new Error('Household credentials do not contain the expected accounts.')
  }
  const matt = credentials.users.find((user) => user.email === people[0].email)
  const arielle = credentials.users.find((user) => user.email === people[1].email)
  if (
    matt.display_name !== people[0].display_name
    || matt.role !== 'admin'
    || arielle.display_name !== people[1].display_name
    || arielle.role !== 'member'
    || typeof matt.password !== 'string'
    || matt.password.length < 32
    || typeof arielle.password !== 'string'
    || arielle.password.length < 32
  ) {
    throw new Error('Household credential identities, roles, or password lengths are invalid.')
  }
  if (new Set(credentials.users.map((user) => user.password)).size !== 2) {
    throw new Error('Household account passwords must be unique.')
  }
  return credentials.users
}

async function listAuthUsers(url, serviceKey) {
  const users = []
  for (let page = 1; ; page += 1) {
    const data = await projectRequest(url, serviceKey, 'GET', `/auth/v1/admin/users?page=${page}&per_page=1000`)
    const batch = data?.users ?? []
    users.push(...batch)
    if (batch.length < 1000) break
  }
  return users
}

async function ensureAuthUser(url, serviceKey, credential, state, knownUsers) {
  state.seeded_users ??= {}
  const existing = knownUsers.find(
    (user) => user.email?.toLocaleLowerCase('en-US') === credential.email.toLocaleLowerCase('en-US'),
  )
  const recordedId = state.seeded_users?.[credential.email]
  if (existing) {
    const marker = existing.app_metadata?.provisioned_by
    if (recordedId !== existing.id && marker !== PROVISIONER) {
      throw new Error(`Refusing to take over existing unowned auth account ${credential.email}.`)
    }
    if (recordedId && recordedId !== existing.id) {
      throw new Error(`Recorded user ID for ${credential.email} does not match the auth account.`)
    }
    if (!recordedId) {
      await projectRequest(url, serviceKey, 'PUT', `/auth/v1/admin/users/${existing.id}`, {
        password: credential.password,
        email_confirm: true,
        user_metadata: { display_name: credential.display_name },
        app_metadata: { ...existing.app_metadata, provisioned_by: PROVISIONER },
      })
      state.seeded_users[credential.email] = existing.id
      writeState(state)
    }
    console.log(`Verified provisioned auth account ${credential.email}.`)
    return existing.id
  }
  if (recordedId) throw new Error(`Recorded auth account ${credential.email} is missing; refusing to recreate it.`)
  const created = await projectRequest(url, serviceKey, 'POST', '/auth/v1/admin/users', {
    email: credential.email,
    password: credential.password,
    email_confirm: true,
    user_metadata: { display_name: credential.display_name },
    app_metadata: { provisioned_by: PROVISIONER },
  })
  const id = created?.id ?? created?.user?.id
  if (!id) throw new Error(`Auth did not return an ID for ${credential.email}.`)
  state.seeded_users ??= {}
  state.seeded_users[credential.email] = id
  writeState(state)
  knownUsers.push(created?.user ?? created)
  console.log(`Created and confirmed auth account ${credential.email} without sending email.`)
  return id
}

async function assertMigrationsCurrent(token, ref) {
  const migrations = localMigrations()
  const history = await migrationHistory(token, ref)
  const pending = validateMigrationHistory(migrations, history)
  if (pending.length) {
    throw new Error(`Migration ${pending[0].filename} is pending. Run the migrate phase before seed.`)
  }
}

function householdSeedSql(mattId, arielleId, checksum) {
  return `do $nomarion_seed$
declare
  shared_household uuid;
  shared_role uuid;
begin
  if (select count(*) from public.households where created_by = ${sqlLiteral(mattId)}::uuid) <> 1 then
    raise exception 'Expected exactly one personal household for Matt';
  end if;
  select id into shared_household from public.households where created_by = ${sqlLiteral(mattId)}::uuid;

  if (select count(*) from public.household_roles where household_id = shared_household and is_default) <> 1 then
    raise exception 'Expected exactly one default role for Matt personal household';
  end if;
  select id into shared_role
    from public.household_roles
    where household_id = shared_household and is_default;

  update public.households set name = 'Liu' where id = shared_household;
  update public.profiles set display_name = people[0].display_name where id = ${sqlLiteral(mattId)}::uuid;
  update public.profiles set display_name = people[1].display_name where id = ${sqlLiteral(arielleId)}::uuid;

  insert into public.household_members(household_id, user_id, is_admin)
  values (shared_household, ${sqlLiteral(arielleId)}::uuid, false)
  on conflict (household_id, user_id) do nothing;

  if not exists (
    select 1 from public.household_members
    where household_id = shared_household and user_id = ${sqlLiteral(arielleId)}::uuid and not is_admin
  ) then
    raise exception 'Arielle Liu membership must exist and remain non-admin';
  end if;

  delete from public.household_role_apps
  where role_id = shared_role and app_id not in ('home', 'travel', 'design');

  insert into public.household_role_apps(role_id, app_id)
  values (shared_role, 'home'), (shared_role, 'travel'), (shared_role, 'design')
  on conflict (role_id, app_id) do nothing;

  insert into public.household_member_roles(household_id, user_id, role_id)
  values (shared_household, ${sqlLiteral(arielleId)}::uuid, shared_role)
  on conflict (household_id, user_id, role_id) do nothing;
end
$nomarion_seed$;

create table if not exists supabase_migrations.nomarion_seed_ledger (
  version text primary key,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz not null default now()
);
insert into supabase_migrations.nomarion_seed_ledger(version, sha256)
values (${sqlLiteral(SEED_VERSION)}, ${sqlLiteral(checksum)});`
}

async function seed(token) {
  const { state, project } = await getOwnedProject(token)
  const ref = projectRef(project)
  await waitForProject(token, ref)
  await assertMigrationsCurrent(token, ref)

  const authConfig = await managementRequest(token, 'GET', `/v1/projects/${ref}/config/auth`)
  const signupIsGated = authConfig.hook_before_user_created_enabled === true
    && authConfig.hook_before_user_created_uri === HOOK_URI
  if (authConfig.disable_signup !== true && !signupIsGated) {
    throw new Error('Public signup is enabled without the expected invitation hook; refusing to seed.')
  }

  const serverEnv = readServerEnv()
  if (serverEnv.SUPABASE_PROJECT_REF !== ref || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(`${serverEnvPath} does not contain service credentials for project ${ref}.`)
  }
  const url = PROJECT_URL(ref)
  if (serverEnv.SUPABASE_URL !== url) throw new Error(`${serverEnvPath} contains the wrong project URL.`)
  const serviceKey = serverEnv.SUPABASE_SERVICE_ROLE_KEY
  const people = readSeedIdentities()
  const credentials = loadCredentials()
  const knownUsers = await listAuthUsers(url, serviceKey)
  const mattCredential = credentials.find((user) => user.email === people[0].email)
  const arielleCredential = credentials.find((user) => user.email === people[1].email)
  const mattId = await ensureAuthUser(url, serviceKey, mattCredential, state, knownUsers)
  const arielleId = await ensureAuthUser(url, serviceKey, arielleCredential, state, knownUsers)

  const seedChecksum = sha256(
    JSON.stringify({ version: SEED_VERSION, mattId, arielleId, apps: ['home', 'travel', 'design'] }),
  )
  const [{ ledger } = {}] = await runSql(
    token,
    ref,
    `select to_regclass('supabase_migrations.nomarion_seed_ledger')::text as ledger`,
  )
  if (ledger) {
    const rows = await runSql(
      token,
      ref,
      `select version, sha256 from supabase_migrations.nomarion_seed_ledger where version = ${sqlLiteral(SEED_VERSION)}`,
    )
    if (rows.length && rows[0].sha256 !== seedChecksum) {
      throw new Error('The existing household seed checksum does not match these provisioned account IDs.')
    }
    if (!rows.length) await runSql(token, ref, householdSeedSql(mattId, arielleId, seedChecksum))
    else console.log('Initial household seed checksum already matches; no seed data changed.')
  } else {
    await runSql(token, ref, householdSeedSql(mattId, arielleId, seedChecksum))
  }

  const verification = await runSql(
    token,
    ref,
    `select
      h.name,
      bool_or(hm.user_id = ${sqlLiteral(mattId)}::uuid and hm.is_admin) as matt_admin,
      bool_or(hm.user_id = ${sqlLiteral(arielleId)}::uuid and not hm.is_admin) as arielle_member,
      array_agg(distinct hra.app_id order by hra.app_id) filter (where hra.app_id is not null) as apps
    from public.households h
    join public.household_members hm on hm.household_id = h.id
    left join public.household_roles hr on hr.household_id = h.id and hr.is_default
    left join public.household_role_apps hra on hra.role_id = hr.id
    where h.created_by = ${sqlLiteral(mattId)}::uuid
    group by h.id, h.name`,
  )
  const seeded = verification[0]
  if (
    verification.length !== 1
    || seeded.name !== 'Liu'
    || seeded.matt_admin !== true
    || seeded.arielle_member !== true
    || JSON.stringify(seeded.apps) !== JSON.stringify(['design', 'home', 'travel'])
  ) {
    throw new Error('Seed readback did not match the required Liu household, members, and default apps.')
  }
  console.log('Verified Liu with Matt as admin, Arielle as member, and default Home/Travel/Design apps.')

  const [{ hook_ready: hookReady } = {}] = await runSql(
    token,
    ref,
    `select (
      to_regprocedure('public.${HOOK_FUNCTION}(jsonb)') is not null
      and has_function_privilege('supabase_auth_admin', 'public.${HOOK_FUNCTION}(jsonb)', 'EXECUTE')
    ) as hook_ready`,
  )
  if (!hookReady) {
    throw new Error(`Invitation hook public.${HOOK_FUNCTION}(jsonb) is missing or not executable by supabase_auth_admin.`)
  }

  await managementRequest(token, 'PATCH', `/v1/projects/${ref}/config/auth`, {
    disable_signup: false,
    site_url: SITE_URL,
    uri_allow_list: REDIRECT_URLS.join(','),
    hook_before_user_created_enabled: true,
    hook_before_user_created_uri: HOOK_URI,
  })
  const finalConfig = await managementRequest(token, 'GET', `/v1/projects/${ref}/config/auth`)
  if (
    finalConfig.disable_signup !== false
    || finalConfig.hook_before_user_created_enabled !== true
    || finalConfig.hook_before_user_created_uri !== HOOK_URI
  ) {
    throw new Error('Auth configuration readback did not confirm invite-gated signup.')
  }
  state.seed_completed_at ??= new Date().toISOString()
  writeState(state)
  console.log('Enabled signup behind the verified Before User Created invitation hook.')
  console.log('Passwords and service credentials were never displayed.')
}

let token
try {
  const { positional, options } = parseArgs(process.argv.slice(2), ['org'])
  const [phase, ...extra] = positional
  if (!phase || phase === 'help' || phase === '--help') {
    usage()
  } else {
    if (extra.length) throw new Error(`Unexpected argument ${extra[0]}.`)
    if (phase !== 'provision' && options.org) throw new Error('--org is valid only for the provision phase.')
    token = readAccessToken()
    if (phase === 'inspect') await inspect(token)
    else if (phase === 'provision') await provision(token, options.org)
    else if (phase === 'migrate') await migrate(token)
    else if (phase === 'seed') await seed(token)
    else throw new Error(`Unknown phase ${phase}.`)
  }
} catch (error) {
  printFatal(error, [token])
}
