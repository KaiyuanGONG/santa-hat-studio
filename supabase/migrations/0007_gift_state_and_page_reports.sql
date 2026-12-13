-- Deploy before the new server. The 0006 create_gift arguments, replies and admission rules stay intact.
-- Its insert and the owner's status changes now maintain both derived fields before committing.
create function public.sync_page_gifts(pid uuid, incoming uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  selected jsonb;
  points integer;
begin
  -- Match the lock order of create_gift. Read fresh data only after any previous writer has committed.
  perform pg_advisory_xact_lock(hashtext('santa:gift:' || pid::text));
  select p.worn into selected from public.pages p where p.id = pid and p.deleted_at is null for update;
  if not found then return; end if;

  -- Mirrors RARITY_POINTS in src/shared/rarity.ts. Self and hidden gifts never count.
  select coalesce(sum(case h.rarity when 'N' then 1 when 'R' then 3 when 'SR' then 10
                                    when 'SSR' then 40 when 'UR' then 200 end), 0)
    into points
    from public.gifts g join public.hats h on h.id = g.hat_id
   where g.page_id = pid and g.status = 'visible' and not g.self;

  -- SQL NULL means the newest hats, [] an explicit choice to wear none.
  if selected is not null then
    if incoming is not null then
      selected := (selected - incoming::text) || jsonb_build_array(incoming);
    end if;
    select coalesce(jsonb_agg(kept.id order by kept.pos), '[]'::jsonb)
      into selected
      from (
        select w.id, w.pos
          from jsonb_array_elements_text(selected) with ordinality as w(id, pos)
          join public.gifts g on g.page_id = pid and g.id::text = w.id and g.status = 'visible'
         order by w.pos desc limit 3  -- MAX_WORN
      ) kept;
  end if;
  update public.pages set score = points, worn = selected
   where id = pid and deleted_at is null and (score <> points or worn is distinct from selected);
end;
$$;

create function public.gift_changed()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.sync_page_gifts(old.page_id, null);
  elsif tg_op = 'INSERT' and not new.self then
    perform public.sync_page_gifts(new.page_id, new.id);
  else
    perform public.sync_page_gifts(new.page_id, null);
  end if;
  return null;
end;
$$;

create trigger gifts_sync_page after insert or update of status or delete on public.gifts
for each row execute function public.gift_changed();

-- A pending gift may later fall back to tier N. Update all affected pages in a consistent order.
create index gifts_scored_hat_idx on public.gifts (hat_id, page_id) where status = 'visible' and not self;
create function public.gift_rarity_changed()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  pid uuid;
begin
  for pid in select g.page_id from public.gifts g
              where g.hat_id = new.id and g.status = 'visible' and not g.self order by g.page_id loop
    perform public.sync_page_gifts(pid, null);
  end loop;
  return null;
end;
$$;
create trigger hats_sync_score after update of rarity on public.hats
for each row when (old.rarity is distinct from new.rarity) execute function public.gift_rarity_changed();

-- Compare both the ordered choice and the set of visible gifts. A stale manual save cannot undo a new
-- arrival, put a hidden gift back, or overwrite another manual save. The default list stays SQL NULL.
create function public.set_page_worn(pid uuid, chosen jsonb, expected jsonb)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  selected jsonb;
  visible jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('santa:gift:' || pid::text));
  select p.worn into selected from public.pages p where p.id = pid and p.deleted_at is null for update;
  if not found then return false; end if;
  select coalesce(jsonb_agg(g.id), '[]'::jsonb) into visible
    from public.gifts g where g.page_id = pid and g.status = 'visible';
  if expected is not null and (
    (expected->'worn') is distinct from coalesce(selected, 'null'::jsonb)
    or ((expected->'visible') @> visible and (expected->'visible') <@ visible) is not true
  ) then return false; end if;
  if chosen is not null then
    if jsonb_typeof(chosen) <> 'array' then return false; end if;
    if jsonb_array_length(chosen) > 3 or not (chosen <@ visible)
       or (select count(distinct value) from jsonb_array_elements_text(chosen)) <> jsonb_array_length(chosen)
    then return false; end if;
  end if;
  update public.pages set worn = chosen where id = pid and deleted_at is null;
  return found;
end;
$$;

-- Separate moderation queue for a page's name/avatar. Store no text or raw IP. Repeats keep the first hash.
create table public.page_reports (
  page_id uuid not null references public.pages(id) on delete cascade,
  device_id text not null,
  ip_hash text,
  created_at timestamptz not null default now(),
  primary key (page_id, device_id)
);
alter table public.page_reports enable row level security;
revoke all on public.page_reports from public, anon, authenticated;
grant select, insert, delete on public.page_reports to service_role;

create function public.report_page(pid uuid, reporter text, network_hash text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform 1 from public.pages p where p.id = pid and p.deleted_at is null for update;
  if not found then return null; end if;
  insert into public.page_reports(page_id, device_id, ip_hash)
    values (pid, reporter, network_hash) on conflict (page_id, device_id) do nothing;
  return (select jsonb_build_object('devices', count(*), 'ips',
            count(distinct ip_hash) + case when count(*) > count(ip_hash) then 1 else 0 end)
          from public.page_reports where page_id = pid);
end;
$$;

create function public.clear_page_reports()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.page_reports where page_id = new.id;
  return null;
end;
$$;
create trigger deleted_pages_clear_reports after update of deleted_at on public.pages
for each row when (old.deleted_at is null and new.deleted_at is not null) execute function public.clear_page_reports();

revoke execute on function public.sync_page_gifts(uuid, uuid), public.set_page_worn(uuid, jsonb, jsonb),
  public.report_page(uuid, text, text), public.gift_changed(), public.gift_rarity_changed(), public.clear_page_reports()
  from public, anon, authenticated;
grant execute on function public.sync_page_gifts(uuid, uuid), public.set_page_worn(uuid, jsonb, jsonb),
  public.report_page(uuid, text, text), public.gift_changed(), public.gift_rarity_changed(), public.clear_page_reports()
  to service_role;
