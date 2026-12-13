# 素材和演示 / Artwork and demos

[中文首页](../README.md) · [English README](../README.en.md)

## 这些图为什么都在仓库里

- 首页的[四张虚构样图](../public/examples/)分别是日常照、猫猫、漫画和旅行照。它们和[九顶自选帽](../public/knits/)都随站点提供。试戴用的帽檐位置见[款式配置](../src/shared/display.ts)，[样图微调](../src/lib/demoAvatar.ts)按帽檐底边对齐护耳帽，耳片留在两侧。
- 朋友送的六顶现成帽由 [Canvas](../src/shared/hats/render.ts) 逐针绘制。五种基本轮廓是垂尖圣诞帽、毛球帽、宽翻边短帽、贝雷帽和护耳帽。旧礼物中的高帽仍能显示。
- [制帽参考图](../src/server/images.ts)从站内的经典红帽、星夜、燕麦、红莓、栗子五款 WebP 生成，服务器打包时要保留这些文件。[旧高帽模板和五张示例图](ai/)用于兼容和测试。改过旧模板后，用 `node scripts/embed-template.mjs` 同步内嵌版本。
- [链接预览图](../src/server/og-hats/)包含 PNG 和生成的 TypeScript。服务器直接使用内嵌数据。改过现成帽后用 `npm run og:assets` 重新生成，并核对预览图和图标。
- [README 图集](media/)中的截图和动图由 `npm run media` 在本机生成。首页和试戴间用站内样图，展馆和卡片用虚构名字、留言和模拟制帽结果。演示时指定了礼物等级，便于看清不同卡面的光效。请用仓库样例复现，勿上传真人头像、私人链接或生产数据截图。
- 执行浏览器脚本前，先运行 `npm ci` 和 `npx playwright install chromium`。媒体脚本使用本机回环服务。普通构建和浏览器测试共享构建目录，不要同时运行。

## Why keep both the PNGs and the code?

- The site ships with [four fictional examples](../public/examples/) and [nine starter hats](../public/knits/). Try the portrait, cat, anime or travel shot. The [placement data](../src/shared/display.ts) lines up each brim with the forehead, keeping the earflaps at the sides.
- [Canvas](../src/shared/hats/render.ts) draws the six ready-made gifts stitch by stitch. The five basic silhouettes are a Santa hat, pom-pom beanie, watch cap, beret and earflap hat. Older gifts with a tall crown still render.
- The [reference loader](../src/server/images.ts) makes neutral templates from the classic, night, oat, berry and flap WebPs. Include them in the server bundle. The [legacy tall template and fixtures](ai/) support existing designs and tests. Run `node scripts/embed-template.mjs` after changing that template.
- [Link previews](../src/server/og-hats/) ship as source PNGs and generated TypeScript so the server can render without reading files at runtime. Run `npm run og:assets` after editing a preset and check the icons and previews.
- [Interface media](media/) comes from `npm run media`, using simulated hats, example avatars, staged tiers and fictional notes. Use the fixtures instead of real profile photos, private links or screenshots of live data.
- Run `npm ci` and `npx playwright install chromium` first. Media capture binds to the loopback interface. Run builds and browser tests separately because they share the build directory.

## 试戴与融合 / Studio

- [首页前后对照](../public/examples/blend/)和中英文 README 横幅用虚构头像与实测生成结果，来自不同轮次的试片。网站不拿用户照片做样例。照片风格的人物也是虚构的。媒体脚本只重录界面和拖拽动图，保留横幅与这些样例。
- The before/after panels and the [Chinese](media/studio.jpg) and [English](media/studio-en.jpg) banners use fictional avatars and selected image-model outputs from different trial rounds. No visitor portraits are used. The media script recaptures the interface and drag animation. It leaves these sample edits and banners alone.
- 本机定位的系数来自 [OpenCV 4.12.0 的 LBP 数据](https://github.com/opencv/opencv/tree/4.12.0/data/lbpcascades)，转换时展开了矩形特征并对系数取整至小数点后八位。发布时保留[原始声明](../public/locate/NOTICE.txt)和[许可证](../public/locate/LICENSE.txt)。
- The optional [table converter](../scripts/build-locator.py) uses the Python standard library. Save `lbpcascade_frontalface.xml` and `lbpcascade_frontalcatface.xml` from the linked 4.12.0 directory together. Run `python scripts/build-locator.py PATH_TO_FOLDER` to check the sources and table, or append `--write` to rebuild it. Keep the notices above with redistributions. The site does not load external classifiers at runtime.

## 许可 / Credits

项目许可证见 [MIT](../LICENSE)。依赖及第三方字体保留各自的许可证。展示字体通过 `@fontsource/zcool-kuaile` 在本站提供。

See [MIT](../LICENSE) for the project license. Dependencies and third-party fonts keep their own licenses. The site serves ZCOOL KuaiLe locally through `@fontsource/zcool-kuaile`.

**ZCOOL KuaiLe** © 2018 The ZCOOL KuaiLe Project Authors. SIL Open Font License 1.1. The installed package includes the license at `node_modules/@fontsource/zcool-kuaile/LICENSE`.
