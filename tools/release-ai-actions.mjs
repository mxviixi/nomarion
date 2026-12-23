#!/usr/bin/env node
// Scoped bridge for the intentionally deferred AI-actions migration. Travel was
// released after it, so the general ordered migrator correctly refuses the gap.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  printFatal,
  readAccessToken,
  readState,
  rootDir,
  runSql,
  sha256,
  sqlLiteral,
} from './infra-common.mjs'

const filename = '202609270001_ai_actions.sql'
const version = '202609270001'
const sql = readFileSync(join(rootDir, 'supabase/migrations', filename), 'utf8')
const hash = sha256(sql)
const mode = process.argv[2] ?? '--inspect'

try {
  assert.ok(['--inspect', '--apply', '--verify'].includes(mode), 'Use --inspect, --apply or --verify')
  const state = readState()
  assert.equal(state.project_ref, 'ybabqtixlamsmrzrczqw')
  assert.equal(state.project_name, 'nomarion')
  const token = readAccessToken()
  const query = (value) => runSql(token, state.project_ref, value)
  const history = await query(
    `select version,sha256 from supabase_migrations.nomarion_migration_checksums where version=${sqlLiteral(version)}`,
  )
  if (history.length) assert.equal(history[0].sha256, hash, 'Remote AI-actions checksum differs')

  if (mode === '--apply' && !history.length) {
    await query(`begin;
      select pg_advisory_xact_lock(hashtextextended('nomarion-ai-actions-release',0));
      ${sql}
      insert into supabase_migrations.schema_migrations(version,name,statements)
        values (${sqlLiteral(version)},'ai_actions',array[${sqlLiteral(sql)}]);
      insert into supabase_migrations.nomarion_migration_checksums(version,filename,sha256)
        values (${sqlLiteral(version)},${sqlLiteral(filename)},${sqlLiteral(hash)});
      commit;`)
  }

  const applied = await query(
    `select version,sha256 from supabase_migrations.nomarion_migration_checksums where version=${sqlLiteral(version)}`,
  )
  console.log(JSON.stringify({ migration: filename, applied: applied.length === 1, checksumMatches: applied[0]?.sha256 === hash }))

  if (mode === '--verify' || mode === '--apply') {
    assert.equal(applied[0]?.sha256, hash, 'AI actions are not applied')
    const [verified] = await query(`select
      (select action_writes_enabled from public.ai_runtime_policy where singleton) as writes_enabled,
      (select automatic_actions_enabled from public.ai_runtime_policy where singleton) as automatic_enabled,
      has_table_privilege('authenticated','public.ai_action_receipts','select') as receipt_read,
      has_table_privilege('authenticated','public.ai_action_receipts','insert,update,delete') as receipt_direct_write,
      has_function_privilege('authenticated','public.ai_execute_action_proposal_with_preference(uuid,bigint,uuid,boolean)','execute') as reviewed_execute,
      has_function_privilege('anon','public.ai_execute_action_proposal_with_preference(uuid,bigint,uuid,boolean)','execute') as anonymous_execute`)
    assert.deepEqual(verified, {
      writes_enabled: false,
      automatic_enabled: false,
      receipt_read: true,
      receipt_direct_write: false,
      reviewed_execute: true,
      anonymous_execute: false,
    })
    console.log('Hosted AI-action gates verified disabled; reviewed authenticated RPC grants are intact.')
  }
} catch (error) {
  printFatal(error)
}
