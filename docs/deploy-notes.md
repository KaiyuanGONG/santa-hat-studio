# Deploying and updating Santa Hat 1.3.0

**On a deployment repository connected to Vercel, pushing to the production branch publishes the site.**
The public Santa Hat Studio snapshot has no deployment connection to the hosted site. A database at 0010
needs no further migration for 1.3. Do development on a separate local branch. Get the owner's approval
for the exact release before pushing, merging, migrating a hosted project, spending money or changing live data.
Keep credentials and manage links out of Git, logs, screenshots and chat. See [operations.md](operations.md)
for reports, read-only checks and maintenance.

The hosted site uses **Supabase** for data and pictures, **OpenAI** for image generation, photo analysis,
bilingual card writing and moderation, and **Vercel** for the website. Use protected server-side environment settings.

## 0. Local verification and staging

From the repository root use Node 22 or later. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`,
`npm run test:sql`, `npm run e2e` and `npm run build`. For offline app checks use `REPO=memory` and
`AI_PROVIDER=mock`. Leave `SUPABASE_TEST_URL` and `SUPABASE_TEST_KEY` unset. The repository contract
suite writes fixtures when both test variables are present. A production-mode local process also requires its
own disposable `DEVICE_SECRET` in the process environment.

`npm ci` can report peer-range warnings from the import, React and accessibility plugins bundled by
`eslint-config-next`. Their declared peer ranges end at ESLint 9. The lockfile uses ESLint 10.
Run `npm run lint` on a clean checkout before publishing. The lint tooling is development-only.

`test:sql` runs PostgreSQL in memory through PGlite. It applies the migrations to simulated Supabase roles and
Storage metadata, inserts legacy fixtures at 0006, and checks the upgrade, report permissions, gift writes and
maintenance. It uses one connection. Before approving production, use a separately authorized disposable
Supabase project to verify concurrent writers, real Storage permissions, object removal and PostgREST RPCs.
Use synthetic images only. Check both the previous server and 1.3.0 against the upgraded schema.

## 1. Supabase: the database

1. Create a project at [supabase.com](https://supabase.com). Region: **Southeast Asia (Singapore)**, next to the
   website's servers (see Region below).
2. Verify the project and its migration history first. A 1.1 installation through 0009 needs only
   [0010](../supabase/migrations/0010_winter_styles.sql). From 0008 apply 0009 then 0010.
   From 0006 apply 0007 through 0010 in order. For a fresh project, apply [0001 through 0010](../supabase/migrations/) once in numeric order.
   Review each result before continuing. Use the same migration tracking method as the existing project.

   | File | What it adds |
   | --- | --- |
   | `0001_init.sql` | the tables: pages, hats, gifts, jobs, events, reports |
   | `0002_storage.sql` | the private picture bucket `santa` |
   | `0003_reports_ip_and_event_indexes.sql` | the reporter's network on reports; indexes for the limits |
   | `0004_admit.sql` | the atomic limit check (`admit_event`) and the 100-gift cap (`create_gift`) |
   | `0005_rarity_score.sql` | tiers on hats, the owner's own first hat, the score, `ref`, one gift per device |
   | `0006_gift_needs_live_page.sql` | a gift is refused for a page that is deleted or being deleted (`create_gift`) |
   | `0007_gift_state_and_page_reports.sql` | transactional score and wear updates, conditional owner writes, private page reports |
   | `0008_maintenance.sql` | indexes, a read-only candidate scan and bounded repair function |
   | `0009_page_display.sql` | single portrait, featured gifts and cleanup when a gift or page is removed |
   | `0010_winter_styles.sql` | allows `set_page_display` to save four more starter styles, bringing the total to nine |

   Preserve 0001–0010 byte for byte. Add corrections as later migrations. Apply 0010 before deploying the new UI.
   It keeps the function signature, grants and existing saved choices. A server with only 0009 can pass the
   function-existence check and still reject `oat`, `berry`, `flap` and `pine`. Bilingual card copy uses the
   existing `hats.spec` JSONB field and needs no backfill.
   0007 keeps the existing `create_gift(jsonb, integer)` contract. Its triggers run on new writes. 0008 installs
   neither a scheduler nor an immediate cleanup. No migration starts a model job.
3. Configure the production project URL and server-only service role through protected environment settings.
   Confirm the `santa` bucket exists and is private, including on an existing installation. 0002 leaves existing
   bucket settings untouched.

## 2. Vercel: the website

1. **Add New → Project**, import this GitHub repository. Framework: Next.js (detected). No build settings to change.
2. **Settings → Environment Variables**, environment **Production**:

   | Variable | Value |
   | --- | --- |
   | `REPO` | `supabase` |
   | `AI_PROVIDER` | `openai` |
   | `OPENAI_API_KEY` | the OpenAI project's API key |
   | `SUPABASE_URL` | the Project URL from step 1.3 |
   | `SUPABASE_SERVICE_ROLE_KEY` | the service_role key from step 1.3 |
   | `DEVICE_SECRET` | a long random string, made once (for example `openssl rand -base64 32`); see "Never change" |
   | `SOFT_BUDGET_USD` | rolling 24-hour admission budget for estimated model spend in USD (default 30) |
   | `SANTA_ENABLE_FUSION` | optional, `1` to allow explicitly confirmed, paid image edits |
   | `SANTA_FUSION_BASE` | initial blends per browser, `1` on the hosted site |
   | `SANTA_FUSION_BONUS` | additional blends once after the first gift from a friend, `1` on the hosted site |
   | `ADMIN_KEY` | optional operator key, at least 16 characters after trimming (see [operations](operations.md)) |
   | `SITE_URL` | the public address, `https://<your domain>` with no path (used in link previews; see step 3) |

   Leave all blend settings unset until you are ready for model charges. Both counts must be set when enabled.
   See [the local mock demo](studio.md#local-demo) and [blend safeguards](operations.md#optional-portrait-blending).
   Leave `SANTA_ENABLE_OUTPAINT` unset. Keep `MOCK_AI_DELAY_MS`, `MOCK_AI_FAIL` and `NEXT_PUBLIC_E2E` out of Production.
   Production requires explicit `REPO` and `AI_PROVIDER` choices. Check that the values match the table.
3. Leave real secrets out of **Preview**. With `VERCEL_ENV=preview`, the app forces memory storage and mock AI,
   uses a temporary cookie secret, and ignores inherited Supabase, OpenAI, operator and production origin settings.
   State may disappear between functions, instances or cold starts. Use Preview for visual review. Use an isolated
   staging environment for persistence tests. The standalone maintenance CLI reads its own environment directly.
4. Review provider billing controls and usage alerts before any paid test. The [rolling app budget](operations.md#spend-ceiling)
   includes an optional **$0.005** estimate for both languages per new render. A ready original supplies its
   existing artwork and saved copy without another model call.

**Region.** `vercel.json` pins the functions to `sin1` (Singapore): next to the Supabase database, and in a region the
image model serves (it does not serve Hong Kong). Keep the database in Singapore too, or change both together.

## 3. The production deploy

Record the last good deployment and database backup or recovery point. Confirm 0001 through 0010 are installed and
the release commit passed staging. On approval, merging to the repository's production branch (`main`) triggers
the Vercel build. Check the resulting commit and domain before the smoke test.

A change to an environment variable takes effect only with the next deployment: redeploy after changing one.

The first time: once the first deployment is up and you know its address (the `*.vercel.app` one Vercel gives, or
your own domain), set `SITE_URL` to that origin in **Settings → Environment Variables** (Production) and redeploy, so
link previews carry the right absolute address.

## 4. Smoke check after every deploy

Run the write steps on staging first. On production, only perform actions covered by the release approval,
including creating and deleting fixtures, sharing externally and using the model. Start with read-only checks.

1. `/api/health` answers `{"ok":true}`. This checks configuration loading only. Use the
   [read-only checks](operations.md#read-only-checks) for database, storage and job state.
2. Switch between the portrait, cat, anime and travel examples. Try both racks of four hats alongside the one
   already worn. Pick a local test picture and tap 「一划戴正」 (**Draw brim**) in the fitting room. Draw across
   the forehead in either direction and save a 1024 × 1024 PNG. Verify that no name, photo upload, model call
   or page creation is needed. Compare the original with the fitted picture.
   Try 「给自己织」 and switch between words and images. Check the sketch. On a synthetic test photo verify
   the balance and decline a blend. Confirm that no image was submitted. On **mock staging** only, complete
   both flows, reopen the result, and check that the first real gift from another browser unlocks the bonus once.
3. Pick a starter style, use 「邀请朋友送帽子」 and enter a test name. Switch to English and back.
   Only 「创建头像页，邀请朋友」 submits the photo and name. Verify the saved fit, the starter after reload
   and 「存好你的管理链接」 with a private link ending in `#k=…`.
4. 「分享给朋友」 makes a share card; its QR code opens the page (and the address has no `#k=`).
5. Open the page in another browser. Check 「送 TA 一顶」 and the first-visit guide (condensed on short screens).
6. Give a ready-made hat. Fling it up, sign and send. The done sheet shows the avatar wearing the new hat.
7. From a third browser, knit a word. Check the revealed card, 「直接戴上」 and optional signature.
   Reopen the gift in both languages and check its recipe and joke. Mock mode uses local text.
8. Back as the owner, check the friend count and score. Switch between the nine starters in 「展馆」 and
   check that they share a single gift slot and award no points. Pin a gift, tap the portrait to adjust
   the main hat, then reload to verify the saved fit. 「保存头像」 shows a picture to long-press.
9. Inspect the public page metadata and `/p/<slug>/og.png`. Never include a manage fragment in a share or test log.
10. If operator mode is configured, check `/#admin` or the plain test page with `#admin` appended.
    Enter the password only in 「站长入口」. Signing in clears the fragment and enables 「站长模式」 on avatar pages.
11. Delete the test page (「管理头像页」 → 「删除这个页面」). Its link then shows 「这个页面不存在」.

In Vercel's **Logs**, look for errors during these steps; `hat job failed` or `moderation unavailable` point at the
OpenAI key or its limits.

## 5. Updating

1. In staging, start with an explicitly chosen hat. Send two gifts from different devices concurrently and
   verify one active hat, the side hooks, the expected score and stable results after reload. Repeat while saving a new choice,
   removing a gift and deleting a page. Verify a stale save cannot resurrect an item.
2. Check legacy seven-character and new ten-character links, a private manage link, page and gift reports,
   and a dry-run maintenance scan. Check the pre-upgrade app still reads pages and sends gifts.
3. After approval, follow the migration and release order above, then repeat authorized smoke checks.

## 6. Rolling back

If a migration fails, stop before publishing. Verify what was committed and prepare a forward correction.
If the new build fails, pause maintenance writes and, with approval, restore the recorded good production build.
Leave 0007 through 0010 installed. Before reverting to 1.1, test a page that already saved one of the
four new starters. The old app can reject an unfamiliar style or fall back to its default. Avoid overwriting
that choice while troubleshooting. Verify a known page and both report queues. Resolve schema defects
with the next numbered migration.
Restoring code does not restore deleted rows, objects, secrets or previous environment settings.

## 7. Changing the domain

1. Vercel: **Settings → Domains → Add**, then create the DNS record Vercel shows at your domain registrar, and wait
   until Vercel shows the domain as valid (HTTPS is automatic).
2. Set `SITE_URL` to the new origin (`https://<new domain>`, no path) and redeploy.
3. Search the repository for the old public origin and update links in both README languages and any example URLs.
4. Run the smoke check on the new address.

What a domain move does, plainly. A browser keeps the device cookie and `localStorage` per address, so on the new
address every browser starts from nothing:

- **Owners** are visitors on the new address until they open their manage link there once (it restores ownership in
  any browser; a manage link made on the old address works on the new one after changing the address part). Tell
  them before you move.
- **Friends** count as new devices: each may give once more on every page and has three new AI tries per page. The
  owner's own browser is not the page's device there either, so for pages made on the old address an owner can also
  give a hat to their own page from the new address.
- **Old share cards, QR codes and links** keep pointing at the old address.

So keep the old address serving the same app (the `*.vercel.app` address keeps working on its own; an old custom
domain should stay attached to the same project rather than redirect), and move before the link is shared widely.

## 8. Never change after launch

- **`DEVICE_SECRET`.** It signs every friend's device cookie and the operator cookie, hashes network addresses for
  the limits, and decides every hat's tier. Changed, every friend becomes a new device (the one-gift-per-page record
  no longer applies to their new device), operator mode logs out, and future rarity draws may change.
  Hats already given keep their tiers. Keep this secret in a password manager.
- **A migration that has run.** Add a new one instead.
- **The bucket name `santa`** and the Supabase project: the stored pictures are found by key in that bucket.
