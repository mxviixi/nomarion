#!/usr/bin/env node
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const origin='https://nomarion.com'
const parseEnv=(path)=>Object.fromEntries(readFileSync(path,'utf8').split(/\r?\n/).map(line=>line.match(/^([^#=]+)=(.*)$/)).filter(Boolean).map(([,k,v])=>[k.trim(),v.trim()]))
const publicEnv=parseEnv('.env.local'); const serverEnv=parseEnv('.local/server.env')
let disposableUser=null
const adminHeaders={apikey:serverEnv.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${serverEnv.SUPABASE_SERVICE_ROLE_KEY}`,'content-type':'application/json'}
async function removeQaAccount(account){
  const password=`Qa-${crypto.randomUUID()}!`
  const changed=await fetch(`${serverEnv.SUPABASE_URL}/auth/v1/admin/users/${account.id}`,{method:'PUT',headers:adminHeaders,body:JSON.stringify({password})}); assert.ok(changed.ok,'Could not prepare QA account cleanup')
  const signed=await fetch(`${publicEnv.VITE_SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:publicEnv.VITE_SUPABASE_ANON_KEY,'content-type':'application/json'},body:JSON.stringify({email:account.email,password})}); assert.ok(signed.ok,'Could not authenticate QA account cleanup')
  const token=(await signed.json()).access_token
  const removed=await fetch(`${publicEnv.VITE_SUPABASE_URL}/rest/v1/rpc/delete_account`,{method:'POST',headers:{apikey:publicEnv.VITE_SUPABASE_ANON_KEY,Authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({p_confirmation:'DELETE MY ACCOUNT'})}); if(!removed.ok){const problem=await removed.json();throw new Error(`Product account cleanup failed (${removed.status}: ${problem.message ?? problem.code ?? 'unknown'})`)}
}
const existing=await fetch(`${serverEnv.SUPABASE_URL}/auth/v1/admin/users?per_page=1000`,{headers:adminHeaders}).then(r=>r.json())
for(const account of existing.users??[]) if(account.email?.startsWith('ai-history-')&&account.email.endsWith('@example.test')) await removeQaAccount(account)
let credential=JSON.parse(readFileSync('.local/household-credentials.json','utf8')).users[0]
let auth=await fetch(`${publicEnv.VITE_SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:publicEnv.VITE_SUPABASE_ANON_KEY,'content-type':'application/json'},body:JSON.stringify({email:credential.email,password:credential.password})})
if(!auth.ok){
  credential={email:`ai-history-${crypto.randomUUID()}@example.test`,password:`Qa-${crypto.randomUUID()}!`}
  const created=await fetch(`${serverEnv.SUPABASE_URL}/auth/v1/admin/users`,{method:'POST',headers:adminHeaders,body:JSON.stringify({email:credential.email,password:credential.password,email_confirm:true,user_metadata:{display_name:'AI history QA'}})})
  const createdBody=await created.json(); if(!created.ok) throw new Error(`Could not create disposable verification account (${created.status}: ${createdBody.error_code ?? 'unknown'}; ${createdBody.msg ?? 'no detail'})`); disposableUser=createdBody.id
  auth=await fetch(`${publicEnv.VITE_SUPABASE_URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:publicEnv.VITE_SUPABASE_ANON_KEY,'content-type':'application/json'},body:JSON.stringify({email:credential.email,password:credential.password})})
}
assert.equal(auth.ok,true,'Production verification sign-in failed')
const session=await auth.json(); const user=session.user.id
const restHeaders={apikey:publicEnv.VITE_SUPABASE_ANON_KEY,Authorization:`Bearer ${session.access_token}`}
const memberships=await fetch(`${publicEnv.VITE_SUPABASE_URL}/rest/v1/household_members?select=household_id&user_id=eq.${user}&limit=1`,{headers:restHeaders}).then(r=>r.json())
assert.ok(memberships[0]?.household_id,'Verification user has no household')
const household=memberships[0].household_id
const api=async(path,options={})=>{const response=await fetch(`${origin}/api${path}`,{...options,headers:{Authorization:`Bearer ${session.access_token}`,'content-type':'application/json',...options.headers}});const value=await response.json();assert.equal(response.headers.get('cache-control'),'no-store');assert.ok(response.ok,`${path} failed with ${value.error}`);return value}
const post=(body)=>({method:'POST',body:JSON.stringify(body)})
const before=await fetch(`${serverEnv.SUPABASE_URL}/rest/v1/ai_global_periods?select=used&order=starts.desc&limit=1`,{headers:{apikey:serverEnv.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${serverEnv.SUPABASE_SERVICE_ROLE_KEY}`}}).then(r=>r.json())
let conversation
try {
  conversation=await api('/ai/conversations',post({household,focus:'home'}))
  await api(`/ai/conversations/${conversation.id}/category`,post({category:'notes'}))
  let rows=await api(`/ai/conversations?household=${household}&q=${encodeURIComponent('New conversation')}`)
  assert.ok(rows.some(row=>row.id===conversation.id && row.category==='notes'))
  await api(`/ai/conversations/${conversation.id}/automatic`,post({}))
  await api(`/ai/conversations/${conversation.id}/runs`,post({message:'Reply with one sentence of at least thirty words about routine home maintenance.',model:'gpt-5.6-luna',useWallet:false,requestId:crypto.randomUUID()}))
  let detail
  for(let attempt=0;attempt<40;attempt+=1){await new Promise(resolve=>setTimeout(resolve,1500));detail=await api(`/ai/conversations/${conversation.id}`);if(!['pending','running'].includes(detail.run?.state))break}
  assert.equal(detail.run?.state,'completed','Minimal classification run did not complete')
  let classified
  for(let attempt=0;attempt<20;attempt+=1){rows=await api(`/ai/conversations?household=${household}`);classified=rows.find(row=>row.id===conversation.id);if(classified?.classification_source==='automatic')break;await new Promise(resolve=>setTimeout(resolve,1000))}
  if(classified?.classification_source!=='automatic'){
    const usage=await fetch(`${serverEnv.SUPABASE_URL}/rest/v1/ai_classification_usage?select=state,actual,provider_id&conversation_id=eq.${conversation.id}`,{headers:adminHeaders}).then(r=>r.json())
    throw new Error(`Classification did not complete (${usage.length ? `${usage[0].state}, actual=${usage[0].actual}, provider=${Boolean(usage[0].provider_id)}` : 'no reservation'})`)
  }
  await api(`/ai/conversations/${conversation.id}/category`,post({category:'notes'}))
  const reclassified=await api(`/ai/conversations/${conversation.id}/automatic`,post({}))
  assert.equal(reclassified.classification_source,'automatic','Explicit automatic categorization did not reclassify immediately')
  await api(`/ai/conversations/${conversation.id}/favorite`,post({}))
  await api(`/ai/conversations/${conversation.id}/archive`,post({}))
  rows=await api(`/ai/conversations?household=${household}&view=archived`); assert.ok(rows.some(row=>row.id===conversation.id && row.favorite))
  await api(`/ai/conversations/${conversation.id}/restore`,post({}))
} finally {
  if(conversation) await api(`/ai/conversations/${conversation.id}`,{method:'DELETE'})
  if(disposableUser) await removeQaAccount({id:disposableUser,email:credential.email})
}
const after=await fetch(`${serverEnv.SUPABASE_URL}/rest/v1/ai_global_periods?select=used&order=starts.desc&limit=1`,{headers:{apikey:serverEnv.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${serverEnv.SUPABASE_SERVICE_ROLE_KEY}`}}).then(r=>r.json())
const spend=Math.max(0,Number(after[0]?.used??0)-Number(before[0]?.used??0))
console.log(`Authenticated AI history verification passed; synthetic conversation removed; total response plus classification spend: ${spend} micro-USD.`)
