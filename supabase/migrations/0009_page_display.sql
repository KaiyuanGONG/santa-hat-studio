-- Apply before deploying the display endpoint. Existing pages stay on automatic selection.
-- SQL NULL = automatic, JSON {"main":null,...} = the owner chose to wear no hat.
alter table public.pages add column display jsonb;

create function public.set_page_display(pid uuid, chosen jsonb, expected jsonb)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  selected jsonb;
  featured jsonb := chosen->'featured';
  fit jsonb := chosen->'fit';
  field text;
  lo numeric;
  hi numeric;
begin
  -- Match the strict wire format in src/server/repo/display.ts. The whole value is public.
  if jsonb_typeof(chosen) is distinct from 'object' then return false; end if;
  if not (chosen ?& array['main','featured','fit'])
     or chosen - array['main','featured','fit','starter'] <> '{}'::jsonb
     or (chosen ? 'starter' and coalesce(chosen->>'starter', '') not in ('classic','cat','night','deer','melon'))
     or jsonb_typeof(chosen->'main') not in ('null', 'string')
     or jsonb_typeof(featured) <> 'array'
  then return false; end if;
  if jsonb_array_length(featured) > 4
     or (select count(distinct value) from jsonb_array_elements_text(featured)) <> jsonb_array_length(featured)
  then return false; end if;
  if fit <> 'null'::jsonb then
    if jsonb_typeof(fit) <> 'object' then return false; end if;
    if coalesce(fit->>'mode', '') not in ('photo','patch')
       or fit - array['mode','x','y','w','tilt','zoom','dx','dy'] <> '{}'::jsonb
    then return false; end if;
    for field, lo, hi in values
      ('x',0,1), ('y',0,1), ('w',0.15,1.55), ('tilt',-1.3,1.3),
      ('zoom',1,4), ('dx',-1.5,1.5), ('dy',-1.5,1.5)
    loop
      if jsonb_typeof(fit->field) is distinct from 'number' then return false; end if;
      if (fit->>field)::numeric not between lo and hi then return false; end if;
    end loop;
  end if;

  -- Same lock order as create_gift and sync_page_gifts. A new, unrelated gift does not
  -- invalidate the owner's selection, but an intervening edit or a hidden id does.
  perform pg_advisory_xact_lock(hashtext('santa:gift:' || pid::text));
  select p.display into selected from public.pages p where p.id = pid and p.deleted_at is null for update;
  if not found or selected is distinct from expected then return false; end if;
  if exists (
    select 1 from (
      select value as id from jsonb_array_elements_text(featured)
      union all select chosen->>'main' where chosen->>'main' is not null
    ) requested
    where not exists (
      select 1 from public.gifts g
       where g.page_id = pid and g.status = 'visible' and g.id::text = requested.id
    )
  ) then return false; end if;
  update public.pages set display = chosen where id = pid and deleted_at is null;
  return found;
end;
$$;

-- PostgreSQL runs this AFTER trigger after gifts_sync_page (0007) under the same lock.
-- Trim the stored choice on hide as well as delete so unhide cannot revive an old pin.
create function public.trim_page_display()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status = 'visible' then return null; end if;
  update public.pages p
     set display = case when p.display->>'main' = old.id::text then null
                        else jsonb_set(p.display, '{featured}', (p.display->'featured') - old.id::text) end
   where p.id = old.page_id and p.deleted_at is null
     and (p.display->>'main' = old.id::text or (p.display->'featured') ? old.id::text);
  return null;
end;
$$;
create trigger gifts_trim_display after update of status or delete on public.gifts
for each row execute function public.trim_page_display();

-- Also clear data when an older server soft-deletes the page.
create function public.erase_page_display()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.display := null;
  return new;
end;
$$;
create trigger pages_erase_display before update of deleted_at on public.pages
for each row when (new.deleted_at is not null) execute function public.erase_page_display();

revoke execute on function public.set_page_display(uuid,jsonb,jsonb), public.trim_page_display(),
  public.erase_page_display() from public, anon, authenticated;
grant execute on function public.set_page_display(uuid,jsonb,jsonb), public.trim_page_display(),
  public.erase_page_display() to service_role;
