-- Read-only. Use an authorized private session. No names, words, slugs, device IDs or pictures are returned.
-- A full-day observation window for each page, avoiding right-censoring on the newest pages.
with cohort as (
  select p.id, p.ref, p.created_at,
         exists (
           select from public.gifts g
            where g.page_id = p.id and not g.self and g.status = 'visible'
              and g.created_at >= p.created_at and g.created_at < p.created_at + interval '24 hours'
         ) as received
  from public.pages p
  where p.created_at >= now() - interval '8 days' and p.created_at < now() - interval '24 hours'
    and p.deleted_at is null
)
select count(*) as observed_pages,
       count(*) filter (where received) as first_gift_in_24h,
       round(100.0 * count(*) filter (where received) / nullif(count(*), 0), 1) as first_gift_pct,
       count(*) filter (where ref is not null) as created_from_another_page
from cohort;

-- Event counts are approximate. Retries and partial event writes can move the ratio in either direction.
with counts as (
  select count(*) filter (where kind = 'page_try') as page_attempts,
         count(*) filter (where kind = 'page') as pages_created,
         count(*) filter (where kind = 'gift_try') as gift_attempts,
         count(*) filter (where kind = 'gift') as gifts_sent,
         count(*) filter (where kind = 'track:share') as share_actions,
         count(*) filter (where kind = 'track:want') as make_my_own_taps,
         count(*) filter (where kind = 'track:save') as avatar_previews,
         count(*) filter (where kind = 'track:card') as card_previews
  from public.events where created_at >= now() - interval '24 hours'
)
select counts.*,
       round(100.0 * pages_created / nullif(page_attempts, 0), 1) as creation_pct,
       round(100.0 * gifts_sent / nullif(gift_attempts, 0), 1) as delivery_pct
from counts;

-- A timeout is a subset of fallback conditions. Some interrupted attempts may never create a job.
select count(*) as jobs,
       count(*) filter (where status = 'failed') as failures,
       count(*) filter (where error in ('stale', 'TimeoutError', 'AbortError')) as timeout_or_interruption,
       count(*) filter (where status in ('queued','running') and updated_at < now() - interval '5 minutes') as overdue
from public.jobs where created_at >= now() - interval '24 hours';
