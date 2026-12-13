-- Atomic guards. Every abuse guard (tries, page attempts, reports, gift attempts, AI generations and the daily
-- budget) counts events and then records one. As two separate calls, parallel requests all read the same count and
-- all pass. admit_event does both inside one transaction under one global advisory lock, so admissions run one at a
-- time (each takes a few milliseconds).
--
--   checks  jsonb array, in order: {name, kind, device_id?, ip_hash?, page_id?, since_ms, max}
--   budget  jsonb {since_ms, max_usd} or null
--   event   jsonb {kind, device_id?, ip_hash?, page_id?, cost_usd?}
--
-- Returns the name of the first check whose count is already >= max, or 'budget' when the window's summed cost plus
-- the event's cost would exceed max_usd; nothing is written then. Otherwise inserts the event and returns null.
create function public.admit_event(checks jsonb, budget jsonb, event jsonb)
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
    -- Only the given ids are filtered on, so each count is planned with its own index.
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
    select coalesce(sum(e.cost_usd), 0) into spent
      from public.events e
     where e.created_at >= now() - (budget->>'since_ms')::bigint * interval '1 millisecond';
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

-- The 100-gift page cap, checked and inserted under a per-page lock. max_visible null means no cap.
-- Returns the new row as json, or null when the page already holds max_visible visible gifts.
-- A second gift of the same hat to the same page still fails on unique (page_id, hat_id) with 23505.
create function public.create_gift(gift jsonb, max_visible integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  pid uuid := (gift->>'page_id')::uuid;
  made public.gifts;
begin
  perform pg_advisory_xact_lock(hashtext('santa:gift:' || pid::text));
  if max_visible is not null
     and (select count(*) from public.gifts g where g.page_id = pid and g.status = 'visible') >= max_visible then
    return null;
  end if;
  insert into public.gifts (page_id, hat_id, giver_name, message, device_id)
  values (pid, (gift->>'hat_id')::uuid, gift->>'giver_name', gift->>'message', gift->>'device_id')
  returning * into made;
  return to_jsonb(made);
end;
$$;

revoke execute on function public.create_gift(jsonb, integer) from public, anon, authenticated;
grant execute on function public.create_gift(jsonb, integer) to service_role;
