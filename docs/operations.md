# Running Santa Hat 1.3.0

What the operator (站长) needs once the site is live: the operator key, the limits that guard against abuse and cost,
what to do about a reported hat, and the SQL for the numbers. Setting the site up is in
[deploy-notes.md](deploy-notes.md); see [Studio](studio.md#english) for 1.3 and [the 1.2 specification](spec.md) for the original gift rules.

Use an authorized database session in the intended project. Queries in the read-only sections only inspect data.
Obtain approval for the specific target and scope before modifying or deleting data, publishing changes or
incurring charges. Keep keys, private manage URLs, report identifiers and user content out of tickets and chat.
Daily analytics use `Asia/Shanghai`. The guards use rolling time windows.

## The operator key and `#admin`

1. Set the optional `ADMIN_KEY` in Vercel **Production** and deploy the change. Use a random password with
   at least 16 characters after trimming leading and trailing whitespace. Preview ignores this setting.
2. Open `https://<your domain>/#admin` or append `#admin` to a public page, including a friend's
   `https://<your domain>/p/<slug>#admin`. Start from the plain URL. Never combine it with `#k=` or put
   the password in a URL.
3. Enter the key in 「站长入口」 and tap 「打开站长模式」. Success or closing the sheet removes `#admin`.
   The browser receives a 30-day HttpOnly `adm` cookie containing an HMAC. Sign in separately in another
   browser or on another domain.

A short entry is rejected on the device. 「暂时连接不上」 indicates a connection problem. For 「登录未通过」,
check the production deployment, the configured key and the network's attempt count. An unset or short
server key, a wrong password and an exhausted allowance all return 404 from `POST /api/admin`.
When enabled, the server allows ten attempts per network per hour, including successful ones.

In operator mode the page shows a small 「站长模式」 chip, and:

- there is no limit of three AI tries per page and no limit of one gift per page;
- 「指定稀有度」 offers the usual device-based draw or N / R / SR / SSR / UR for the next AI hat (word or picture);
- on a page this browser owns, 「站长试送」 opens the normal gift flow (a personal knit is separate from sending a scored gift).

Operator mode grants no ownership of other pages. Network limits, daily generation limits, the shared spend
budget and the 100-gift page cap still apply. Operator gifts count in the score and statistics. A forced
tier is stored as a copy even if it matches the operator's natural roll. Deploying a changed `ADMIN_KEY` or
`DEVICE_SECRET` logs every operator browser out.

The [tier odds](spec.md#6-rarity-and-score) are unchanged since 1.1. The model artwork can be shared across devices.
The tier is stable for the same signed browser device, source type and normalised content, across pages.
Different devices draw independently, so matching tiers are possible. Changing `DEVICE_SECRET` invalidates
device cookies and affects future rolls. Existing hats keep their stored tiers.

## Abuse guards

Every limit is checked and recorded in one atomic database call (`admit_event` in
`supabase/migrations/0004_admit.sql`, replaced in `0005_rarity_score.sql`, under one advisory lock), so a burst of
parallel requests cannot pass a cap. The 100-gift page cap and the one-gift-per-device rule are checked in the same step
as the insert (`create_gift`). Caps count attempts, written before the expensive work. A device is a signed cookie,
which is free to make, so every cap that guards money or abuse also keys on the network (a hash of the IP address).

The numbers live in `src/shared/limits.ts`:

| What | Limit | Key |
| --- | --- | --- |
| AI hats (a word or a picture) a friend may make on one page | 3 (`TRIES_PER_PAGE`) | device and page, 400-day lookback |
| Personal AI knitting | 3 per rolling 24 hours | device across all pages |
| Blend credits | optional, one base and one first-gift bonus on the hosted site | original browser, 400-day lookback |
| Blend attempts before editing | 100 per hour | network |
| Attach personal hats | 30 per page per day | network and page |
| Visible friend gifts a device may give to one page | 1 | device and page |
| Friend gifts a page can hold | 100 (`PAGE_MAX_GIFTS`), excludes the owner's own hats | page |
| Hat requests (ready-made ones included) | 300 per hour (`IP_TRIES_PER_HOUR`) | network |
| Image-model generations | 20 per day per device (`DEVICE_HATS_PER_DAY`); 60 per hour and 200 per day per network (`IP_GENERATIONS_PER_HOUR`, `IP_GENERATIONS_PER_DAY`) | device, network |
| Page creations | 120 per hour (`IP_PAGES_PER_HOUR`) | network |
| Gift attempts on one page | 30 per day (`IP_GIFTS_PER_PAGE_PER_DAY`) | network and page |
| Page and gift reports combined | 10 per hour (`IP_REPORTS_PER_HOUR`) | network |
| Counting events (share, save, card, want) | 150 per kind per hour (`IP_TRACK_PER_HOUR`), so at most 600 an hour | network |
| Operator-key logins | 10 per hour (`IP_ADMIN_TRIES_PER_HOUR`) | network |
| Owner-token checks (manage link or enabled expansion request) | 30 per hour (`IP_OWNER_TRIES_PER_HOUR`) | network |

The per-network limits are loose on purpose: many people in China share one carrier address. A ready-made hat never
uses one of the three AI tries. When a generation is refused (a cap or the budget), the friend still gets a hat knitted
on the spot (tier N) and no error. "One gift each" is per browser: clearing cookies or switching browsers gives another
go; the per-network caps bound it, and the product does not claim more than that.

Other guards:

- Every `POST` and `DELETE` refuses a cross-site request (403): a browser's `Sec-Fetch-Site` must be `same-origin` or
  `none`, and an `Origin` header must match the request's host (`x-forwarded-host`, else `host`). JSON routes accept
  only `application/json`, upload routes only `multipart/form-data`. Clients that send neither header (curl, scripts)
  pass; they are limited by the per-network caps like anyone else.
- Per-network limits key on the first `x-forwarded-for` entry, hashed. That is only safe when the host overwrites the
  header with the real client address, which Vercel does. Behind another proxy or CDN (Cloudflare, nginx…), configure
  it to replace (not append to) `x-forwarded-for` with the client address, and to pass the public host in `host` or
  `x-forwarded-host`; otherwise every visitor behind one proxy shares one bucket, or a client can choose its own.
- New page links have 10 characters (`/p/<slug>`, 31-letter alphabet); pages made with 7 characters keep working.
  The owner cannot give a hat to their own page (only the operator can).
- New hat designs from words and pictures pass moderation before generation. Two moderation failures stop the request.
  A ready original for the same normalised word or re-encoded photo hash supplies the image and any saved
  card text without calling the models again. This still spends a try. An unapproved card draft falls back to
  [local bilingual text](#bilingual-hat-cards).
- `/api/health` answers `{ "ok": true }` and nothing else.
- A friend's image input (`tmp/<hatId>.png` in the private bucket) is removed on job completion when possible.
  Reading or giving a pending hat older than 65 seconds also attempts recovery. Use maintenance for unattended
  jobs, failed removals and orphaned uploads.

Useful log lines in Vercel (Logs, filter by text): `rate limited` (which rule, the first characters of the network
hash), `generation skipped` (`device_cap`, `ip_cap`, `ip_day_cap` or `budget`), `analysis skipped` (`budget`),
`hat job failed`, `hat job interrupted`, `hat copy skipped`, `gift reported`, `page reported`, `moderation unavailable`,
`tmp delete failed`, `avatar delete failed`, `orphan avatar cleanup deferred`, `gift delete failed`.

## Read-only checks

`GET /api/health` loads the app configuration. A 200 response does not test external dependencies. Check
database access, Storage metadata, job backlog and failure trends from a private operator session. These checks
never request an AI image. A successful catalog query still leaves object bytes and API permissions untested.

Check the migration history through [0010](../supabase/migrations/0010_winter_styles.sql) separately.
It replaces the body of `set_page_display` to accept `oat`, `berry`, `flap` and `pine`. The signature dates
back to 0009, so `display_ready` can be true even if the deployment cannot save those four styles.
The local try-on and PNG export need no database write. Test a new style on an authorized staging page
and reload it to verify persistence.

```sql
-- With 0001–0010 installed, expect bucket_public = false and all six readiness flags = true.
select b.public as bucket_public,
       to_regprocedure('public.sync_page_gifts(uuid,uuid)') is not null as score_ready,
       to_regprocedure('public.set_page_worn(uuid,jsonb,jsonb)') is not null as wear_ready,
       to_regprocedure('public.set_page_display(uuid,jsonb,jsonb)') is not null as display_ready,
       to_regprocedure('public.report_page(uuid,text,text)') is not null as report_ready,
       to_regprocedure('public.maintenance_candidates()') is not null as scan_ready,
       to_regprocedure('public.maintenance_repair(uuid[],uuid[],uuid[])') is not null as repair_ready
from storage.buckets b where b.id = 'santa';

-- Each returned row contains the total for its class. The result omits classes with zero candidates.
select kind, max(total) as backlog from public.maintenance_candidates() group by kind order by kind;

select status, count(*) as jobs, min(updated_at) as oldest_update
from public.jobs where status in ('queued','running') group by status;

-- Timing includes queueing and finalization. It is not raw provider latency.
select coalesce(provider, 'unassigned') as provider, count(*) as completed,
       count(*) filter (where status = 'failed') as failed,
       round(100.0 * count(*) filter (where status = 'failed') / nullif(count(*),0), 1) as failed_pct,
       percentile_cont(0.95) within group (order by extract(epoch from updated_at - created_at)) as p95_seconds
from public.jobs where updated_at >= now() - interval '24 hours' and status in ('done','failed')
group by 1;

-- Includes model failures and immediate kit fallbacks. Excludes preset choices, pending and blocked rows.
select source, count(*) as completed,
       round(100.0 * count(*) filter (where kind = 'kit' or status = 'failed') / nullif(count(*),0), 1)
         as fallback_pct
from public.hats where created_at >= now() - interval '24 hours'
  and source in ('word','avatar') and status in ('ready','failed') group by source;
```

Compare these results with the previous day and with time-filtered application logs. Look for bursts of
`moderation unavailable`, repeated cleanup failures or jobs still queued beyond five minutes. Separate
provider issues from `generation skipped`, which records an admission refusal. Investigate sustained errors
before opening more traffic. Keep only aggregate counts in incident summaries.

## Maintenance

The CLI uses `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the operator process environment. Inject them
through approved secret management. The CLI runs outside Next.js, ignores the Preview isolation in `loadEnv`
and has no automatic schedule. Check the target project independently.

1. With read access approved, run `npm run maintenance -- --dry-run`. Omitting the flag also selects dry-run.
   Review `totals` and the five classes. Each batch considers the oldest 25 candidates per class.
2. Jobs idle for over five minutes, pending hats older than five minutes without recent work and gifts remaining
   on pages deleted over five minutes ago are eligible. Repairs mark abandoned hats failed at N, settle jobs
   whose hats are no longer pending, and delete those orphaned gifts. Reports on those gifts cascade. Jobs
   waiting for another batch stay eligible. The command does not refund uncertain charges.
3. Only matching `tmp/<uuid>.png` and `a/<64 hex digits>.webp` objects older than one hour by both creation
   and update time are candidates. A recent unfinished job protects its input and any live page protects its avatar.
   Shared `h/` pictures are excluded. Object removal uses the Storage API after a second eligibility scan.
4. **Only after approval for this project and batch**, set `SANTA_MAINTENANCE_TARGET` to the URL host
   (including any non-default port, without scheme or path) in the protected session and run
   `npm run maintenance -- --apply`. The apply command scans again. Confirm the scope still covers current
   candidates, especially on a busy site. No command schedules later runs.
5. Inspect `changed` and `failed`, then repeat the dry-run. A failed stage can coexist with successful work in
   other stages. Resolve errors and review the remaining counts before any further approved batches. Never
   delete directly from `storage.objects`. For a single-page takedown, use the scoped procedure below.

See [任务与图片维护](maintenance.md) for the optional local `--watch` loop, alerts and exit codes.

## Spend ceiling

`SOFT_BUDGET_USD` defaults to 30 USD over a rolling 24-hour window. Each admission checks and reserves
its estimate atomically in `events`. Check provider billing and alerts separately. Actual charges can differ.

| Work | Estimated reservation | When refused |
| --- | ---: | --- |
| Photo or word hat image (`gen`) | $0.042 or $0.025 | Tier N kit hat |
| Avatar analysis (`analysis`) | $0.001 per call | Neutral analysis |
| Bilingual writing (`hat_copy`) | $0.005 for both languages | Local recipe and joke |
| Confirmed portrait blend (`gen`, `page_id` starts with `fusion:`) | $0.045 for two images, $0.040 for legacy single-image edits | Keep the local try-on and credit |
| Experimental portrait edit (`outpaint`) | $0.10 | Original photo remains available |

Only image generation can release its reservation, when no separate generation occurred or the provider
definitely refused the work. An image refund leaves any independent writing reservation in place.
Required moderation continues even when the budget is spent.

### Optional portrait blending

Set all three server variables for the target deployment. The hosted profile uses `SANTA_ENABLE_FUSION=1`,
`SANTA_FUSION_BASE=1` and `SANTA_FUSION_BONUS=1`. Both counts accept integers from 0 to 20.
Missing or invalid counts, two zeros, or an unset switch disable blending. Set the switch to 0 and redeploy
to pause new edits. Local exports and access to saved pictures remain available.

One signed browser has a single balance across all its pages. A genuine incoming gift unlocks the one-time bonus
for the page creator's device. The recipient event is best effort after delivery. A repeated delivery receipt can
repair a missed award. Do not remove historical credit or award events from the active lookback window.
On a fresh browser, `GET /api/fusion` shows the base allowance. It never submits an edit.
A restored management link grants page access but does not transfer credits between devices.

Only explicit confirmation sends a new edit to [`POST /api/fusion`](../src/app/api/fusion/route.ts).
The current client supplies a 1024 × 1024 avatar crop (`frame`), a separate 512 × 512 transparent hat PNG
(`hat`) and a numeric brim hint (`guide`, with position, width and rotation). The two PNGs share a
4,300,000-byte limit. The server requires `hat` and `guide` together. Older clients may send just a
composited `frame` with the same confirmation header. No uncropped source file, name or message is sent
to the image editor. Never log multipart bodies, image data or management tokens.

The [server](../src/server/fusion.ts) checks the files, strips metadata, reserves the applicable amount
against the shared budget and locks the current credit for up to 70 seconds. Both paths use **one** OpenAI image
edit with [default filtering](https://developers.openai.com/api/docs/guides/image-generation#content-moderation).
Private blends make no additional calls to the moderation endpoint. Page creation and gifts keep their own checks.
Only a valid PNG consumes a browser credit. That happens immediately before the HTTP response, so a connection drop can lose the result.
There is no server-side album or automatic paid retry. See [local recovery and consent](studio.md#english).

On failure, a zero-cost `fusion_release` event allows another confirmed edit without waiting for the lock to expire.
The attempt still counts toward rate limits. A definite input refusal releases the budget reservation. Timeouts
and blocks at the output or unknown stage can still incur charges, so their reservations stay in place.
`fusion blocked` records only the provider's stage (`input`, `output` or `unknown`) and known category labels.
An input block does not identify which reference triggered it. `fusion failed` records only an HTTP status or
a safe error class. If `fusion release failed` appears, the lock expires on its own.

One two-image test with `gpt-image-2.6-flare` at 1024 × 1024 and low quality used 2,048 image input tokens,
about 302 text input tokens and 824 image output tokens. The estimated edit cost was **$0.0426**.
A previous single-image test came to about $0.035. These are sample estimates, separate from the budget
reservations above. Check the [model rates](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare)
and your provider's actual bill when sizing a deployment.

```sql
-- Studio activity over 24 hours. Count only successful blend events as used credits.
select count(*) filter (where kind = 'try' and page_id = 'personal') as personal_attempts,
       count(*) filter (where kind = 'fusion_friend') as first_gifts_awarded,
       count(*) filter (where kind = 'fusion_try') as blend_attempts,
       count(*) filter (where kind = 'fusion_done') as used_credits,
       sum(cost_usd) filter (where page_id like 'fusion:%') as net_blend_reservation_usd
from public.events where created_at >= now() - interval '24 hours';
```

### Bilingual hat cards

A new OpenAI image render can start one optional `gpt-5.4-mini` writing request in parallel. It has at
most nine seconds within the route deadline, including its budget check and moderation. The writer receives
the approved word or just the hat's `pattern`, `topper`, `body` and `brim` fields. The photo, free-form visual
analysis, names and messages stay out of this request.

The server checks three distinct ingredients totalling 100%, a badge and a joke in each language.
Both versions pass formatting and wording checks, the local blocklist and moderation together before
the pair is saved in `hats.spec.card` with the ready image. Reusing the artwork also reuses the saved pair.
Changing the display language never requests a translation. Presets, mock mode, old hats without card text,
timeouts and rejected drafts use local bilingual text. Writing failure alone never retries the image or
changes its tier. A `hat_copy` event records a reservation, not proof that generated text was accepted.

### Experimental portrait expansion

**Keep this experiment off in production.** Leave `SANTA_ENABLE_OUTPAINT` unset. The owner control stays
hidden and `POST /api/pages/[slug]/expand` returns 503 before any model request or spend reservation.
Development with `AI_PROVIDER=mock` works offline without the flag. The mock simulates extra space with
blurred edges. A future release needs a decision on the number of attempts and approval for paid edits.

The test route requires an owner token and an empty body. It reads only the existing avatar and returns a
moderated, non-cacheable PNG for immediate use in the fitting room. It stores no expanded image. The
provisional test guards allow one successful result per page, at most two attempts in a rolling 24 hours,
and at least 75 seconds between starts. These are test settings, pending a product decision. The route
uses separate device and network counts with the same thresholds as hat generation and shares the daily
spend ceiling. Each admitted attempt reserves $0.10 as an estimate, including failed attempts. It never
automatically retries a paid edit. The visitor can still adjust and save the original for free.

### Checking reserved spend

```sql
-- spend reserved in the last 24 hours (what the soft budget compares against), by kind
select kind, count(*), round(sum(cost_usd), 3) as usd
from public.events
where created_at >= now() - interval '24 hours' and cost_usd <> 0
group by kind order by usd desc;
```

## Moderation and takedown

Visitors can report a gift from its card, or report a whole page for a name, avatar or impersonation concern.
`POST /api/report` accepts one target, either `{giftId}` or `{slug}`. Both return `{hidden:false}` on success
and share one hourly IP allowance. A report creates no public badge and triggers no automatic takedown.
The operator sees `gift reported` or `page reported` with internal IDs and counts. Each table remembers
one row per target and device, keeping the first network hash and timestamp. Many devices may share one network.

**Review responsibility.** Before public traffic, name a primary operator and backup. A suggested internal
target is first review within 24 hours, with urgent impersonation or unwanted personal imagery prioritized.
Confirm actual coverage before promising a deadline. The app collects no contact details or free-form reason,
so it cannot send a reply. Check both queues directly. Repeated reports from the same device do not update
the original timestamp. Record decisions separately with minimal identifying information.

Start with these read-only queues. Inspect the specific public page in a private operator session. Check what
is actually visible and whether the problem is the page itself, a gift or a repeated shared image. Confirm
the exact target and the required action before modifying anything.

```sql
-- Unremoved pages ordered by latest first-time reporter. No device IDs or raw content in the queue.
select p.id as page_id, p.slug, count(*) as devices, count(distinct r.ip_hash) as known_networks,
       max(r.created_at) as last_new_reporter
from public.page_reports r join public.pages p on p.id = r.page_id
where p.deleted_at is null
group by p.id, p.slug order by last_new_reporter desc;

select r.gift_id, count(*) as devices, count(distinct r.ip_hash) as known_networks,
       max(r.created_at) as last_new_reporter, p.slug, g.status
from public.reports r
join public.gifts g on g.id = r.gift_id
join public.pages p on p.id = g.page_id
where p.deleted_at is null
group by r.gift_id, p.slug, g.status
order by last_new_reporter desc;

-- find a page's gifts (self = the owner's own first hat)
select g.id, g.giver_name, g.message, g.status, g.self, h.rarity, h.source, g.created_at
from public.gifts g
join public.pages p on p.id = g.page_id
join public.hats h on h.id = g.hat_id
where p.slug = '<slug>' order by g.created_at;
```

For a confirmed gift issue the page owner can remove the gift from the gallery. The operator can hide that
one gift with approval. For a confirmed page issue follow [the deletion procedure](#what-deleting-a-page-does).

```sql
update public.gifts g set status = 'hidden' from public.pages p
where g.id = '<gift id>' and g.page_id = p.id and p.slug = '<slug>'
  and p.deleted_at is null and g.status = 'visible'
returning g.id, g.status;
```

0007 updates the score and worn list in the same transaction. 0009 removes hidden featured IDs and resets
the display to automatic if the main gift is hidden. Automatic display uses the last worn gift and features
other friend gifts by rarity, newest first within each tier. A manual restore needs a fresh review of the
cap and one-gift-per-device rule.

**Retiring bad shared artwork or card text.** A ready original can supply the image and saved bilingual
copy for future requests with the same normalised word or photo hash. Retiring it stops future reuse.
Existing gifts and their copies remain visible until hidden individually. The last query below lists them.
A later request can generate new artwork and will still use the requesting device's own tier for that source.

```sql
-- find it: a word hat's source_hash is 'word:<the word>'; a picture hat's is the picture's SHA-256 (see a gift's hat)
select id, source, source_hash, status, rarity, created_at from public.hats
where kind = 'ai' and status = 'ready' and source_hash = 'word:<the word>';

-- retire it (and any other ready original for the same source): the next request for it knits a new hat
update public.hats set status = 'failed' where kind = 'ai' and status = 'ready' and source_hash = '<source_hash>';

-- the copies already given, to hide them as well (then hide each gift with the SQL above)
select g.id as gift_id, p.slug from public.hats h
join public.gifts g on g.hat_id = h.id join public.pages p on p.id = g.page_id
where h.source_hash in ('<source_hash>', 'copy:<source_hash>');
```

### What deleting a page does

When the owner deletes their page (「删除这个页面」), the server, in this order:

1. marks the page deleted (`deleted_at`; the link answers 404) and blanks it: `name` empty, `analysis` neutral,
   `worn` null, `score` 0, `ref` null. In the same transaction 0007 clears page reports and 0009 clears `display`.
   From here no gift can land on it (`create_gift`, migration 0006, refuses a page
   that is not live, and a gift being inserted at that moment finishes first, so step 2 removes it) and `/img` no
   longer serves its avatar (an avatar is served only while a live page has it);
2. deletes every gift row of the page: the givers' names and messages, the owner's own first hat's gift, and the
   reports on them (they cascade);
3. checks for other live references to `pages.avatar_key` and removes the avatar from Storage only when none exist.

Step 1 must succeed (otherwise nothing else happens and the owner sees an error). Steps 2 and 3 are logged and skipped
on failure (`gift delete failed`, `avatar delete failed`). Inspect the [maintenance scan](#maintenance) and
use a scoped retry for any remaining gifts or objects.

What stays: the page row's slug, owner-token hash, creator device id, avatar key (the file is gone), colours,
hat anchor, locale and dates; the **hat rows**, saved card text and pictures (a knitted hat belongs to its giver,
and an AI hat may be the original that copies on other pages point to), each with its `source_hash`: for a word hat
the word itself in clear text (`word:<word>`, the same word its card shows), for a picture hat the SHA-256 of the
re-encoded picture (the picture cannot be recovered from it); the `events` rows, which carry the page id but no names
or text.

Avatars are served with short cache times (`Cache-Control: public, max-age=86400`, `CDN-Cache-Control: public,
max-age=3600`), so a deleted picture leaves the CDN within the hour (a browser that already showed it may keep it for a
day). Hat images (`h/…`) are content-hashed and cached for a year.

### Scoped operator takedown

Look up one approved page first. Confirm the ID, slug and affected gift count in private. The first query also
works for a retry on a page already marked deleted.

```sql
select p.id, p.slug, p.deleted_at, p.avatar_key,
       (select count(*) from public.gifts g where g.page_id = p.id) as gifts
from public.pages p where p.slug = '<slug>';
```

For an authorized permanent removal, substitute **both** values from the same lookup. Acquire the page's gift
lock first, mark and blank the page, then remove its gifts. Reversing the order could let a new gift survive
the removal. The page report trigger and gift report foreign key handle their respective queues.

```sql
begin;
create temporary table removal_target on commit drop as
  select id from public.pages where id = '<page id>'::uuid and slug = '<slug>';
select pg_advisory_xact_lock(hashtext('santa:gift:' || id::text)) from removal_target;

update public.pages
   set deleted_at = coalesce(deleted_at, now()), name = '', worn = null, score = 0, ref = null,
       analysis = '{"v":1,"subject":"other","hasHead":false,"eyeLineY":0,"headLeftX":0,"headRightX":0,"tiltDeg":0,"traits":"","hatIdea":"","flagged":false,"flagReason":""}'
 where id in (select id from removal_target)
 returning id, deleted_at;

delete from public.gifts g using public.pages p, removal_target t
 where g.page_id = p.id and p.id = t.id and p.deleted_at is not null;
commit;
```

Next verify the page URL and inspect any remaining avatar. Use the Storage API or dashboard only after the
query returns the expected key, zero gifts and zero page reports, and confirms no live reference. The CLI
can also handle old orphaned avatars in an authorized batch after its grace period.

```sql
select p.avatar_key, (select count(*) from public.gifts g where g.page_id = p.id) as gifts,
       (select count(*) from public.page_reports r where r.page_id = p.id) as reports,
       not exists (select from public.pages live
                    where live.deleted_at is null and live.avatar_key = p.avatar_key) as unreferenced
from public.pages p
where p.id = '<page id>'::uuid and p.slug = '<slug>' and p.deleted_at is not null;
```

**Full purge requests require separate review.** A soft deletion intentionally retains the fields listed above.
Do not infer ownership of shared hat pictures from a single page. Before any separately approved purge, inventory
the affected gift, hat and job IDs while the relationships are still present. Check all cross-page references and
copies by image key, account for in-flight work and distinguish stored rows from CDN, backup and browser copies.
The maintenance command never purges shared hat images, historical events or owner identifiers.

Anyone with the private manage link can operate the page. A leaked link currently has no self-service revocation
other than deleting the page.

## Counting

[Aggregate release metrics](metrics.sql) is a read-only query set for a private session. The first-gift cohort
uses live pages with at least 24 hours of observation, counting currently visible friend gifts only. Removed
gifts and deleted pages do not appear in that cohort. Event ratios are approximate, not unique user counts.
A referral parameter cannot prove an external share. A generated card or avatar does not prove a download,
and a resolved system share action cannot establish that the intended person received the message.

What is recorded, all in `public.events` (an append-only log keyed by page id, device id and network hash; no names,
no text):

| `kind` | When |
| --- | --- |
| `page_try`, `page` | a page-creation attempt; a page made |
| `try` | a hat request (with a device id only for an AI hat) |
| `fusion_try`, `fusion_friend`, `fusion_done` | blend request, one bonus for an incoming gift, or successfully processed blend |
| `personal_attach` | attempt to display an existing personal hat on its owner's page |
| `gen`, `gen_refund`, `analysis` | an image-model generation admitted (with its cost); a refund; an avatar analysis |
| `hat_copy` | reservation for one bilingual writing attempt, keyed by device |
| `outpaint`, `outpaint_done` | experimental portrait edit reservation and successful completion, respectively |
| `gift_try`, `gift` | a gift attempt; a gift made |
| `report`, `admin_try`, `owner_try` | a report, an operator login, or an owner-token check |
| `track:share` | a link was copied, a system share action resolved for a link or image, or a friend copied 「告诉{name}」 |
| `track:save` | a saved-avatar picture was made (「保存头像」, once per opening of the sheet) |
| `track:card` | a share card was made (once per opening of the share sheet) |
| `track:want` | 「我也做头像」 was tapped (on the page or on the done sheet) |

A page made from another page's 「我也做头像」 stores that page's slug in `pages.ref` (the link carries `?from=<slug>`).

```sql
-- pages made per day, and how many came from another page
select date_trunc('day', created_at at time zone 'Asia/Shanghai')::date as day,
       count(*) as pages, count(*) filter (where ref is not null) as from_a_page
from public.pages
group by 1 order by 1;

-- the share of pages made from another page (the loop: friends who made their own)
select count(*) filter (where ref is not null) as from_a_page, count(*) as pages,
       round(100.0 * count(*) filter (where ref is not null) / nullif(count(*), 0), 1) as percent
from public.pages;

-- friend gifts per page: how many pages got 0, 1, 2… hats (live pages, visible gifts, the owner's own hat not counted)
select gifts, count(*) as pages
from (
  select p.id, count(g.id) filter (where not g.self and g.status = 'visible') as gifts
  from public.pages p left join public.gifts g on g.page_id = p.id
  where p.deleted_at is null
  group by p.id
) t
group by gifts order by gifts;

-- the same as one line: average and median friend gifts per page
select round(avg(gifts), 2) as average, percentile_cont(0.5) within group (order by gifts) as median
from (
  select count(g.id) filter (where not g.self and g.status = 'visible') as gifts
  from public.pages p left join public.gifts g on g.page_id = p.id
  where p.deleted_at is null
  group by p.id
) t;

-- tier distribution of the hats friends gave, by source (preset, word, avatar)
select h.source, h.rarity, count(*) as gifts,
       round(100.0 * count(*) / sum(count(*)) over (partition by h.source), 1) as percent_of_source
from public.gifts g join public.hats h on h.id = g.hat_id
where not g.self and g.status = 'visible'
group by h.source, h.rarity
order by h.source, array_position(array['N', 'R', 'SR', 'SSR', 'UR'], h.rarity);

-- the most given words (a word hat's source_hash is 'word:<word>', or 'copy:word:<word>' for a copy)
select regexp_replace(h.source_hash, '^(copy:)?word:', '') as word, count(*) as gifts
from public.gifts g join public.hats h on h.id = g.hat_id
where not g.self and g.status = 'visible' and h.source = 'word'
group by 1 order by gifts desc limit 30;

-- shares, saved avatars, share cards and 「我也做头像」 taps per day
select date_trunc('day', created_at at time zone 'Asia/Shanghai')::date as day,
       count(*) filter (where kind = 'track:share') as shares,
       count(*) filter (where kind = 'track:save') as saves,
       count(*) filter (where kind = 'track:card') as cards,
       count(*) filter (where kind = 'track:want') as want
from public.events
where kind like 'track:%'
group by 1 order by 1;

-- gifts given per day
select date_trunc('day', created_at at time zone 'Asia/Shanghai')::date as day, count(*) as gifts
from public.gifts where not self
group by 1 order by 1;
```

The tier distribution includes operator gifts with a forced tier; leave out your own test pages
(`and p.slug not in (…)`, joining `public.pages p on p.id = g.page_id`) when you want the friends' numbers alone.
