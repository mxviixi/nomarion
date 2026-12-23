-- Household-owned notes. All writes go through the validated, versioned RPCs.
create table public.household_notes (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null default '' check (length(title) <= 200),
  title_version bigint not null default 1,
  blocks jsonb not null default '[]',
  revision bigint not null default 1,
  pinned_at timestamptz,
  archived_at timestamptz,
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  content_updated_at timestamptz not null default now(),
  check (jsonb_typeof(blocks) = 'array' and jsonb_array_length(blocks) <= 300 and octet_length(blocks::text) <= 200000)
);
create index household_notes_list on public.household_notes(household_id, content_updated_at desc);
create table public.household_note_revisions (
  note_id uuid not null references public.household_notes(id) on delete cascade,
  revision bigint not null,
  actor_id uuid not null,
  mutation_id uuid not null,
  request jsonb not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  primary key(note_id, revision),
  unique(note_id, mutation_id)
);
alter table public.household_notes enable row level security;
alter table public.household_note_revisions enable row level security;
create policy "members read notes" on public.household_notes for select to authenticated
  using (public.is_household_member(household_id));
create policy "members read note history" on public.household_note_revisions for select to authenticated
  using (exists(select 1 from public.household_notes n where n.id = note_id and public.is_household_member(n.household_id)));
revoke all on public.household_notes, public.household_note_revisions from public, anon, authenticated;
grant select on public.household_notes, public.household_note_revisions to authenticated;

create function public.create_household_note(p_household_id uuid, p_id uuid, p_block_id uuid, p_text text)
returns public.household_notes language plpgsql security definer set search_path = '' as $$
declare n public.household_notes;
begin
  -- Match household administration lock order before taking the member lock.
  perform 1 from public.households where id = p_household_id for key share;
  perform 1 from public.household_members where household_id = p_household_id and user_id = auth.uid() for key share;
  if not found then raise exception 'Household membership required' using errcode = '42501'; end if;
  if p_id is null or p_block_id is null or p_text is null or length(btrim(p_text)) = 0 or length(p_text) > 10000 then
    raise exception 'Enter a note of at most 10000 characters' using errcode = '22023';
  end if;
  insert into public.household_notes(id, household_id, blocks, created_by, updated_by)
    values (p_id, p_household_id, jsonb_build_array(jsonb_build_object('id', p_block_id, 'kind', 'text', 'text', p_text, 'checked', false, 'version', 1, 'check_version', 1)), auth.uid(), auth.uid())
    on conflict(id) do nothing returning * into n;
  if n.id is null then
    select * into n from public.household_notes where id = p_id;
    if n.household_id is distinct from p_household_id or n.created_by is distinct from auth.uid() then
      raise exception 'Note unavailable' using errcode = '42501';
    end if;
    -- Idempotent create retries must match the original request, not later edits.
    if not exists(select 1 from public.household_note_revisions r where r.note_id = p_id and r.revision = 1
      and r.request = jsonb_build_object('text', p_text, 'block_id', p_block_id)) then
      raise exception 'Create request changed' using errcode = '22023';
    end if;
    return n;
  end if;
  insert into public.household_note_revisions(note_id, revision, actor_id, mutation_id, request, snapshot)
    values(n.id, n.revision, auth.uid(), p_id, jsonb_build_object('text', p_text, 'block_id', p_block_id), to_jsonb(n));
  return n;
end $$;
revoke all on function public.create_household_note(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.create_household_note(uuid, uuid, uuid, text) to authenticated;

create function public.mutate_household_note(p_id uuid, p_mutation_id uuid, p_operation text, p_expected bigint, p_target uuid, p_value jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  n public.household_notes;
  h uuid;
  b jsonb;
  idx integer;
  req jsonb := jsonb_build_object('operation', p_operation, 'expected', p_expected, 'target', p_target, 'value', p_value);
  prior public.household_note_revisions;
  old_snapshot jsonb;
  changed_content boolean := false;
  v bigint;
begin
  select household_id into h from public.household_notes where id = p_id;
  perform 1 from public.household_members where household_id = h and user_id = auth.uid() for key share;
  if not found then raise exception 'Note unavailable' using errcode = '42501'; end if;
  select * into n from public.household_notes where id = p_id for update;
  if n.id is null then raise exception 'Note unavailable' using errcode = '42501'; end if;
  if p_mutation_id is null or p_operation is null or p_expected is null or p_value is null then
    raise exception 'Invalid note operation' using errcode = '22023';
  end if;
  select * into prior from public.household_note_revisions where note_id = p_id and mutation_id = p_mutation_id;
  if found then
    if prior.actor_id <> auth.uid() or prior.request <> req then raise exception 'Mutation identity reused' using errcode = '22023'; end if;
    return jsonb_build_object('note', to_jsonb(n), 'conflict', false);
  end if;
  if n.archived_at is not null and p_operation <> 'archive' then
    return jsonb_build_object('note', to_jsonb(n), 'conflict', true);
  end if;
  if p_operation in ('edit', 'check', 'remove') then
    select value, (ordinality - 1)::integer into b, idx from jsonb_array_elements(n.blocks) with ordinality where value->>'id' = p_target::text;
    if b is null then return jsonb_build_object('note', to_jsonb(n), 'conflict', true); end if;
    v := (b->>case when p_operation = 'check' then 'check_version' else 'version' end)::bigint;
  elsif p_operation = 'title' then v := n.title_version;
  else v := n.revision;
  end if;
  -- Appends merge with other changes, but their stable IDs must be new.
  if p_operation <> 'add' and p_expected <> v then return jsonb_build_object('note', to_jsonb(n), 'conflict', true); end if;
  if p_operation = 'title' then
    if jsonb_typeof(p_value) <> 'string' or length(p_value #>> '{}') > 200 then raise exception 'Invalid title' using errcode = '22023'; end if;
    n.title := p_value #>> '{}'; n.title_version := n.title_version + 1; changed_content := true;
  elsif p_operation = 'edit' then
    if jsonb_typeof(p_value) <> 'object' or jsonb_typeof(p_value->'text') is distinct from 'string'
      or length(p_value->>'text') > 10000 or coalesce(p_value->>'kind', '') not in ('text', 'bullet', 'check') then
      raise exception 'Invalid note block' using errcode = '22023';
    end if;
    b := b || jsonb_build_object('text', p_value->>'text', 'kind', p_value->>'kind', 'version', v + 1);
    n.blocks := jsonb_set(n.blocks, array[idx::text], b); changed_content := true;
  elsif p_operation = 'check' then
    if b->>'kind' <> 'check' or jsonb_typeof(p_value) <> 'boolean' then raise exception 'Invalid checkbox' using errcode = '22023'; end if;
    b := b || jsonb_build_object('checked', p_value, 'check_version', v + 1);
    n.blocks := jsonb_set(n.blocks, array[idx::text], b);
  elsif p_operation = 'remove' then
    -- Deletion must also notice concurrent completion changes.
    if jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::bigint <> (b->>'check_version')::bigint then
      return jsonb_build_object('note', to_jsonb(n), 'conflict', true);
    end if;
    n.blocks := n.blocks - idx; changed_content := true;
  elsif p_operation = 'add' then
    if p_target is null or exists(select 1 from jsonb_array_elements(n.blocks) x where x->>'id' = p_target::text)
      or jsonb_typeof(p_value) <> 'object' or jsonb_typeof(p_value->'text') is distinct from 'string'
      or length(p_value->>'text') > 10000 or coalesce(p_value->>'kind', '') not in ('text', 'bullet', 'check') then
      raise exception 'Invalid new block' using errcode = '22023';
    end if;
    n.blocks := n.blocks || jsonb_build_array(jsonb_build_object('id', p_target, 'text', p_value->>'text', 'kind', p_value->>'kind', 'checked', false, 'version', 1, 'check_version', 1));
    changed_content := true;
  elsif p_operation = 'pin' then
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'Invalid pin' using errcode = '22023'; end if;
    n.pinned_at := case when p_value = 'true'::jsonb then coalesce(n.pinned_at, clock_timestamp()) else null end;
  elsif p_operation = 'archive' then
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'Invalid archive' using errcode = '22023'; end if;
    n.archived_at := case when p_value = 'true'::jsonb then now() else null end;
  elsif p_operation = 'restore' then
    if jsonb_typeof(p_value) <> 'number' then raise exception 'Invalid revision' using errcode = '22023'; end if;
    select snapshot into old_snapshot from public.household_note_revisions where note_id = p_id and revision = (p_value #>> '{}')::bigint;
    if old_snapshot is null then raise exception 'Revision unavailable' using errcode = '22023'; end if;
    n.title := old_snapshot->>'title'; n.title_version := n.title_version + 1;
    -- Never reuse historical block versions (prevents stale editors passing after restore).
    select coalesce(jsonb_agg(x || jsonb_build_object('version', n.revision + 1, 'check_version', n.revision + 1)), '[]'::jsonb)
      into n.blocks from jsonb_array_elements(old_snapshot->'blocks') x;
    changed_content := true;
  else raise exception 'Unknown note operation' using errcode = '22023';
  end if;
  n.revision := n.revision + 1; n.updated_at := now(); n.updated_by := auth.uid();
  if changed_content then n.content_updated_at := now(); end if;
  update public.household_notes set title = n.title, title_version = n.title_version, blocks = n.blocks,
    revision = n.revision, pinned_at = n.pinned_at, archived_at = n.archived_at,
    updated_at = n.updated_at, updated_by = n.updated_by, content_updated_at = n.content_updated_at where id = n.id;
  insert into public.household_note_revisions(note_id, revision, actor_id, mutation_id, request, snapshot)
    values(n.id, n.revision, auth.uid(), p_mutation_id, req, to_jsonb(n));
  return jsonb_build_object('note', to_jsonb(n), 'conflict', false);
end $$;
revoke all on function public.mutate_household_note(uuid, uuid, text, bigint, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.mutate_household_note(uuid, uuid, text, bigint, uuid, jsonb) to authenticated;

alter table public.household_notes add column search_text text generated always as
  (title || ' ' || jsonb_path_query_array(blocks, '$[*].text')::text) stored;
-- PGlite has no hosted publication. Hosted Supabase gets authorized change refreshes.
do $$ begin
  if exists(select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.household_notes;
  end if;
end $$;
