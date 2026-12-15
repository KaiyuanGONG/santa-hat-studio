# 素材和演示 / Artwork and demos

[中文首页](../README.md) · [English README](../README.en.md)

## 五张首页头像从哪儿来

| [首页原图](../public/examples/) | 来源 | 默认戴帽成品 |
| --- | --- | --- |
| [日常照 · girl](../public/examples/girl.webp) | AI 生成的虚构示例 | [经典红帽](../public/examples/girl-classic.webp) |
| [猫猫 · tabby](../public/examples/tabby.webp) | AI 生成的虚构示例 | [西瓜毛线帽](../public/examples/tabby-melon.webp) |
| [插画 · studio](../public/examples/studio.webp) | 作者授权本项目公开展示的插画，已移除原文件元数据 | [经典红帽](../public/examples/studio-classic.webp) |
| [漫画 · anime](../public/examples/anime.webp) | AI 生成的虚构示例 | [星夜毛线帽](../public/examples/anime-night.webp) |
| [旅行照 · lake](../public/examples/lake.webp) | AI 生成的虚构示例 | [驯鹿角帽](../public/examples/lake-deer.webp) |

五张首页头像的默认戴帽效果和[四组对比](../public/examples/blend/)中的成品，都选自 `gpt-image-2.6-flare` 的双图编辑实测。四组对比分别是橘猫（`ginger`）、雪地萨摩耶（`samoyed`）、漫画（`anime`）和黑白照（`mono`）。文件名里的 `before` 是原图，`after` 是融合成品。网站用静态 WebP 展示这些例子，不取访客上传的照片做样图。查看示例不会生成新图片。想了解自己的头像会怎样处理，请看[试戴与融合](studio.md)。

`studio` 插画及其戴帽示例仅供本项目展示。项目代码采用 MIT 许可，插画的使用范围以作者授权为准。请勿冒用作者身份或暗示作者为产品背书。另作他用前请取得相应授权，或换成自己有权使用的图片。

## 这些图为什么都在仓库里

- [九顶自选帽](../src/shared/types.ts)和「橘猫开会」「草莓牛奶」「今天不上班」三款[定制样帽](../src/shared/hats/samples.ts)的图片随站点一起提供，见[针织素材](../public/knits/)。试戴用的帽檐位置见[款式配置](../src/shared/display.ts)，[样图微调](../src/lib/demoAvatar.ts)按帽檐底边对齐护耳帽，耳片留在两侧。
- 朋友送的六顶现成帽由 [Canvas](../src/shared/hats/render.ts) 逐针绘制。五种基本轮廓是垂尖圣诞帽、毛球帽、宽翻边短帽、贝雷帽和护耳帽。旧礼物中的高帽仍能显示。
- [制帽参考图](../src/server/images.ts)从站内的经典红帽、星夜、燕麦、红莓、栗子五款 WebP 生成，服务器打包时要保留这些文件。[旧高帽模板和三张示例图](ai/)用于兼容和测试。改过旧模板后，用 `node scripts/embed-template.mjs` 同步内嵌版本。
- [链接预览图](../src/server/og-hats/)包含 PNG 和生成的 TypeScript。服务器直接使用内嵌数据。改过现成帽后用 `npm run og:assets` 重新生成，并核对预览图和图标。
- [README 图集](media/)中的截图和动图由 `npm run media` 在本机生成。首页和试戴间用站内样图，展馆和卡片用虚构名字、留言和模拟制帽结果。演示时指定了礼物等级，便于看清不同卡面的光效。请用仓库样例复现，勿上传真人头像、私人链接或生产数据截图。
- 执行浏览器脚本前，先运行 `npm ci` 和 `npx playwright install chromium`。媒体脚本使用本机回环服务。普通构建和浏览器测试共享构建目录，不要同时运行。

## Where the portraits came from

The [five home examples](../public/examples/) include four fictional AI-generated images — a portrait (`girl`), a cat (`tabby`), a comic illustration (`anime`) and a travel shot (`lake`). The artist authorised public display of the [studio illustration](../public/examples/studio.webp) in this project. The file's original metadata has been removed.

The five default hat portraits and the finished images in the [four comparisons](../public/examples/blend/) are selected results from two-image edits with `gpt-image-2.6-flare`. Each comparison pairs a `before` original with an `after` edit. Look for the ginger cat (`ginger`), the Samoyed in snow (`samoyed`), the comic portrait (`anime`) and the monochrome photo (`mono`). These are static WebP assets. Viewing them never starts a model job. No visitor portraits are used. See [consent and retention](studio.md#english) for the upload flow.

The `studio` illustration and its hat example are for display in this project only. The MIT licence covers the code. Respect the artist's rights to the illustration. Do not impersonate the artist or imply endorsement. For other uses, get permission or substitute artwork you have rights to use.

## Why keep both the PNGs and the code?

- The [knit assets](../public/knits/) include nine starter hats and [three featured custom designs](../src/shared/hats/samples.ts) called Cat nap, Berries and Off duty. The [placement data](../src/shared/display.ts) and [example adjustments](../src/lib/demoAvatar.ts) line up each brim with the forehead, keeping the earflaps at the sides.
- [Canvas](../src/shared/hats/render.ts) draws the six ready-made gifts stitch by stitch. The five basic silhouettes are a Santa hat, pom-pom beanie, watch cap, beret and earflap hat. Older gifts with a tall crown still render.
- The [reference loader](../src/server/images.ts) makes neutral templates from the classic, night, oat, berry and flap WebPs. Include them in the server bundle. The [legacy tall template and fixtures](ai/) support existing designs and tests. Run `node scripts/embed-template.mjs` after changing that template.
- [Link previews](../src/server/og-hats/) ship as source PNGs and generated TypeScript so the server can render without reading files at runtime. Run `npm run og:assets` after editing a preset and check the icons and previews.
- [Interface media](media/) comes from `npm run media`, using simulated hats, example avatars, staged tiers and fictional notes. Use the fixtures instead of real profile photos, private links or screenshots of live data.
- Run `npm ci` and `npx playwright install chromium` first. Media capture binds to the loopback interface. Run builds and browser tests separately because they share the build directory.

## 演示和定位 / Demos and placement

- 媒体脚本只重录界面和拖拽动图，不调用图像模型。
- The media script recaptures the interface and drag animation without calling an image model.
- 本机定位的系数来自 [OpenCV 4.12.0 的 LBP 数据](https://github.com/opencv/opencv/tree/4.12.0/data/lbpcascades)，转换时展开了矩形特征并对系数取整至小数点后八位。发布时保留[原始声明](../public/locate/NOTICE.txt)和[许可证](../public/locate/LICENSE.txt)。
- The optional [table converter](../scripts/build-locator.py) uses the Python standard library. Save `lbpcascade_frontalface.xml` and `lbpcascade_frontalcatface.xml` from the linked 4.12.0 directory together. Run `python scripts/build-locator.py PATH_TO_FOLDER` to check the sources and table, or append `--write` to rebuild it. Keep the notices above with redistributions. The site does not load external classifiers at runtime.

## 许可 / Credits

项目许可证见 [MIT](../LICENSE)。依赖及第三方字体保留各自的许可证。展示字体通过 `@fontsource/zcool-kuaile` 在本站提供。

See [MIT](../LICENSE) for the project license. Dependencies and third-party fonts keep their own licenses. The site serves ZCOOL KuaiLe locally through `@fontsource/zcool-kuaile`.

**ZCOOL KuaiLe** © 2018 The ZCOOL KuaiLe Project Authors. SIL Open Font License 1.1. The installed package includes the license at `node_modules/@fontsource/zcool-kuaile/LICENSE`.
