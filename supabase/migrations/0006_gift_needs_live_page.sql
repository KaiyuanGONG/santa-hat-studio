-- A gift cannot land on a page that is being or has been deleted. As 0005's create_gift, plus one step right after
-- the advisory lock: the page row is read FOR SHARE and must still be live. FOR SHARE makes the owner's delete (which
-- first marks the page row deleted) wait for a gift insert in flight, and a gift insert wait for a delete in flight;
-- after the wait the row is checked again, so a gift for a page that was just deleted finds nothing. The deletion then
-- deletes the page's gifts, so no gift outlives its page. The caller treats null as a full page (no gift is made).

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
  -- The page must be live (unknown or deleted: nothing is inserted).
  perform 1 from public.pages p where p.id = pid and p.deleted_at is null for share;
  if not found then
    return null;
  end if;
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

-- The image route serves an avatar only while a live page has it: look that page up by its avatar key.
create index pages_avatar_key_live_idx on public.pages (avatar_key) where deleted_at is null;
