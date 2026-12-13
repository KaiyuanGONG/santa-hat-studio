# Santa Hat Studio 🧶 给头像也过个冬

**简体中文** · [English](README.en.md)　｜　[免费试戴 ↗](https://santa.noreason.fun/) · [逛逛 NoReason.fun](https://noreason.fun/)

[![四张试戴成品，巴黎街头的红莓贝雷帽、猫咪护耳帽、漫画星夜帽和小狗的红色圣诞帽](docs/media/studio.jpg)](https://santa.noreason.fun/)

2017 年，朋友圈里到处是「请给我一顶圣诞帽」。

这回，朋友真的能点「送 TA 一顶」了。

想先换个头像？九顶帽子挂好了。**试戴、调整、存一张 1024 × 1024 的 PNG，都能在本机完成，不用填名字，也不用上传照片。** 上图是用虚构头像做的 AI 融合试片，挑了四张喜欢的。

## 猫说它不冷，耳朵同意了

1. **先拿猫试试。** 点两边的帽子，或拖到日常照、猫猫、漫画、旅行照上。换成自己的照片，会按画面推荐一顶。戴歪了就沿额头划一道，线有多斜，帽子就有多斜。
2. **缩到聊天列表里看一眼。** 点头像进试戴间，调位置和大小，看看 48 像素的小圆头像。满意就「直接保存」。想让光影、笔触更像原图，在「原图满版」里选「免费融合」。点确认才把戴帽预览图发给 OpenAI，脸部细节可能变化。
3. **给自己织。** 用一张图，或写「橘猫开会」。五种帽型、六个毛线色，都能选，也能随缘。先看版型和配色草图，再让模型织出花纹。
4. **轮到朋友了。** 想收礼物再创建头像页。朋友挑现成款，或用一张图或几个字织一顶，往上一甩，留句话送给你。去展馆挑最喜欢的戴上，再选四顶挂在旁边。也可以把两三顶叠成一张长图。

<p align="center">
  <img src="docs/media/hero.png" width="23%" alt="九顶帽子轮换试戴，旁边挂了四顶">
  <img src="docs/media/fitting.png" width="23%" alt="给银渐层调整护耳帽，选择直接保存或免费融合">
  <img src="docs/media/knit.png" width="23%" alt="用橘猫开会、贝雷帽和蔓越莓红给自己织一顶">
  <img src="docs/media/cards.png" width="23%" alt="阿柴送的不加班 SSR 帽，留言是六点楼下见">
</p>

<p align="center"><sub>本机截屏。示例礼物使用模拟制帽，指定了等级，方便展示闪卡效果。</sub></p>

**正式站每个浏览器免费融合 1 次。** 第一位朋友真的送来帽子，再加 1 次。多个头像页合计只奖励一次，转发链接本身不加次数。本机缓存里还有同一张成品时，重新打开不扣次数。直接保存不限次。

<details>
<summary><b>融合会改掉什么？</b> 展开看贴脸橘猫和漫画的原图、成品</summary>

| 原图 | 融合后 | 原图 | 融合后 |
| --- | --- | --- | --- |
| ![贴脸橘猫](public/examples/blend/ginger-before.webp) | ![橘猫戴上松绿提花帽](public/examples/blend/ginger-after.webp) | ![插画原图](public/examples/blend/anime-before.webp) | ![帽子的笔触融入原画](public/examples/blend/anime-after.webp) |

[50 张试片怎样改了最后的提示词](docs/studio.md) · [展开看展馆](docs/media/gallery.png)

</details>

<details>
<summary><b>猜猜这顶帽子的制帽词</b>　关机 60% · 背包 39% · 在吗 1%</summary>

**不加班** ｜ 准点隐身

六点一到，只剩头像在岗。

阿柴还留了句「六点楼下见！」。这句由送帽的人写，和卡片的配方、玩笑分开保存。

</details>

## 发张西瓜照，和打出「西瓜」，哪个更容易出 SSR？

西瓜照赢了，10% 对 0.9%。[抽取规则](src/shared/rarity.ts)看的是你用照片还是文字。下表列的是正常织成的礼物。

| 来自 | N | R | SR | SSR | UR |
| --- | ---: | ---: | ---: | ---: | ---: |
| 照片 | — | 60% | 28% | 10% | 2% |
| 一个词 | 74% | 22% | 3% | 0.9% | 0.1% |
| 现成款 | 100% | — | — | — | — |
| 每顶得分 | 1 | 3 | 10 | 40 | 200 |

[同一个浏览器拿同一份材料](src/server/rarity.ts)去送，换个头像页也会得到相同的等级。服务器把来源、归一化后的内容摘要和浏览器标识一起做 HMAC。另一位朋友可以复用已经织好的图案，等级单独算。失败时送出的替代帽是 N。换帽型或毛线色会换设计，稀有度不会重抽。配方里的百分比纯属玩笑。

「给自己织」每个浏览器滚动 24 小时可试 **3 次**，重戴最近 12 顶成品不占次数。朋友在每个头像页另有 **3 次** AI 织帽机会。发起制帽后取消、命中已有款式都会占一次。现成款不占次数。每个浏览器在每页可保留一份朋友礼物，全页最多 100 份。自织不计分。

[九款自选帽](src/shared/display.ts)共用一个展位。星夜、松绿提花圣诞帽上的「SSR 试戴」，以及驯鹿、红莓贝雷帽上的「SR 试戴」，可以提前看看卡面会怎么闪。自选款不计积分、稀有度统计和成就。

## 把帽子翻过来

<p align="center">
  <a href="https://santa.noreason.fun/"><img src="docs/media/opening.gif" width="390" alt="给日常照里的女生换帽子，从经典红色圣诞帽换到红莓贝雷帽"></a>
</p>

<p align="center"><b>「我说的是圣诞帽，怎么寄来一顶贝雷帽？」</b><br>「圣诞老人今年在巴黎进的货。」</p>

| 在手机上试试 | 从这里读代码 |
| --- | --- |
| 按住背景，看看针脚往哪儿跑。 | [织物](src/sweater/fabric.ts)和[舞台](src/sweater/stage.ts)用 Canvas 2D 逐针绘制。短名字织进毛衣，长名字留在布标上。 |
| 打开头像页的声音，点几盏彩灯。 | [灯串](src/sweater/lights.ts)的每个灯泡都有音高，[Web Audio](src/sweater/sfx.ts)负责发声。 |
| 轻轻拖，再用力甩一下。 | [抛物线](src/shared/fling.ts)从松手前约 110 毫秒的轨迹估算初速度，停久了再放手就不会飞。 |
| 从右往左划帽檐，看看帽子会不会倒过来。 | [定位代码](src/shared/portrait.ts)先把两个端点按左右排好，再用中点、线长和斜率算位置、宽度和角度。[试戴间](src/components/FittingRoom.tsx)和[导出](src/lib/portraitCanvas.ts)共用这套构图。 |
| 为什么给我挑了这顶？ | [推荐逻辑](src/lib/recommend.ts)看颜色、明暗和头顶留白。本机试着找脸，找不准就请你划帽檐。[融合参考图](src/lib/fusionFrame.ts)把你调好的位置、角度和大小画在一起。 |
| 换个帽型，看看毛球去哪儿了。 | 垂尖圣诞帽、毛球帽、宽翻边短帽、贝雷帽、护耳帽一共[五种轮廓](src/shared/hats/kit.ts)。[针织渲染器](src/shared/hats/render.ts)把短帽的翻边织宽，给贝雷帽留根小柄，把护耳片缝在两端。 |
| 转动一张稀有卡，读读词条。 | [制帽任务](src/server/jobs.ts)在画图的同时，尝试请[文字模型](src/server/ai/cardWriter.ts)写中英文配方和一句玩笑。通过检查后随成品复用，遇到超时或旧卡则用[手写词条](src/shared/messages/hatPerks.ts)。 |
| 左上角切换中英文。 | [两套界面文案](src/shared/messages/)保留原始名字、制帽词和留言。分享卡在[浏览器里](src/lib/shareCard.ts)绘制，大小为 1080 × 1440。 |

## 在本机开一家帽子店

装好 **Node.js 22 或更新版本**，在全新的项目目录里运行以下命令。默认用内存和模拟模型，无需密钥。服务重启后，演示数据会消失。

```sh
npm ci
npm run dev
```

打开 [localhost:3000](http://localhost:3000)，创建一个头像页。把**邀请链接**复制到隐私窗口，当自己的第一个朋友。想看生产构建的效果，停掉开发服务后运行 `npm run preview:local`，访问 [127.0.0.1:3000](http://127.0.0.1:3000)。

<details>
<summary>跑测试，或者给 README 换一组照片</summary>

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

SQL 检查在本机临时库跑。浏览器测试和[演示录制](scripts/readme-media.mjs)会分别构建项目，按顺序执行。已有普通生产构建时，可以用 `npm run media -- --no-build`。素材只取自本机样例。

</details>

正式站用 Next.js 16 App Router、React 19 和 TypeScript，部署在 Vercel。Supabase Postgres 保存头像页和礼物，Storage 保存图片，OpenAI 提供图像、文字和内容审核。自托管请先看[部署与预算](docs/deploy-notes.md)。新库按顺序应用 [0001 至 0010](supabase/migrations/)，已装到 0010 的库无需改动。

[1.3 试戴与融合](docs/studio.md) · [1.2.0 玩法规格](docs/spec.md) · [1.1 更新记录](docs/release-1.1.md) · [内容管理](docs/operations.md) · [维护](docs/maintenance.md) · [素材说明](docs/assets.md)

## 有一条链接千万别送

**管理链接能修改和删除头像页。** 请自己备份。任何拿到公开邀请的人都能看到头像、名字、礼物、制帽词、署名和留言。主人能移除礼物或删除页面，访客可以举报。

创建头像页、自织和送礼会按功能把提交的图片或文字交给服务端及 OpenAI 审核、分析或生成。写卡片只用制帽词，或照片款的纹样、帽顶和两种颜色。制帽原图不在页面展示，任务结束会尝试清理。成品和来源标识可能保留用于复用。确认融合会提交一张戴帽合成图，网站把结果留在本机，头像页保持原样。[缓存、次数和限制](docs/studio.md)。

---

这是我花了几个晚上做的。玩法和每一处长什么样是我定的，代码大部分是 AI 写的。

如果你也做了一顶，欢迎在 Issues 晒张只截帽子的图。我想看看谁能织出比西瓜更离谱的。

—— Kaiyuan　·　[MIT](LICENSE)
