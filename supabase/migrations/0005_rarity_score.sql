-- Rarity tiers on hats, a "self" gift the owner starts with, a page score and a percentile.

alter table public.hats add column rarity text not null default 'N'
  check (rarity in ('N', 'R', 'SR', 'SSR', 'UR'));
alter table public.gifts add column self boolean not null default false;
alter table public.pages add column score integer not null default 0, add column ref text;

create index pages_score_idx on public.pages (score) where deleted_at is null and score > 0;

-- Share of scored pages that score strictly below s (0..1); null when no page has a score yet.
create function public.page_percentile(s integer)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select (count(*) filter (where score < s))::numeric / nullif(count(*), 0)
    from public.pages
   where deleted_at is null and score > 0;
$$;

revoke execute on function public.page_percentile(integer) from public, anon, authenticated;
grant execute on function public.page_percentile(integer) to service_role;

-- The budget sum only reads rows that carry a cost.
create index events_cost_created_idx on public.events (created_at) where cost_usd <> 0;

create or replace function public.sum_event_cost(since timestamptz)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(cost_usd), 0) from public.events where created_at >= since and cost_usd <> 0;
$$;

revoke execute on function public.sum_event_cost(timestamptz) from public, anon, authenticated;
grant execute on function public.sum_event_cost(timestamptz) to service_role;

-- As 0004, but the budget sum skips zero-cost rows and malformed input fails closed.
create or replace function public.admit_event(checks jsonb, budget jsonb, event jsonb)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c jsonb;
  q text;
  n bigint;
  spent numeric;
  cost numeric := coalesce((event->>'cost_usd')::numeric, 0);
begin
  perform pg_advisory_xact_lock(hashtext('santa:admit'));

  for c in select value from jsonb_array_elements(coalesce(checks, '[]'::jsonb)) loop
    if c->>'kind' is null or c->>'since_ms' is null or c->>'max' is null then
      raise exception 'admit_event: a check needs kind, since_ms and max';
    end if;
    q := 'select count(*) from public.events where kind = $1 and created_at >= now() - $2 * interval ''1 millisecond''';
    if c->>'device_id' is not null then q := q || ' and device_id = $3'; end if;
    if c->>'ip_hash' is not null then q := q || ' and ip_hash = $4'; end if;
    if c->>'page_id' is not null then q := q || ' and page_id = $5'; end if;
    execute q into n using c->>'kind', (c->>'since_ms')::bigint, c->>'device_id', c->>'ip_hash', c->>'page_id';
    if n >= (c->>'max')::bigint then
      return c->>'name';
    end if;
  end loop;

  if budget is not null and jsonb_typeof(budget) = 'object' then
    if budget->>'since_ms' is null or budget->>'max_usd' is null then
      raise exception 'admit_event: the budget needs since_ms and max_usd';
    end if;
    select coalesce(sum(e.cost_usd), 0) into spent
      from public.events e
     where e.created_at >= now() - (budget->>'since_ms')::bigint * interval '1 millisecond'
       and e.cost_usd <> 0;
    if spent + cost > (budget->>'max_usd')::numeric then
      return 'budget';
    end if;
  end if;

  insert into public.events (kind, device_id, ip_hash, page_id, cost_usd)
  values (event->>'kind', event->>'device_id', event->>'ip_hash', event->>'page_id', cost);
  return null;
end;
$$;

revoke execute on function public.admit_event(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.admit_event(jsonb, jsonb, jsonb) to service_role;

-- As 0004, but a self gift is stored as such and does not count toward the cap, and with gift.once a device that
-- already has a visible friend gift on the page is refused (nothing inserted; that gift comes back).
create or replace function public.create_gift(gift jsonb, max_visible integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  pid uuid := (gift->>'page_id')::uuid;
  made public.gifts;
  prior public.gifts;
begin
  perform pg_advisory_xact_lock(hashtext('santa:gift:' || pid::text));
  -- One gift per device per page (`once`; the operator sends false): checked under the same lock as the insert.
  if coalesce((gift->>'once')::boolean, false) then
    select * into prior from public.gifts g
     where g.page_id = pid and g.device_id = gift->>'device_id' and g.status = 'visible' and not g.self
     order by g.created_at desc, g.id desc limit 1;
    if found then
      return jsonb_build_object('refused', 'already_gave', 'gift', to_jsonb(prior));
    end if;
  end if;
  if max_visible is not null
     and (select count(*) from public.gifts g where g.page_id = pid and g.status = 'visible' and not g.self) >= max_visible then
    return null;
  end if;
  insert into public.gifts (page_id, hat_id, giver_name, message, device_id, self)
  values (pid, (gift->>'hat_id')::uuid, gift->>'giver_name', gift->>'message', gift->>'device_id',
          coalesce((gift->>'self')::boolean, false))
  returning * into made;
  return to_jsonb(made);
end;
$$;

revoke execute on function public.create_gift(jsonb, integer) from public, anon, authenticated;
grant execute on function public.create_gift(jsonb, integer) to service_role;
