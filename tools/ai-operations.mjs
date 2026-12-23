#!/usr/bin/env node
// Metadata only. Never selects transcripts, attachments, or provider payloads.
import { createClient } from '@supabase/supabase-js'
import { readServerEnv } from './infra-common.mjs'

const mode = process.argv[2] ?? 'status'
if (!['status', 'recover', 'pause', 'resume'].includes(mode)) {
  console.error('Usage: node tools/ai-operations.mjs [status|recover|pause|resume]')
  process.exit(1)
}
try {
  const env = readServerEnv()
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  if (mode === 'recover') {
    const result = await db.rpc('ai_maintenance')
    if (result.error) throw new Error('maintenance')
    console.log(result.data)
  } else if (mode === 'pause' || mode === 'resume') {
    const result = await db.from('ai_runtime_policy').update({ enabled: mode === 'resume' }).eq('singleton', true)
    if (result.error) throw new Error('policy')
    console.log(`AI admission ${mode === 'resume' ? 'resumed' : 'paused'}; model and budget restrictions preserved.`)
  }
  const date = new Date()
  const starts = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)).toISOString()
  const results = await Promise.all([
    db.from('ai_runtime_policy').select('enabled,monthly_cap,allowed_models').single(),
    db.from('ai_global_periods').select('used,held').eq('starts', starts).maybeSingle(),
    db.from('ai_operational_alerts').select('source,kind,amount,created_at').is('resolved_at', null).order('created_at', { ascending: false }).limit(50),
  ])
  if (results.some(result => result.error)) throw new Error('status')
  console.log(JSON.stringify({ policy: results[0].data, month: starts, usageMicroUsd: results[1].data ?? { used: 0, held: 0 }, alerts: results[2].data }, null, 2))
} catch {
  console.error('AI operation failed. Check backend connectivity, credentials, and applied migrations. Private error details suppressed.')
  process.exitCode = 1
}
