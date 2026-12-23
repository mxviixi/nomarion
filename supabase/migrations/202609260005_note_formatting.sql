-- Additive formatting: plain text remains searchable; existing blocks and revisions are unchanged.
-- Inline data shares the text version, while checkbox completion keeps its independent version.
create or replace function public.validate_note_inline(p_inline jsonb, p_text text)
returns void language plpgsql immutable set search_path = '' as $$
declare r jsonb; combined text := ''; k text;
begin
  if p_inline is null or p_inline = 'null'::jsonb then return; end if;
  if jsonb_typeof(p_inline) <> 'array' or jsonb_array_length(p_inline) > 2000 then
    raise exception 'Invalid note formatting' using errcode = '22023';
  end if;
  for r in select value from jsonb_array_elements(p_inline) loop
    if jsonb_typeof(r) <> 'object' or jsonb_typeof(r->'text') is distinct from 'string' or length(r->>'text') = 0 then
      raise exception 'Invalid note formatting segment' using errcode = '22023';
    end if;
    for k in select jsonb_object_keys(r) loop
      if k not in ('text', 'bold', 'italic', 'highlight', 'href') then raise exception 'Unknown note formatting' using errcode = '22023'; end if;
      if k in ('bold', 'italic', 'highlight') and r->k <> 'true'::jsonb then raise exception 'Invalid note mark' using errcode = '22023'; end if;
    end loop;
    if r ? 'href' and (jsonb_typeof(r->'href') is distinct from 'string' or length(r->>'href') > 2048
      or (r->>'href') !~* '^https?://[a-z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]<>"''\\]*)?$') then
      raise exception 'Invalid note link' using errcode = '22023';
    end if;
    combined := combined || (r->>'text');
  end loop;
  if combined is distinct from p_text then raise exception 'Formatting must match note text' using errcode = '22023'; end if;
end $$;
revoke all on function public.validate_note_inline(jsonb, text) from public, anon, authenticated;

create or replace function public.mutate_household_note(p_id uuid, p_mutation_id uuid, p_operation text, p_expected bigint, p_target uuid, p_value jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  n public.household_notes;
  h uuid;
  b jsonb;
  idx integer;
  after_idx integer;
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
      or length(p_value->>'text') > 10000 or coalesce(p_value->>'kind', '') not in ('text', 'bullet', 'check', 'number', 'heading1', 'heading2') then
      raise exception 'Invalid note block' using errcode = '22023';
    end if;
    perform public.validate_note_inline(p_value->'inline', p_value->>'text');
    b := (b - 'inline') || jsonb_build_object('text', p_value->>'text', 'kind', p_value->>'kind', 'version', v + 1)
      || case when p_value ? 'inline' and p_value->'inline' <> 'null'::jsonb then jsonb_build_object('inline', p_value->'inline') else '{}'::jsonb end;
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
      or length(p_value->>'text') > 10000 or coalesce(p_value->>'kind', '') not in ('text', 'bullet', 'check', 'number', 'heading1', 'heading2') then
      raise exception 'Invalid new block' using errcode = '22023';
    end if;
    perform public.validate_note_inline(p_value->'inline', p_value->>'text');
    b := jsonb_build_object('id', p_target, 'text', p_value->>'text', 'kind', p_value->>'kind', 'checked', false, 'version', 1, 'check_version', 1)
      || case when p_value ? 'inline' and p_value->'inline' <> 'null'::jsonb then jsonb_build_object('inline', p_value->'inline') else '{}'::jsonb end;
    if p_value ? 'after' then
      if jsonb_typeof(p_value->'after') is distinct from 'string' then raise exception 'Invalid insertion point' using errcode = '22023'; end if;
      select (ordinality - 1)::integer into after_idx from jsonb_array_elements(n.blocks) with ordinality where value->>'id' = p_value->>'after';
      if after_idx is null then return jsonb_build_object('note', to_jsonb(n), 'conflict', true); end if;
      n.blocks := jsonb_insert(n.blocks, array[after_idx::text], b, true);
    else
      n.blocks := n.blocks || jsonb_build_array(b);
    end if;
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
