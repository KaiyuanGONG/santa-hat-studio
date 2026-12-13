-- Reports remember the reporter's IP hash: a gift is auto-hidden only when reports come from at least two
-- devices AND two networks (a cookie is free to mint; an IP is not). Rows from before this migration keep
-- a null IP and count as one network.
alter table public.reports add column ip_hash text;

-- Indexes for the hot-path event queries:
--   tries per device per page (any age)         kind, device_id, page_id
--   per-IP caps inside a time window             kind, ip_hash, created_at
--   the daily spend (sum_event_cost, all kinds)  created_at
create index events_kind_device_page_idx on public.events (kind, device_id, page_id);
create index events_kind_ip_created_idx on public.events (kind, ip_hash, created_at);
create index events_created_idx on public.events (created_at);
