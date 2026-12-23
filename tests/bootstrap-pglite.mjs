export async function bootstrapPglite(db, migrations) {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role supabase_auth_admin nologin;
    create role service_role nologin bypassrls;

    create schema auth;
    create schema extensions;
    -- PGlite has no background worker. Record the schedule and exercise the
    -- exact registered command against the isolated database.
    create schema cron;
    create table cron.job(jobid bigserial primary key, jobname text unique, schedule text, command text);
    create function cron.schedule(text,text,text) returns bigint language sql as $$
      insert into cron.job(jobname,schedule,command) values ($1,$2,$3) returning jobid
    $$;
    create table auth.users (
      id uuid primary key,
      email text not null unique,
      created_at timestamptz default now(),
      updated_at timestamptz default now(),
      last_sign_in_at timestamptz,
      raw_app_meta_data jsonb not null default '{}'::jsonb,
      raw_user_meta_data jsonb not null default '{}'::jsonb
    );
    create table auth.sessions (
      user_id uuid references auth.users(id) on delete cascade,
      created_at timestamptz default now(),
      updated_at timestamptz default now()
    );
    create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb
      language sql stable
      as $$ select jsonb_build_object(
        'sub', nullif(current_setting('request.jwt.claim.sub', true), ''),
        'iat', coalesce(nullif(current_setting('request.jwt.claim.iat', true), '')::bigint, extract(epoch from now())::bigint)
      ) $$;

    grant usage on schema public, auth to anon, authenticated, service_role, supabase_auth_admin;
    grant execute on function auth.uid(), auth.jwt() to anon, authenticated, service_role, supabase_auth_admin;
    grant all on all tables in schema public to anon, authenticated, service_role;
    grant all on all sequences in schema public to anon, authenticated, service_role;
    grant all on all functions in schema public to anon, authenticated, service_role;
    alter default privileges for role postgres in schema public
      grant all on tables to anon, authenticated, service_role;
    alter default privileges for role postgres in schema public
      grant all on sequences to anon, authenticated, service_role;
    alter default privileges for role postgres in schema public
      grant all on functions to anon, authenticated, service_role;
  `);

  // The product migration is executed byte-for-byte after Supabase-like roles,
  // schemas, and permissive default privileges exist.
  for (const migration of migrations) await db.exec(migration);
}
