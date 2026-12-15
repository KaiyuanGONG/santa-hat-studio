# Santa Hat Studio

[简体中文](README.md) · **English**　 [Try it online ↗](https://santa.noreason.fun/)

Pick a photo, drag a hat into place and save a 1024 × 1024 PNG. No account or watermark.

<p align="center">
  <img src="public/examples/girl-classic.webp" width="18%" alt="Santa hat in the snow">
  <img src="public/examples/tabby-melon.webp" width="18%" alt="Tabby in a watermelon beanie">
  <img src="public/examples/studio-classic.webp" width="18%" alt="My illustrated avatar in a Santa hat">
  <img src="public/examples/anime-night.webp" width="18%" alt="Starry beanie in pencil">
  <img src="public/examples/lake-deer.webp" width="18%" alt="Reindeer hat by the lake">
</p>

These five examples use AI blend. The one in the middle is my avatar.

- **Try on a hat.** Tap the portrait to adjust the size and tilt. Direct saves stay in your browser and are unlimited.
- **Design a hat.** Start with a few words or a picture. For a more natural fit, choose AI blend. It can change the angle, shape and details.
- **Ask a friend.** Send your invite link and ask, “What’s one word you’d knit into a hat for me?” Gifts appear in your gallery. Keep the management link private.

<p align="center">
  <img src="docs/media/hero-en.png" width="23%" alt="Swap hats">
  <img src="docs/media/fitting-en.png" width="23%" alt="Adjust the fit">
  <img src="docs/media/knit-en.png" width="23%" alt="Design a hat">
  <img src="docs/media/cards-en.png" width="23%" alt="A gift from a friend">
</p>

The hosted site gives each browser one free blend. The first hat a friend sends earns one more. Only after you confirm a blend does the app send the cropped portrait, hat and rough placement to OpenAI. Custom designs and shared pages also use the server. [Privacy and limits](docs/studio.md#english) · [Gift odds](docs/spec.md#6-rarity-and-score) · [Gallery](docs/media/gallery-en.png)

## Run locally

Node.js 22+. The default setup uses in-memory data and mock models. No API key required.

```sh
git clone https://github.com/KaiyuanGONG/santa-hat-studio.git
cd santa-hat-studio
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). To test sending a gift, open the invite link in a private window.

Next.js, React, TypeScript and Canvas 2D. The hosted site uses Vercel, Supabase and OpenAI.

[Drag demo](docs/media/opening.gif) · [Deployment](docs/deploy-notes.md) · [Operations](docs/operations.md) · [Maintenance](docs/maintenance.md) · [Artwork](docs/assets.md) · [MIT](LICENSE)
