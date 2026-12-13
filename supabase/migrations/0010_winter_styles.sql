-- Only the starter allowlist changes from 0009. Keep the existing function grants and all saved displays.
create or replace function public.set_page_display(pid uuid, chosen jsonb, expected jsonb)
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
     or (chosen ? 'starter' and coalesce(chosen->>'starter', '') not in ('classic','cat','night','deer','melon','oat','berry','flap','pine'))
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
