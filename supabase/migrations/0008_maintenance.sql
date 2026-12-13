-- No cron job, historical mutation or deletion at install time. Only the operator's maintenance
-- command calls these functions. Never mutate storage.objects directly or touch shared h/ images.
create index jobs_unfinished_idx on public.jobs (hat_id, updated_at) where status in ('queued', 'running');
create index hats_pending_idx on public.hats (created_at) where status = 'pending';

-- Exact counts plus a bounded, oldest-first sample for each class. One hour of grace protects
-- uploads still being attached to a page. An avatar must have no live reference anywhere.
create function public.maintenance_candidates()
returns table(kind text, target text, total bigint, age_seconds bigint)
language sql stable security invoker set search_path = ''
as $$
  with eligible(kind, target, age_at) as (
    select 'job', j.id::text, j.updated_at from public.jobs j
     where j.status in ('queued','running') and j.updated_at < now() - interval '5 minutes'
    union all
    select 'hat', h.id::text, h.created_at from public.hats h
     where h.status = 'pending' and h.created_at < now() - interval '5 minutes'
       and not exists (select from public.jobs j where j.hat_id = h.id
                         and j.status in ('queued','running') and j.updated_at >= now() - interval '5 minutes')
    union all
    select 'gift', g.id::text, p.deleted_at from public.gifts g join public.pages p on p.id = g.page_id
     where p.deleted_at < now() - interval '5 minutes'
    union all
    select 'avatar', o.name, greatest(o.created_at, o.updated_at) from storage.objects o
     where o.bucket_id = 'santa' and o.name ~ '^a/[0-9a-f]{64}[.]webp$'
       and greatest(o.created_at, o.updated_at) < now() - interval '1 hour'
       and not exists (select from public.pages p where p.avatar_key = o.name and p.deleted_at is null)
    union all
    select 'tmp', o.name, greatest(o.created_at, o.updated_at) from storage.objects o
     where o.bucket_id = 'santa' and o.name ~ '^tmp/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]png$'
       and greatest(o.created_at, o.updated_at) < now() - interval '1 hour'
       and not exists (select from public.jobs j where j.status in ('queued','running')
                         and j.updated_at >= now() - interval '5 minutes' and o.name = 'tmp/' || j.hat_id || '.png')
  ), ranked as (
    select e.kind, e.target, e.age_at, count(*) over (partition by e.kind) as total,
           row_number() over (partition by e.kind order by e.age_at, e.target) as position
      from eligible e
  )
  select r.kind, r.target, r.total, floor(extract(epoch from now() - r.age_at))::bigint
    from ranked r where r.position <= 25 order by r.kind, r.position;
$$;

-- Recheck age, liveness and state in the write itself. An interrupted or repeated batch can be
-- retried without demoting completed images, touching live gifts or crediting ambiguous spend.
create function public.maintenance_repair(hat_ids uuid[], job_ids uuid[], gift_ids uuid[])
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  n_hats integer;
  n_jobs integer;
  n_gifts integer;
begin
  if greatest(cardinality(hat_ids), cardinality(job_ids), cardinality(gift_ids)) > 25 then
    raise exception 'maintenance batch too large';
  end if;

  update public.hats h set status = 'failed', rarity = 'N'
   where h.id = any(hat_ids) and h.status = 'pending' and h.created_at < now() - interval '5 minutes'
     and not exists (select from public.jobs j where j.hat_id = h.id
                       and j.status in ('queued','running') and j.updated_at >= now() - interval '5 minutes');
  get diagnostics n_hats = row_count;

  -- Leave a job whose hat is still pending for a later batch.
  update public.jobs j
     set status = case when h.status = 'ready' and h.kind = 'ai' then 'done' else 'failed' end,
         error = case when h.status = 'ready' and h.kind = 'ai' then null else 'stale' end,
         updated_at = now()
    from public.hats h
   where j.id = any(job_ids) and j.hat_id = h.id and h.status <> 'pending'
     and j.status in ('queued','running') and j.updated_at < now() - interval '5 minutes';
  get diagnostics n_jobs = row_count;

  delete from public.gifts g using public.pages p
   where g.id = any(gift_ids) and p.id = g.page_id and p.deleted_at < now() - interval '5 minutes';
  get diagnostics n_gifts = row_count;
  return jsonb_build_object('hat', n_hats, 'job', n_jobs, 'gift', n_gifts);
end;
$$;

revoke execute on function public.maintenance_candidates(), public.maintenance_repair(uuid[], uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.maintenance_candidates(), public.maintenance_repair(uuid[], uuid[], uuid[]) to service_role;
