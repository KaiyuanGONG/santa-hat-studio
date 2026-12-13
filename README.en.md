# Santa Hat Studio 🧶 Winter profile pictures

[简体中文](README.md) · **English**　｜　[Try one on for free ↗](https://santa.noreason.fun/) · [More from NoReason.fun](https://noreason.fun/)

[![Four finished winter portraits, including a tabby in a chestnut earflap hat](docs/media/studio-en.jpg)](https://santa.noreason.fun/)

Back in 2017, people on WeChat posted “Please give me a Santa hat” and waited for one to appear on their profile picture.

This time, there's a button a friend can actually press.

Try nine knitted hats on your own picture. **You can adjust the fit and save a 1024 × 1024 PNG locally, without a name or an upload.** The portraits above are selected AI blends made with fictional pictures.

## The cat says it’s warm enough

1. **Try the hats anyway.** Tap or drag one onto a portrait, a cat, an illustration or a travel shot. Pick your own photo for a colour match. If the brim misses, draw a line across the forehead. A tilted line makes a tilted hat.
2. **Check the tiny circle.** Tap your picture to adjust the hat or the crop. See what still reads at chat size. Choose **Save as is** or, in **Full photo**, use **Free AI blend** to match the shading and brushwork. Only confirming the blend sends the composite to OpenAI. Facial details can change.
3. **Knit your own.** Start with a picture or a few words. Try “Cat nap” in berry red. Choose from five shapes and six yarn colours, or leave either to chance. The sketch shows the cut and colour. The model adds the pattern.
4. **Give someone else the needles.** Create an avatar page when you want gifts. A friend can flick a hat onto your head, sign it and leave a note. Pick a favourite in the gallery, hang four on the sides, or stack up to three in a tall picture.

<p align="center">
  <img src="docs/media/hero-en.png" width="23%" alt="Four hats on the rack around a winter portrait">
  <img src="docs/media/fitting-en.png" width="23%" alt="Fitting an earflap hat on a tabby before saving or blending">
  <img src="docs/media/knit-en.png" width="23%" alt="A berry beret sketched from Cat nap">
  <img src="docs/media/cards-en.png" width="23%" alt="The staged Off work SSR card with a note from Sam">
</p>

<p align="center"><sub>Local screenshots. The gift uses a mock hat and a staged rarity to show the card finish.</sub></p>

**On the hosted site**, each browser gets one free blend. The first hat a friend actually sends earns one more, once across all your pages. Sharing a link alone earns nothing. Reopening the exact same saved blend on this device costs no credit. Local saves are unlimited.

<details>
<summary><b>What changes in a blend?</b> A close-up and a drawing, before and after.</summary>

| Original | Blended | Original | Blended |
| --- | --- | --- | --- |
| ![Ginger cat close-up](public/examples/blend/ginger-before.webp) | ![Ginger cat in a green hat](public/examples/blend/ginger-after.webp) | ![Sketch portrait](public/examples/blend/anime-before.webp) | ![Knit hat with matching linework](public/examples/blend/anime-after.webp) |

[What changed over 50 trial edits](docs/studio.md#english) · [See the gallery](docs/media/gallery-en.png)

</details>

<details>
<summary><b>Guess the knitting prompt.</b> A laptop shuts. A bag zips. One last “You there?”</summary>

**Off work.** Only my avatar stays after six.

Sam added “Downstairs at six!” The sender's note is stored separately from the recipe and the joke.

</details>

## Better odds of an SSR if I send a picture of a melon or type “melon”?

The photo wins, 10% to 0.9%. [Your odds](src/shared/rarity.ts) depend on what you knit with. These are the tiers for successful gifts.

| Source | N | R | SR | SSR | UR |
| --- | ---: | ---: | ---: | ---: | ---: |
| Photo | — | 60% | 28% | 10% | 2% |
| Word | 74% | 22% | 3% | 0.9% | 0.1% |
| Ready-made | 100% | — | — | — | — |
| Points per gift | 1 | 3 | 10 | 40 | 200 |

[The same input in the same browser](src/server/rarity.ts) keeps its tier, even on another page. The server computes an HMAC over the source type, a digest of the normalized input and a browser identifier. A different friend can reuse the artwork and get a separate roll. If knitting fails, the replacement hat is N. The percentages in a recipe are there for the joke. Changing the shape or yarn colour changes the design without rerolling the tier.

**Knit my own** allows three attempts per browser in a rolling 24 hours. Rewearing one of the last 12 creations is free. A friend has three separate AI knitting attempts per browser per page. Starting a job uses an attempt, including a cache hit or a later cancellation. Ready-made hats use none. Each browser can leave one gift per page, with room for 100. Only gifts from others count toward the score.

The [nine starters](src/shared/display.ts) share a single gallery slot. The starry beanie and evergreen Santa hat preview SSR effects. The reindeer and berry beret preview SR. Starters don't count toward points, tier totals or achievements.

## Turn the hat inside out

<p align="center">
  <a href="https://santa.noreason.fun/"><img src="docs/media/opening.gif" width="390" alt="A woman in the sample portrait swaps a classic red Santa hat for a berry-red beret"></a>
</p>

<p align="center"><b>“I asked for a Santa hat. Why did I get a beret?”</b><br>“Santa did his shopping in Paris this year.”</p>

| Try this | Follow the thread |
| --- | --- |
| Hold a finger on the fabric. | The [fabric](src/sweater/fabric.ts) and [stage](src/sweater/stage.ts) draw individual stitches in Canvas 2D. Short names are knitted into the sweater. Longer names go on a cloth label. |
| Turn on sound on a shared page and tap the lights. | Each [bulb](src/sweater/lights.ts) has its own pitch, played through [Web Audio](src/sweater/sfx.ts). |
| Drag slowly, then flick. | The [flight calculation](src/shared/fling.ts) estimates speed from roughly the last 110 ms. Pause before releasing and the hat stays put. |
| Draw the brim from right to left. Will the hat flip? | The [fitting code](src/shared/portrait.ts) sorts the endpoints left to right, then uses the midpoint, length and slope to position, size and tilt the hat. The [fitting room](src/components/FittingRoom.tsx) and [renderer](src/lib/portraitCanvas.ts) use the same fit for previews and saves. |
| Why did I get that recommendation? | The [browser](src/lib/recommend.ts) samples colour, brightness and headroom. It tries local face detection, then lets you draw the brim. The [blend guide](src/lib/fusionFrame.ts) keeps your placement, tilt and scale together in one image. |
| Try a beret. Where did the pom-pom go? | The [five silhouettes](src/shared/hats/kit.ts) are a drooping Santa hat, pom-pom beanie, watch cap, beret and earflap hat. The [knitting code](src/shared/hats/render.ts) folds a wide cuff, leaves a little stem on the beret and puts short flaps at the ends of the brim. |
| Tilt a rare card to catch the light. | While the [image job](src/server/jobs.ts) runs, a [writer](src/server/ai/cardWriter.ts) tries to compose a recipe and a joke in both languages. Approved copy travels with the design. Old cards and timeouts get [handwritten lines](src/shared/messages/hatPerks.ts). |
| Switch languages in the top left. | Both [interfaces](src/shared/messages/) keep names, prompts and notes in the sender's words. The [share card](src/lib/shareCard.ts) is drawn in the browser at 1080 × 1440. |

## Run your own little hat shop

Use **Node.js 22 or later** in a fresh checkout. Local development defaults to an in-memory store and mock models. No keys required. Restarting clears the demo data.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000), create a page and open the **invite link** in a private window to be your own first visitor. For a local production build, stop the dev server, run `npm run preview:local` and visit [127.0.0.1:3000](http://127.0.0.1:3000).

<details>
<summary>Run checks or recapture the README</summary>

```sh
npm run lint
npm run typecheck
npm test
npm run test:sql
npm run test:fit
npx playwright install chromium
npm run e2e
npm run media
```

SQL checks run against a temporary local database. Browser tests and [media capture](scripts/readme-media.mjs) each build the app, so run them in sequence. With a normal production build already in place, use `npm run media -- --no-build`. The capture script uses local fixtures.

</details>

Next.js 16 App Router, React 19 and TypeScript run on Vercel. Supabase Postgres stores pages and gifts, Storage holds pictures, and OpenAI handles images, writing and moderation. See [deployment and budgets](docs/deploy-notes.md) before enabling paid services. Apply [0001 through 0010](supabase/migrations/) in order to a new database. A database at 0010 needs no migration for this release.

[1.3 studio notes](docs/studio.md#english) · [1.2.0 product spec](docs/spec.md) · [1.1 release notes in Chinese](docs/release-1.1.md) · [Operations](docs/operations.md) · [Maintenance](docs/maintenance.md) · [Artwork](docs/assets.md)

## One link to keep

**The management link lets someone edit or delete your page.** Back it up privately. Anyone with the invitation can see the avatar, name, gifts, knitting words, signatures and notes. Owners can remove gifts or delete their page. Visitors can report content.

Creating a page and knitting or sending hats involve server processing. Submitted images and words can go to OpenAI for checks and generation. The card writer gets only the word or four hat details. The source picture for a hat stays off the page. The job attempts to clear it when finished. Designs and source identifiers may be retained for reuse. A confirmed blend sends a single composed image for processing. The app keeps the result on your device, away from public pages. [Storage, limits and caveats](docs/studio.md#english).

---

I spent a few evenings making this. I picked the rules and the look. AI wrote most of the code.

If you knit something stranger than a watermelon, I'd love to see it in Issues. A crop of just the hat will do.

— Kaiyuan　·　[MIT](LICENSE)
