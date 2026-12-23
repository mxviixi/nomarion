#!/usr/bin/env node
// Scoped Travel release: inspect by default; --apply changes only its migration.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAccessToken, readState, runSql, rootDir, sha256, sqlLiteral, printFatal } from './infra-common.mjs';

const filename = '202609270002_travel.sql';
const version = '202609270002';
const sql = readFileSync(join(rootDir, 'supabase/migrations', filename), 'utf8');
const hash = sha256(sql);
try {
  assert.ok(['--inspect', '--apply', '--verify'].includes(process.argv[2] ?? '--inspect'), 'Use --inspect, --apply or --verify');
  const state = readState();
  assert.equal(state.project_ref, 'ybabqtixlamsmrzrczqw');
  assert.equal(state.project_name, 'nomarion');
  const token = readAccessToken();
  const query = value => runSql(token, state.project_ref, value);
  const history = await query(`select version,sha256 from supabase_migrations.nomarion_migration_checksums where version=${sqlLiteral(version)}`);
  if (history.length) assert.equal(history[0].sha256, hash, 'Remote Travel checksum differs');
  if (process.argv[2] === '--apply' && !history.length) {
    await query(`begin;
      select pg_advisory_xact_lock(hashtextextended('nomarion-travel-release',0));
      ${sql}
      insert into supabase_migrations.schema_migrations(version,name,statements) values (${sqlLiteral(version)},'travel',array[${sqlLiteral(sql)}]);
      insert into supabase_migrations.nomarion_migration_checksums(version,filename,sha256) values (${sqlLiteral(version)},${sqlLiteral(filename)},${sqlLiteral(hash)});
      commit;`);
  }
  const applied = await query(`select version,sha256 from supabase_migrations.nomarion_migration_checksums where version=${sqlLiteral(version)}`);
  console.log(JSON.stringify({ migration: filename, applied: applied.length === 1, checksumMatches: applied[0]?.sha256 === hash }));
  if (process.argv[2] === '--verify' || process.argv[2] === '--apply') {
    assert.equal(applied[0]?.sha256, hash, 'Travel is not applied');
    const [grants] = await query(`select
      (select relrowsecurity from pg_class where oid='public.travel_trips'::regclass) as rls,
      has_table_privilege('authenticated','public.travel_trips','select') as member_read,
      has_table_privilege('authenticated','public.travel_trips','insert,update,delete') as direct_write,
      has_table_privilege('anon','public.travel_trips','select') as anonymous_read,
      has_function_privilege('authenticated','public.save_travel_trip(uuid,uuid,integer,jsonb)','execute') as save_rpc,
      has_function_privilege('anon','public.save_travel_trip(uuid,uuid,integer,jsonb)','execute') as anonymous_rpc`);
    assert.deepEqual(grants, { rls: true, member_read: true, direct_write: false, anonymous_read: false, save_rpc: true, anonymous_rpc: false });
    await query(`begin;
      create temp table travel_release_context on commit drop as
        select m.household_id as household,m.user_id as owner,
          (select x.user_id from public.household_members x where x.household_id=m.household_id and x.user_id<>m.user_id limit 1) as peer,
          gen_random_uuid() as trip
        from public.household_members m where exists(select 1 from public.household_members x where x.household_id=m.household_id and x.user_id<>m.user_id) limit 1;
      grant select on travel_release_context to authenticated;
      do $$ begin if not exists(select 1 from travel_release_context) then raise exception 'Shared household fixture is required'; end if; end $$;
      select set_config('request.jwt.claim.sub',(select owner::text from travel_release_context),true);
      set local role authenticated;
      do $$ declare c record; saved jsonb; value jsonb; begin
        select * into c from travel_release_context;
        value := jsonb_build_object('title','Disposable Travel verification','start_date','2026-10-12','end_date','2026-10-17','timezone','Europe/Lisbon','shared',false,'participant_ids',jsonb_build_array(c.owner),'itinerary','[]'::jsonb,'packing','[]'::jsonb,'archived',false);
        saved := public.save_travel_trip(c.household,c.trip,0,value);
        if saved->>'owner_id'<>c.owner::text then raise exception 'Owner binding failed'; end if;
        saved := public.save_travel_trip(c.household,c.trip,0,value);
        if (saved->>'version')::int<>1 then raise exception 'Retry duplicated save'; end if;
        begin perform public.save_travel_trip(c.household,c.trip,0,value || '{"title":"Stale"}'::jsonb); raise exception 'Stale update accepted';
          exception when raise_exception then if sqlerrm <> 'Trip edit conflict' then raise; end if; end;
        if not exists(select 1 from public.travel_trips where id=c.trip) then raise exception 'Owner read failed'; end if;
        begin update public.travel_trips set shared=true where id=c.trip; raise exception 'Direct write accepted'; exception when insufficient_privilege then null; end;
      end $$;
      reset role;
      select set_config('request.jwt.claim.sub',(select peer::text from travel_release_context),true);
      set local role authenticated;
      do $$ begin if exists(select 1 from public.travel_trips where id=(select trip from travel_release_context)) then raise exception 'Private trip leaked'; end if; end $$;
      reset role;
      select set_config('request.jwt.claim.sub',(select owner::text from travel_release_context),true);
      set local role authenticated;
      do $$ declare c record; value jsonb; begin
        select * into c from travel_release_context;
        select to_jsonb(t) into value from public.travel_trips t where id=c.trip;
        perform public.save_travel_trip(c.household,c.trip,1,value || '{"shared":true}'::jsonb);
      end $$;
      reset role;
      select set_config('request.jwt.claim.sub',(select peer::text from travel_release_context),true);
      set local role authenticated;
      do $$ declare c record; value jsonb; begin
        select * into c from travel_release_context;
        select to_jsonb(t) into value from public.travel_trips t where id=c.trip;
        if value is null then raise exception 'Shared read failed'; end if;
        begin perform public.save_travel_trip(c.household,c.trip,2,value); raise exception 'Peer edit accepted'; exception when insufficient_privilege then null; end;
      end $$;
      rollback;`);
    console.log('Hosted Travel verification passed. Synthetic writes rolled back; no household records retained.');
  }
} catch (error) { printFatal(error); }
