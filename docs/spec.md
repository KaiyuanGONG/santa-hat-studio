# Santa Hat 1.2.0 — product spec

> Historical snapshot of the 1.2 rules. For 1.3, see [personal knitting, portrait blending and credits](studio.md#english) and [current operations](operations.md).

The product rules and their limits live in [limits.ts](../src/shared/limits.ts) and [rarity.ts](../src/shared/rarity.ts).
See the [operations guide](operations.md) for running the site and the [deployment notes](deploy-notes.md) for setup.

## 1. What it is

A mobile-first fitting room on a live knitted Christmas sweater. Visitors can try a hat and save a picture
entirely in their browser. Creating a page lets friends send more hats. Each friend who opens the link
gives the owner **one** knitted Christmas hat: a ready-made one, or one an image model knits from a word or from the
friend's own picture, opened like a card pack with a rarity tier (N, R, SR, SSR, UR). The hat is flung onto the owner's
head. The owner collects the hats in a gallery, chooses which to wear, saves the hatted avatar as a picture and shares
the page with a share card that carries a QR code.

Why it should spread: it echoes the 2017 WeChat "请给我一顶圣诞帽" meme, except this time somebody really gives you one.
The hatted avatar leaves the page as a picture; rarity and a score give the owner a reason to ask more friends and the
friend a moment to show ("I opened a UR"). Three things kept the first version from spreading (only a bare link
travelled, the owner could not take the avatar away, nobody had a reason to bring more people); the rules below answer
them.

## 2. Roles and flows

**Local try-on** starts at `/`. Choose a fictional portrait, cat, anime or travel example, or pick and crop
a photo on the device. One starter is worn and the eight others appear in two switchable racks of four.
Tap a hat or drag it to the portrait. Compare the original with the result, then tap the portrait to adjust
and save (§9). The fitting room needs no name, page, photo upload or model call.

**Owner** starts with a personal photo. 「邀请朋友送帽子」 reveals a display name field (1–12 graphemes).
Submitting 「创建头像页，邀请朋友」 uploads the avatar and name. The page has a public link
`/p/<slug>` and a private **manage link** (§10).
The selected starter style and any fit adjustments carry over from the preview. Changing styles keeps a
single `self` gift and awards no points.

**Friend** opens `/p/<slug>`:
1. Sees the owner's avatar, main hat and featured gifts on a knitted background. A first visit shows three
   steps (pick → put on → sign), condensed on short screens, once per browser.
2. Taps 「送 TA 一顶」 and chooses a photo to inspire the hat, a word (1–8 chars), or a ready-made hat. The ready-made hats,
   in this order: `classic, shiba, girl, gold, love, deer`. The sheet shows the odds of each source (§6).
3. A ready-made hat appears on the pad at once. An AI hat is opened like a card pack (§7); the friend then puts it on
   the pad, or lets it go and opens another while AI tries remain.
4. Flings the hat upward, drags it onto the head and releases, or taps 「直接戴上」. All three paths lead to signing.
5. Signs: giver name (optional, ≤ 12 chars; left empty, every viewer sees a default name in their own language),
   message (optional, ≤ 20 chars). Sends.
6. The done sheet shows a picture of the owner's avatar wearing just the new hat. Long-press to save it,
   open 「分享卡」, tap 「我也做头像」 or copy the tier and page link with 「告诉{name}」.
7. Back on the page, the friend sees 「看我送的帽子」 (their hat's card) and 「我也做头像」 as the main button.
   「我也做头像」 opens `/?from=<slug>`. A page made that way stores `ref = <slug>`. Sharing and
   referrals grant no extra attempts. Each new friend's browser has its own three AI attempts per page.

**Returning owner** can tap a small hat or drag it onto the portrait to change the main hat. Tapping the
portrait opens the fitting room (§9). Gift cards in the gallery also offer removal. The owner's bar includes
「保存头像」 (§9), 「分享给朋友」 (the share sheet, §9) and 「展馆」 (the
gallery, §9). 「管理头像页」 is separate from sharing. It offers private backup and page deletion. An owner
cannot give a hat to their own page (the request is refused; the page already starts with a hat, and self-gifts would
farm the score); only the operator can (§11).

**Visitor** sees the page and gallery. 「举报这顶帽子」 reports a specific gift. 「举报此页面」 requests review of
the name, avatar or page itself, even without any friend gifts. A confirmation explains that the operator
reviews submissions. Reports never hide content automatically.

## 3. Hard rules

- Hats are separate transparent images composited over the avatar. Local fitting and export keep the photo
  on the device. When the owner creates a page, the server sends the submitted avatar for analysis and moderation.
- No accounts. Owner = random token (only its SHA-256 is stored). Friend = signed device cookie.
- **One visible friend gift per device per page**, enforced in the database in the same step as
  the insert. After that, making or sending on that page answers `already_gave` (409). "One each" is per browser:
  clearing cookies or switching browsers gives another go; the per-network caps bound it, and the product does not
  claim more than that. Likewise a hat is bound to the device that made it, not to a page: a device may use its tries
  on other pages and give its best hat here (bounded by the same caps).
- Free for everyone, no invite codes, no bring-your-own-key in the hosted site.
- The user's device talks only to our own origin. Images are served through `/img/...`; the browser never
  talks to Supabase or to a model vendor.
- No Google resources of any kind (fonts, analytics, captcha): they do not load in mainland China.
  No third-party analytics; no captcha. Fonts are self-hosted.
- Canvas 2D only. No WebGL.
- The interface supports `zh-CN` and `en`. A valid `locale` cookie wins. Otherwise the first language in
  `Accept-Language` selects Chinese for `zh*` and English for everything else. The language switch on the
  home and avatar pages works in place and tries to save a one-year cookie. Names, words and messages stay
  as entered. Hat recipes and jokes follow the viewer's language (§8).
- Moderation fails closed: if the moderation call fails twice, reject with "try again later". The owner's name is
  moderated together with the picture. A gift with nothing written (empty name and message) skips moderation.
- Text people write is cleaned the same way everywhere: NFC (full-width CJK punctuation kept as typed), whitespace
  collapsed, control/invisible/bidi characters and lone surrogates stripped (U+200C/U+200D kept), at most 4 combining
  marks per grapheme, cut to the limit in graphemes. Any short text field longer than 200 raw characters, and any JSON
  body over 4 KB, is refused before cleaning.
- Caps count **attempts**, written before the expensive work, and every cap that guards abuse or money also keys on
  the IP hash (the device cookie is free to mint). Every guard is **one atomic repo call** (`admit`: the counts and
  the insert of the attempt happen in one database step, under one lock), so a burst of parallel requests cannot
  pass a cap. The IP is the first `x-forwarded-for` entry, which the host must overwrite (Vercel does). Generation
  spend is reserved when a job is admitted. Unstarted requests, shared work and definite provider refusals can release
  redundant reservations. Timeouts and uncertain provider outcomes remain charged to the estimate. Every admitted
  avatar analysis and optional card-writing call consumes its own estimate.
- Another website cannot make a visitor's browser act here: every POST and DELETE refuses a cross-site request
  (`Sec-Fetch-Site` other than `same-origin`/`none`, or an `Origin` whose host is not ours) with 403 before any work;
  JSON routes take only `application/json`, upload routes only `multipart/form-data`.
- Page links are `/p/<slug>` with a 10-character slug (31-letter alphabet); pages made with 7 characters keep
  working. Anything not shaped like a slug is not found without a database read.
- When the image model fails, times out (up to 45 s), or a generation cap or the soft budget refuses the generation, the box opens on
  the knitted kit hat, tier N, and the gift still works. The user never sees an error page for this.

## 4. Limits (exact values)

| Limit | Value |
| --- | --- |
| AI makes (a word or a picture) per friend per page (`TRIES_PER_PAGE`) | 3 |
| Visible friend gifts per device per page | 1 |
| Main portrait / featured side hats | 1 / up to 4 |
| Hats in the optional stack souvenir (`MAX_WORN`) | Up to 3 |
| Friend gifts a page can receive (`PAGE_MAX_GIFTS`) | 100 |
| New generations per device per day (`DEVICE_HATS_PER_DAY`) | 20 |
| Generations per IP per hour (`IP_GENERATIONS_PER_HOUR`) | 60 |
| Generations per IP per 24 h (`IP_GENERATIONS_PER_DAY`) | 200 |
| Ready originals selected for reuse per request | 1, newest first |
| Owner name / giver name max chars (`NAME_MAX`) | 12 |
| Message max chars (`MESSAGE_MAX`) | 20 |
| Word max chars (`WORD_MAX`) | 8 |
| Upload max bytes (`UPLOAD_MAX_BYTES`) | 8 000 000 |
| Single moderation or analysis attempt (`AI_CHECK_TIMEOUT_MS`) | 6 000 ms |
| Image generation timeout (`AI_TIMEOUT_MS`) | up to 45 000 ms, bounded by remaining route time |
| Hat route duration / reserved finalization time | 60 000 / 10 000 ms |
| Soft budget over the last 24 h, USD (`SOFT_BUDGET_USD`, env, default) | 30 |
| Job considered stale on read (`JOB_STALE_MS`) | 65 000 ms |
| Client job wait budget (`JOB_WAIT_MS`) | 72 000 ms |
| Hat requests (`try` events, ready-made ones included) per IP per hour (`IP_TRIES_PER_HOUR`) | 300 |
| Page-creation attempts per IP per hour (`IP_PAGES_PER_HOUR`) | 120 |
| Gift attempts (`gift_try`) per IP per page per 24 h (`IP_GIFTS_PER_PAGE_PER_DAY`) | 30 |
| Page and gift reports combined per IP per hour (`IP_REPORTS_PER_HOUR`) | 10 |
| Counting events per kind per IP per hour (`IP_TRACK_PER_HOUR`) | 150 (≤ 600 across the four kinds) |
| Operator-key logins per IP per hour (`IP_ADMIN_TRIES_PER_HOUR`) | 10 |
| Owner-token checks per IP per hour (`IP_OWNER_TRIES_PER_HOUR`) | 30 |
| Raw characters accepted in a short text field (`TEXT_INPUT_MAX_CHARS`) | 200 |
| Combining marks kept per grapheme (`MARKS_PER_GRAPHEME`) | 4 |
| Link preview image (`OG_WIDTH` × `OG_HEIGHT`) | 1200 × 630 |

The per-IP limits are deliberately loose: shared carrier IPs are common in the target market.
A try is spent when an AI make is admitted, not when the sheet is opened; a ready-made hat never spends one (it counts
only toward the per-IP request cap). A refused word, a cancelled knit and a hat let go at the reveal keep their try spent.
`PAGE_MAX_GIFTS` and the page's public gift count count visible friend gifts only (never the owner's own hat); the cap
is checked in the same database step as the insert. An already-full page refuses a new hat before spending a
try or scheduling generation. A slot can still fill during generation. A gift attempt is counted after the cheap checks and before
moderation, so blocked text and moderation outages count too. A generation is admitted only when the device, hourly-IP
and daily-IP caps all have room and the last 24 hours' spend plus this hat's cost stays within the soft budget.

The rolling budget reserves estimates of **$0.042** per photo hat image, **$0.025** per word hat image,
**$0.001** per avatar analysis and **$0.005** per optional bilingual card (§8). A refunded image reservation
does not refund a separate card call. Experimental portrait edits (§9) also draw from this budget when enabled.
See [spend accounting](operations.md#spend-ceiling) for details.

## 5. Hats

Three kinds:

1. **Kit hat** — the browser draws a `HatSpec` stitch by stitch. The six ready-made gifts use this renderer.
   The [five silhouettes](../src/shared/hats/kit.ts) are a drooping Santa hat, pom-pom beanie, short watch cap,
   beret and earflap hat. Saved `tall` gifts still render. [Words](../src/shared/hats/fromWord.ts) can suggest
   a cut, colour or motif. [Photos](../src/shared/hats/fromTraits.ts) supply palette and visual traits.
   A deterministic seed fills in missing design choices. If an image render fails or cannot be admitted,
   the fallback kit hat is N.
2. **AI hat** — `gpt-image-2.6-flare`, `quality: "low"`, `size: "1024x1024"`, `background: "transparent"`,
   `output_format: "png"`.
   - From a photo, `POST /v1/images/edits` receives the photo and, when available, a neutral reference
     for the chosen cut. The [reference loader](../src/server/images.ts) uses five bundled WebPs and
     retains the original template for the legacy tall hat.
   - From a word: `POST /v1/images/generations`.
   - Image prompts live in [prompts.ts](../src/server/ai/prompts.ts).
   - Post-processing crops to the alpha bounds and measures the cuff 10% above the bottom, or 5% for
     a beret. On earflap hats the bottom of the central band anchors the hat above the eyes. The cuff
     targets 300 layout units, subject to the size cap. WebP quality is 80 and stored pixels are never
     upscaled. An image with less than 5% or more than 95% opaque pixels fails.
3. **Shared artwork** — an avatar hat is looked up by the picture's content hash across all devices, a word
   hat by the normalised word. The newest ready original can supply the image and any saved bilingual card
   without another model call. A cache hit still uses a try. Copies are never copied. Active renders share
   work for the same source within one server process. Different instances can still generate concurrently.
   Each job tracks its own row and reservation.

## 6. Rarity and score

- Five tiers, low to high: `N, R, SR, SSR, UR`. Stored on the hat when it is created; never changes afterwards, except
  that an AI hat whose model call fails becomes `N` (the friend may try again while tries remain).
- The pick sheet and cards use these odds for new hats.

  | Source | N | R | SR | SSR | UR |
  | --- | ---: | ---: | ---: | ---: | ---: |
  | Ready-made | 100% | 0% | 0% | 0% | 0% |
  | Word | 74% | 22% | 3% | 0.9% | 0.1% |
  | Photo | 0% | 60% | 28% | 10% | 2% |

- Since 1.1 the same signed browser device gets a consistent tier across pages for the same normalised word
  or re-encoded photo. Different devices draw independently and may get the same tier. The server computes
  `HMAC-SHA256(DEVICE_SECRET, "rarity:v2:" + JSON.stringify([source, sourceHash, device]))`, reads the
  first six bytes as an unsigned big-endian value, divides by 2⁴⁸ and walks the source's cumulative odds.
  The input uses the original source key before any `copy:` prefix. A cache hit reuses the artwork and
  computes the new giver's tier. Existing rows retain their historical tiers. An operator override (§11)
  applies only to that hat and stays outside the shared cache.
- Points: `N 1, R 3, SR 10, SSR 40, UR 200`. A page's **score** is the sum over its visible friend gifts (the owner's own
  hat never counts). Gift changes and rarity changes update the stored score within the same transaction. A read
  detecting drift asks the database to recompute under the page lock. A stale read cannot overwrite a newer score.
- The gallery shows the score, counts per tier and the percentage of live avatar pages with at least one
  friend gift whose score is strictly lower. The line is hidden when it would read below 1 %. There is no public list
  of pages.
- Achievements are computed from the gifts on the page (no storage): first hat; 3 hats; 10 hats; 25 hats; an SR; an
  SSR; a UR; one of every tier; three hats from pictures.

## 7. Opening a hat

- Ready-made hat: appears on the pad at once.
- AI hat: the pick sheet closes and the box wobbles while the job runs. 「取消制作」 leaves the waiting screen.
  A submitted job may still finish. When the hat is ready the lid pops with a burst in the tier's
  colour and the hat's card flips in with its tier and 「新帽子织好啦！」. 「去给 TA 戴上」 puts the hat on the pad.
  「换一顶（AI 还可试 n 次）」 lets it go and reopens the pick sheet. If the image fails, the box opens on
  a tier N kit hat with 「AI 没织成，给你换了一顶普通款」.
- After a gift is sent the friend goes straight to the done sheet (the card was already shown).

## 8. Cards by tier

`N` plain paper; `R` soft sheen; `SR` holographic foil; `SSR` full rainbow foil with drifting sparkles; `UR` gold foil,
a gold stitched border, sparkles and a chime. Dragging the card moves the light across it. On the avatar, `SSR` and `UR`
hats glint now and then. With reduced motion every tier is static (colour and border only). The foil stays continuous
at every tilt (no visible tiles). A gift card shows a serial number, year, tier and odds, hat name,
recipe, a short badge and joke, message, giver and date.

**How a card gets its recipe and joke**

1. During a new OpenAI image render, [the writer](../src/server/ai/cardWriter.ts) can ask `gpt-5.4-mini`
   once for both languages. It receives the moderated word or four hat design fields (`pattern`, `topper`,
   `body`, `brim`). It never receives the photo, free-form visual analysis, names or message.
2. Three distinct ingredients must share the same positive percentages across languages and total 100%.
   Both versions must pass schema, wording and length checks and [moderation](../src/server/hatCopy.ts).
   The server saves the pair in `hats.spec.card` when it marks the image ready. Reopening, switching
   languages and copying that artwork all reuse the pair.
3. Ready-made hats, older hats without a pair and failed or skipped writing attempts use
   [local bilingual copy](../src/lib/hatCardCopy.ts). A timeout, rejected text or exhausted writing budget
   leaves a successful image and its tier intact.

## 9. Wearing, keeping and showing

- **Main hat and side display.** The portrait wears one main hat. Up to four smaller hats hang beside it.
  The automatic display uses the last worn gift as the main hat and orders the other friend gifts by rarity,
  newest first within a tier. Selecting a side hat swaps the previous friend hat back onto the rail.
  The owner can pin gifts or swipe through all nine starters in the gallery. The styles (`classic`, `cat`,
  `night`, `deer`, `melon`, `oat`, `berry`, `flap`, `pine`) share a single self gift. Samples fill spare spots
  on the owner's rail. Night and pine preview SSR effects. Deer and berry preview SR. These tags grant
  no tier, score or achievement.
- **Saved choices.** The owner saves the main gift, featured gift IDs, optional starter style and portrait
  adjustments through `POST /api/pages/[slug]/display`. SQL `NULL` keeps automatic selection. An explicit
  `main: null` leaves the head bare. The server validates the visible gifts and checks for conflicting
  updates. The older worn list of up to three hats still supplies the optional stack souvenir.
- **Taking off a hat.** 「暂时摘下」 leaves the gift and its points in the gallery. 「从展馆移除」 asks for
  confirmation, hides the gift, deducts its points and frees the giver's slot.
- **Gallery (展馆)**: every visible hat on the page, newest first, with tier and giver, the score plaque, the per-tier
  counts and the achievements; anyone can open it. The owner wears or unwears hats from it (44 px toggles that name the
  hat) and opens any card.
- **Fitting room and saving.** 「一划戴正」 (**Draw brim**) accepts a stroke across the forehead in either
  direction. The [line fit](../src/shared/portrait.ts) sorts endpoints left to right and uses the midpoint,
  length and angle for the cuff. The guide stays out of the saved image. Users can also move and rotate
  the hat, change its size, pan and zoom the photo,
  or use a stitched frame for a tight crop. Full photo and Knit frame keep independent drafts while the
  fitting room is open. 「应用到预览」 updates the local home preview. 「更新头像页」 saves the owner's fit.
  The browser renders a square 1024 px PNG with a circular preview
  and a long-press image for WeChat. A separate tall souvenir is available when the stack has at least two hats.
- **Experimental portrait expansion is off for production.** Local mock testing can extend the headroom
  and sides of an existing, approved avatar. The owner-only endpoint accepts no upload. It places the
  resized original at (184, 368) on a 1024 px square, restores the full 656 px portrait after editing,
  blends a narrow strip outside it, and moderates the result. The image is for the current try-on and
  download only. It never replaces the page avatar. The free fitting room remains usable if editing fails.
  How many attempts to offer if this ships is still an open product decision.
- **Share card (「分享给朋友」 → 「分享卡」)**: a 1080×1440 image with the knitted background, the hatted avatar, the
  name, one line, the score line and a QR code to the plain page URL; shown in an `<img>` to long-press, with a download
  link, 「复制邀请链接」 and the system share. Templates: *ask for hats* and *show the avatar* for the owner (show first once
  a friend has given), plus *the rarest hat* once a friend has given (「我收到了一顶 X」); for a friend, *show the avatar*
  and *I opened a …* (「我给 {name} 开出了一顶 X」), the latter first when their hat is SR or better. Drawn in the browser.
  Everything shared or copied for friends is the plain URL: no query, no fragment.
- **Link preview**: every page has Open Graph and Twitter tags and a 1200×630 preview image. The square
  portrait shows the selected main hat at its saved pose on a knitted background. The square clips any
  overhanging crown. Crawlers without `Accept-Language` get the Chinese title and description. A page without friend gifts
  reads 「还没有人送帽子，来当第一个。」. The image route answers 404 to a query string, falls back to a default image
  (not cached) when composing fails, and keeps at most 50 composed images for an hour, rendering at most two at once.

## 10. Owning a page

- The owner token lives in the browser that made the page (`localStorage['owner:<slug>']`). The **manage link**
  `/p/<slug>#k=<token>` restores ownership in any browser: the token is verified, stored, and the fragment removed from
  the address bar and the history entry. It is handled on arrival and when pasted into a tab already on the page. A
  wrong key shows the visitor's view with a short note and never replaces a stored key; a check that cannot be answered
  (network, 429, 5xx) keeps the key for this page view with a retry. The token only ever travels in the URL fragment,
  in `localStorage` and in the `x-owner-token` header.
- After creation, 「存好你的管理链接」 distinguishes private recovery from an invitation. The owner can copy the
  manage link into private notes. If browser storage fails, keep control in memory for the current view and
  warn that leaving may lose access. The owner menu offers the manage link again. Anyone with the link can
  manage or delete the page. There is no independent token revocation.
- First-visit guidance gives friends three steps (pick → put on → sign). Owners get two (drag a side hat →
  tap the portrait to adjust and save). A tap or the first real action dismisses it.
- The home screen offers 「回到我的头像」 to a browser that owns a page.

## 11. The operator

Open `/#admin` or `/p/<slug>#admin` to display 「站长入口」. Enter the key only in the password field.
Closing the sheet or signing in clears the fragment. The optional `ADMIN_KEY` must contain at least 16
characters after trimming. The server allows 10 login attempts per IP per hour and sets a signed HttpOnly
cookie for 30 days on success. See [operations](operations.md) for setup and login troubleshooting.

「站长模式」 lifts the three-try and one-gift limits per page and enables 「给自己加一顶」. It grants no
ownership of other pages. 「指定稀有度」 applies to AI hats only. Forced hats stay outside the shared cache.
Operator gifts count toward scores and page capacity. Network and generation caps and the budget still apply.

## 12. Counting

`POST /api/track {kind, slug}` with `kind ∈ share | save | card | want` writes a `track:<kind>` event for a live page
(capped per kind per network: 150 an hour), fire-and-forget. The page sends `share` (a link copied or shared, or a
friend's 「告诉」), `save` (a saved-avatar picture made), `card` (a share card made) and `want` (a tap on
「我也做头像」, on the page or the done sheet). Page creation stores `ref`. The SQL for pages per day, gifts per page, the share of pages created from another
page, the tier distribution and the top words is in `operations.md`.

## 13. Placing a hat

Avatar analysis (up to two attempts, `gpt-5.4-mini`, image `detail: "low"`, strict JSON schema) returns
`subject, hasHead, eyeLineY, headLeftX, headRightX, tiltDeg, traits, flagged, flagReason`
(coordinates are fractions of the image). Measured: eye line and head edges are reliable; "top of head" is not.

Anchor (fractions of the avatar square), from `anchorFromAnalysis`:
- `hasHead`: `w = (headRightX − headLeftX) × 1.15`, `x = (headLeftX + headRightX) / 2`,
  `y = eyeLineY − 0.32 × (headRightX − headLeftX)`, clamped to `[0.08, 0.7]`, `tilt = tiltDeg` in radians,
  clamped to ±0.5.
- otherwise ("corner mode"): `x = 0.17, y = 0.11, w = 0.5, tilt = −0.42`.

The single-hat portrait starts with `defaultFit(anchor)` unless the owner saved a fit. A tight forehead crop can
start in a stitched frame. The square export uses the same fit, with the hat and photo adjusted independently.
In the separate stack layout, hat *i* is `0.93^i` as wide as the first and sits `0.5 × its width` farther along
the stack's angle. A released hat
lands when its cuff point is within `max(target width, held hat size) × 0.55` of the target, or inside the target's
box, whatever its speed.

## 14. Look and feel

The whole page is a Christmas sweater drawn live: owner's name, a reindeer-and-tree band, snowflakes and
red/white borders are knitted into the fabric; colours come from the owner's avatar; Christmas red
`#D8404F` is the fixed accent (gold `#F2B83B` when the avatar's hue is within the red zone: hue < 28 or > 325).
A name the fabric cannot knit gets a knitted band instead — MERRY XMAS on one line where it fits, MERRY over XMAS on
screens tall enough, XMAS alone on short phones — and the name goes on the label.
Pressing or hovering stretches the stitches. The home preview is muted. On an avatar page with sound on,
tapping a bulb plays a note and a landing sets off a chase along the lights with bells. Snow falls onto the
avatar patch and the main button. Visitors tap a hat to see its card. Owners tap the portrait to adjust it
or choose a hat when the head is bare. The label shows gift stats and, where space allows, a countdown
to Christmas. A sideways phone shows a reminder to turn it upright.

Key moments and their timings: knit-in ≈ 1.45 s; unravel ≈ 0.6 s; kit hat knit-in ≈ 0.95 s;
card flip 0.8 s. Respect `prefers-reduced-motion` (skip knit-in/unravel animation, no shake, static cards).

Performance: the canvas loop pauses while a sheet or card covers it, runs at 30 fps when nothing moves, stops in a
hidden tab, and uses at most 1.5 device pixels per CSS pixel. The avatar is preloaded. Before the app is ready the page
shows the knitted colour and 「穿针引线中…」; its buttons are visibly off. First-load JS ≤ 200 KB gzip per route (the
e2e suite measures it, and checks that the gallery, share, save, QR and export code load only when used). AI hat files
≈ 90 KB WebP (stored at up to 2× the layout size). A browser that cannot run the app (below Safari 16.4 / Chrome 111)
sees a short message with the plain page link to copy, never a blank screen and never the key.

## 15. Data

Tables are `pages, hats, gifts, jobs, events, reports, page_reports`. The current schema requires 0001–0010.
`0009_page_display.sql` adds `pages.display`, its update function and gift visibility cleanup.
[0010](../supabase/migrations/0010_winter_styles.sql) extends that function's starter allowlist with
`oat`, `berry`, `flap` and `pine`. Existing displays and permissions carry over unchanged.
0006 rejects gifts on deleted pages. 0007 keeps the existing gift RPC and adds transactional page updates
and page reports. 0008 adds bounded maintenance functions. See [deployment notes](deploy-notes.md).
`POST /api/report` accepts one target, `{giftId}` or `{slug}`. Success returns `{hidden:false}`. Each report table
records the target ID, device ID, first network hash and timestamp. Only operator tooling can read the queue.
Migration 0005 adds `hats.rarity`, `gifts.self`, `pages.score`, `pages.ref` and `page_percentile`.
Bilingual copy uses the existing JSONB field `hats.spec`.
Storage: one private bucket `santa`. Hat keys are content-hashed and served with one-year immutable caching. Avatar
keys are per page (`pages.avatar_key`, a hash of the picture and the slug), not content-hashed, and are served with
`Cache-Control: public, max-age=86400` and `CDN-Cache-Control: public, max-age=3600`, so a deleted page's picture
leaves the CDN within the hour; the link preview (`/p/<slug>/og.png`, which shows the selected portrait) is cached
for an hour too, and chat apps may keep their own copy longer. `/img` requests with a query string are 404, and an avatar is served only while a live (not deleted) page has it. A
friend's picture for a hat (`tmp/<hatId>.png`) is removed on completion when possible. A pending hat older
than 65 seconds falls back to tier N on a later read or gift. Interrupted or failed cleanup can leave files
until an operator runs [maintenance](operations.md#maintenance). The scan checks stale jobs and hats after five
minutes and eligible temporary files and unreferenced avatars after one hour. No deletion schedule is implicit.

What a hat's `source_hash` holds: for a word hat, the word itself in clear text (`word:<normalised word>`; it is on
the hat's card for everyone anyway); for a picture hat, the SHA-256 of the re-encoded picture (the picture cannot be
recovered from it); for a ready-made hat, `preset:<id>`. A copy, or an operator's forced tier, has `copy:` in front.

**Deleting a page** (the owner's 「删除这个页面」), in this order: the page row is marked deleted and blanked (`name`
empty, `analysis` neutral, `worn` and `display` null, `score` 0, `ref` null). The same transaction removes page reports.
From this moment the link is 404, no gift can land on
the page (`create_gift` checks the page is live under its lock and waits for, or is waited on by, the deletion) and
`/img` no longer serves its avatar; then every gift row of the page is deleted (giver names, messages, the owner's own
hat's gift and the associated gift reports). Storage removal follows a check that no live page still references
the avatar. A failure in the last two steps is
logged and the page is still deleted. What stays: the rest of the page row (slug, owner-token hash, device id, avatar
key, palette, anchor, locale, dates), the hat rows given on the page with their pictures and their `source_hash` (the
word itself for a word hat, the picture's SHA-256 for a picture hat; a hat belongs to its giver and may be the
original of copies elsewhere), and the events carrying the page id. [Operations](operations.md) covers scoped
takedowns and the separate review needed for any purge of shared or historical data.

## 16. Not in this version

More languages; small items and scenes; a public leaderboard; public access to experimental portrait expansion; QQ / GitHub avatar
lookup; 「我也做头像」 carrying the friend's picture into their own page; a replay animation for screen recording; a
privacy page; a desktop two-column layout; a backup image provider.

## 1.0 recovery protocol

Before an AI upload, the client calls same-origin `POST /api/hats/prepare`. The response establishes the
signed device cookie and returns a random job ID without reserving quota. The browser keeps only an ID and a
timestamp for that page in session storage. The next multipart upload includes the ID. A request using an ID
without a valid device cookie returns `cookies_required` before generation. Old clients can omit the ID.
The existing jobs primary key enforces uniqueness. A repeat request for an existing job on the original
device returns that job without reserving another try. Job lookups always check ownership.

Once a job exists the client can poll it after a dropped response, timeout or reload, without uploading
the source again. A receipt can predate insertion, so the first minute allows transient 404s. The tab
offers recovery for up to 24 hours, until send or explicit discard. A request that never reached the
server, an immediate cached result without a job, a cleared cookie, or closed/blocked storage may leave
no recoverable job. Abandoning a started upload does not cancel server work or refund a try.
