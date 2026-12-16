# 给头像过冬 · 1.3

[中文首页](../README.md) · [English](#english) · [Deployment](deploy-notes.md)

## 先试，再决定要不要发出去

| 这一步 | 图去了哪里 | 次数怎么算 |
| --- | --- | --- |
| 选照片、换帽子、划帽檐、直接保存 | 浏览器在本地裁切、推荐和合成。方形头像上没有标签或二维码 | 试戴、调整和保存不限次 |
| 定制专属帽子 | 点「织好试戴」才提交文字或灵感图。服务器保存制帽结果，重复设计可以复用。在自己的头像页展示还要单独选择 | 同一浏览器滚动 24 小时 3 次。重戴最近的成品不占次数 |
| AI 融合 | 在试戴间选「原图满版」，大致戴好帽子。确认后，网站才会把裁好的方形头像、单独的帽图和大致戴法交给 OpenAI 审核、编辑 | 正式站每个浏览器免费 1 次。第一位朋友送来一顶帽子，再得 1 次 |
| 做晒帽卡 | 浏览器另画一张 1080 × 1440 的图片，附帽名、词条、等级或试戴标记和二维码。站点不代发 | 免费。首页卡片指向站点，头像页卡片指向公开邀请 |
| 创建头像页 | 确认创建后上传头像和名字。知道链接的人能看见页面和礼物。管理链接要自己收好 | 自己织的帽子不加分，点分享、访问和站长试送都不会解锁融合 |

**只想试试效果？** 首页的五张示例和[四组融合对比](../public/examples/blend/)都提前做好了。查看示例、切换帽子不调用生图模型，也不扣次数。换成自己的照片后，试戴间有两种保存方式。

- **喜欢现在的样子，选「直接保存」。** 画面按本机预览导出，不经过模型重绘。针织相框也能直接保存。
- **想让帽子贴合头型和画风，选「AI 融合」。** 先把帽檐挪到大概的位置，再确认。模型会参考帽子的形状、配色和花纹，按头型重画帽檐、发丝和阴影。特写里，帽尖可能自然出框，背景也可能略微延伸。五官、毛色、纹样和背景都有可能变化。可以先存一张试戴图，再对比成品。

网站不会把融合成品自动发到头像页或写进站点的对象存储。在「怎么玩 → 查看本机融合成品」里可以找回或移除成品。浏览器按裁好的头像、帽图、戴法和版本匹配[本机缓存](../src/lib/fusionCache.ts)，命中时不再上传，也不扣次数。最多保留 6 张，访问时清理超过 7 天的记录。无痕窗口、清理数据或存储空间不足都可能让它提前消失。喜欢的图请存进相册。

一个浏览器里的多个头像页共享融合次数。第一份朋友礼物的奖励只发一次，记在创建该头像页的浏览器上。跨设备打开管理链接能恢复管理权，次数仍留在原浏览器。服务器用签名 Cookie 识别浏览器，无法判断是不是同一个人。所有付费模型调用仍受全站预算和请求限制。遇到拥堵可以直接保存试戴图。

## 为什么先调位置，还要把两张图分开发

手指划出的两个端点，刚好能说明帽檐该放在哪里、有多宽、歪几度。[定位](../src/lib/recommend.ts)先用设备支持的检测器或本机小模型找人脸和猫脸。遇到背影、插画、侧脸或满屏的鼻子，划一道比猜头顶可靠。选图阶段读取画面边缘的亮度和颜色，给不同背景推荐一顶。人脸检测不做身份识别。

拿护耳帽举例。试戴时一片护耳碰巧挡住猫眼，模型如果只看贴好帽子的图，就得猜那只眼睛的样子。现在先把脸和帽子分开，模型能同时看到猫的眼睛和完整的护耳，再决定耳片该怎么垂下来。

[浏览器](../src/lib/fusionFrame.ts)准备一张 1024 × 1024 的方形头像和一张 512 × 512 的透明底帽图，用四个数字记录帽檐中心、宽度和倾角。用户确认后，[服务端](../src/server/fusion.ts)校验并清理图片，用[固定指令](../src/server/ai/fusionPrompt.ts)发起一次图像编辑。私人融合使用 OpenAI 图像编辑自带的默认安全检查。编辑请求不附带未裁剪的原文件、名字或留言。旧客户端仍可提交一张戴帽合成图。独立扩图功能保持关闭。

如果安全检查未通过，融合次数不扣。可以直接保存当前试戴图，或换张照片再决定是否融合。换图不会自动提交，也不会替换公开头像。创建公开头像页和送帽子仍有各自的审核。

### 早期的 50 张试片

最早用虚构头像做了 50 次图像编辑，试过猫狗、插画、近景、背影和侧脸。不同轮次换了样例和输入条件，这组试片用来找问题，不能推算成功率。

| 试片 | 改了什么 | 发现 |
| --- | --- | --- |
| 01–08 | 提供两张参考图 | 帽子容易顶出画面 |
| 09–21 | 允许为帽顶补背景 | 近景舒服了，帽子仍有时被挪走 |
| 22–37 | 试小参考图、插画重绘和坐标描述 | 单写数字，没法稳定保住刻意戴歪的小帽子 |
| 38–45 | 只给一张调好的合成图 | 位置更听话，但被裁掉的帽尖很难猜回来 |
| 46–50 | 保留完整的帽型，帽顶出界时给画面留透明边 | 猫狗近景能留出空间。扁平头像偶尔仍会留下毛线质感 |

### 10 组头像，三种戴法

同一组里，A 和 B 用同一张贴帽预览。A 要求保留摆放位置，B 允许重画。C 分开提供头像和完整帽图，位置只作参考。三组都用 `gpt-image-2.6-flare`，1024 × 1024、low，每种组合只生成一次。

雪犬和黑白近照里，C 保留了原来的脸部占比。蜡笔小狗的两片护耳反而是 B 留得更好。首页和试戴间展示的是 C 的[实际成品](assets.md)。想保留精确的帽型和位置，直接保存试戴图即可。

按[模型单价](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare)和返回用量估算，A、B、C 平均每次编辑约 0.0345、0.0343、0.0426 美元。站点按每次双图 0.045 美元、旧版单图 0.040 美元[预留预算](operations.md#spend-ceiling)。这些数字用于部署估算，用户无需付费。

## English

**Try first.** Cropping, colour matching, brim placement and square PNG export run locally. A line over the forehead gives the fitter a centre, width and angle when the on-device detector misses a face or a pet. Make a separate 1080 × 1440 card for the tag, joke and QR code. The avatar itself stays clean.

**Knit.** Submitting a word or picture starts a server job. The same finished artwork may be reused. Each browser gets three personal attempts in a rolling 24 hours and can rewear recent hats for free. Attaching one to a public page is a separate owner action worth zero points.

**Save or blend.** Save the local try-on to keep the exact placement. For a closer match to the portrait's style, choose Full photo, adjust the hat roughly and select AI blend. Only confirmation sends the 1024 × 1024 crop, a separate 512 × 512 transparent hat PNG and a rough brim position, width and angle to OpenAI through the server. The editor receives no uncropped source file, name or messages. The app returns the result to your browser without adding it to a public page or site storage.

**Why two pictures?** An earflap might cover a cat's eye in the preview. Seeing the unobstructed face and the entire hat lets the model redraw the flap around the eye. It can shift or reshape the hat, crop the tip or extend the background a little. Faces, fur, patterns and scenery can change too. Each new private blend uses one image edit with OpenAI's default safety checks. Older clients can still submit a single composed image.

If a safety check blocks the edit, you keep your credit. Save your try-on or choose another photo. Switching photos doesn't submit an edit or change your public avatar. Public pages and gifts still have separate checks.

The hosted site gives one blend per signed browser. The first delivered gift from a friend unlocks one more across all that browser’s pages. A share click, a visit or a personal knit earns nothing. Credits stay with the browser that created the page. A signed cookie identifies a browser. It cannot verify a person’s identity. Network and budget limits also apply.

**Recovery.** Open How to play → My saved blends to view or remove local results. A match on the crop, hat, placement and version reopens without another upload or credit. The [cache](../src/lib/fusionCache.ts) holds up to six images and prunes entries older than seven days on access. Browser settings and eviction can remove them sooner. Download favourites to keep them.

**What we learned from the first 50 edits.** We tried two references (01–08), room for the crown (09–21), smaller references, illustration instructions and numeric placement (22–37). A single composed guide held the pose better (38–45) but could lose a cropped crown. In the last five we added transparent space around close-ups to show the full hat. Flat icons could still gain unwanted yarn detail. The inputs changed between rounds, so these examples cannot establish an accuracy rate.

**Ten three-way comparisons.** We tried each portrait once per method. A held the hat in place on a composite, B let the model redraw it from that same composite, and C supplied the portrait and hat separately with rough placement hints. C kept the dog's nose close to the camera in the snow but lost the earflaps on a crayon drawing. B kept both flaps.

The five home examples and [four comparisons](assets.md) show actual C results. Browsing them costs no credits. With `gpt-image-2.6-flare` at 1024 × 1024 on low, the reported usage and [standard prices](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare) gave average model costs of $0.0345, $0.0343 and $0.0426 respectively. The site [reserves](operations.md#spend-ceiling) $0.045 per two-image edit and $0.040 per legacy edit.

## Local demo

The default local setup keeps blending off. For a simulated run, put just these settings in an untracked `.env.local` in a fresh checkout. Restart `npm run dev`. The mock overlays the hat and changes the colour slightly. You can test consent, saving and credits without provider calls. Use the finished examples to judge the model's rendering.

```dotenv
REPO=memory
AI_PROVIDER=mock
SANTA_ENABLE_FUSION=1
SANTA_FUSION_BASE=1
SANTA_FUSION_BONUS=1
```

[Credits](../src/server/fusionPolicy.ts) · [Admission and moderation](../src/server/fusion.ts) · [Fitting tests](../e2e/fusion.spec.ts) · [Knit tests](../e2e/personal.spec.ts) · [Cost guard](operations.md#spend-ceiling)
