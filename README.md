# Santa Hat Studio · 给头像过个冬

**简体中文** · [English](README.en.md)　 [在线试戴 ↗](https://santa.noreason.fun/)

选张照片，把帽子拖到头上，存一张 1024 × 1024 的无水印头像。免费，免登录。

<p align="center">
  <img src="public/examples/girl-classic.webp" width="18%" alt="雪地圣诞帽">
  <img src="public/examples/tabby-melon.webp" width="18%" alt="猫咪西瓜帽">
  <img src="public/examples/studio-classic.webp" width="18%" alt="我的插画头像戴上圣诞帽">
  <img src="public/examples/anime-night.webp" width="18%" alt="手绘星夜帽">
  <img src="public/examples/lake-deer.webp" width="18%" alt="湖边驯鹿帽">
</p>

上面是 AI 融合的实测效果，中间那张是我的头像。

- **试戴**　点头像调整帽子大小和角度。直接保存只在本机处理，不限次数。
- **定制**　用一句话或一张图织顶帽子。想让帽子贴合原图画风，可以选 AI 融合，帽型和位置可能微调。
- **送帽**　把邀请链接发给朋友，问一句「用一个词形容我，你会织什么？」收到的帽子都在展馆里。管理链接留给自己。

<p align="center">
  <img src="docs/media/hero.png" width="23%" alt="拖动换帽">
  <img src="docs/media/fitting.png" width="23%" alt="调整大小和角度">
  <img src="docs/media/knit.png" width="23%" alt="定制专属帽子">
  <img src="docs/media/cards.png" width="23%" alt="朋友送来的帽子">
</p>

每个浏览器有 1 次免费融合，收到第一位朋友送的帽子再加 1 次。确认融合后，裁好的头像、帽图和大致位置才会发给 OpenAI。定制和建页也需要联网处理。[图片和次数说明](docs/studio.md) · [稀有度概率](docs/spec.md#6-rarity-and-score) · [展馆](docs/media/gallery.png)

## 本地运行

需要 Node.js 22 或更高版本。默认用内存数据库和模拟模型，无需密钥，重启后演示数据会清空。

```sh
git clone https://github.com/KaiyuanGONG/santa-hat-studio.git
cd santa-hat-studio
npm ci
npm run dev
```

打开 [localhost:3000](http://localhost:3000)。想试朋友送帽的流程，建好头像页，把邀请链接贴进无痕窗口就行。

前端用 Next.js、React、TypeScript 和 Canvas 2D。正式站部署在 Vercel，数据和图片存放在 Supabase，生成和审核用 OpenAI。

[拖帽演示](docs/media/opening.gif) · [部署](docs/deploy-notes.md) · [预算与管理](docs/operations.md) · [维护](docs/maintenance.md) · [素材说明](docs/assets.md) · [MITNC-1.0](LICENSE)

此前按 MIT 发布的版本仍适用原条款。
