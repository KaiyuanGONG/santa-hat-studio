# 给头像过冬 · 1.3

[中文首页](../README.md) · [English](#english) · [Deployment](deploy-notes.md)

## 先试，再决定要不要发出去

| 这一步 | 图去了哪里 | 次数怎么算 |
| --- | --- | --- |
| 选照片、换一排、划帽檐、直接保存 | 浏览器在本地裁切、推荐和合成。方形头像上没有标签或二维码 | 试戴、调整和保存不限次 |
| 给自己织 | 点「织好试戴」才提交灵感。服务器保存制帽结果，重复设计可以复用。在自己的头像页展示还要单独选择 | 同一浏览器滚动 24 小时 3 次。重戴最近的成品不占次数 |
| 免费融合 | 在试戴间选「原图满版」，确认后上传一张戴帽合成图给服务端，由 OpenAI 审核和编辑。单独的原文件、姓名和留言不会随编辑请求发送 | 正式站每个浏览器 1 次。第一位朋友送到一顶帽子，再得 1 次 |
| 做晒帽卡 | 浏览器另画一张 1080 × 1440 的图片，附帽名、词条、等级或试戴标记和二维码。站点不代发 | 免费。首页卡片指向站点，头像页卡片指向公开邀请 |
| 创建头像页 | 确认创建后上传头像和名字。知道链接的人能看见页面和礼物。管理链接要自己收好 | 自己织的帽子不加分，点分享、访问和站长试送都不会解锁融合 |

在「怎么玩 → 查看本机融合成品」里可以找回或移除成品。网站不会把融合图写进头像页或自己的对象存储。浏览器按合成图和版本查找匹配结果，最多保留 6 张。访问缓存时清理超过 7 天的记录。无痕窗口、清理数据或存储空间不足都可能让它提前消失。喜欢的图请存进相册。

次数跟创建页面的浏览器走。跨设备恢复管理权不会搬走另一个浏览器的次数。服务器用签名 Cookie 识别浏览器，无法判断是不是同一个人。所有付费模型调用仍受全站预算和请求限制。遇到拥堵可以直接保存试戴图。

## 为什么让人先划一道

手指划出的两个端点，刚好能说明帽檐该放在哪里、有多宽、歪几度。[定位](../src/lib/recommend.ts)先用设备支持的检测器或本机小模型找人脸和猫脸。遇到背影、插画、侧脸或满屏的鼻子，划一道比猜头顶可靠。选图阶段读取画面边缘的亮度和颜色，给不同背景推荐一顶。人脸检测不做身份识别。

我们用虚构头像做了 50 次图像编辑。用到猫狗、插画、近景、背影和侧脸。不同轮次换了样例和输入条件，这组试片用来找问题，不能用来推算成功率。

| 试片 | 改了什么 | 发现 |
| --- | --- | --- |
| 01–08 | 提供两张参考图 | 帽子容易顶出画面 |
| 09–21 | 允许为帽顶补背景 | 近景舒服了，帽子仍有时被挪走 |
| 22–37 | 试小参考图、插画重绘和坐标描述 | 单写数字，没法稳定保住刻意戴歪的小帽子 |
| 38–45 | 只给一张调好的合成图 | 位置更听话，但被裁掉的帽尖很难猜回来 |
| 46–50 | 保留完整的帽型，帽顶出界时给画面留透明边 | 猫狗近景能留出空间。扁平头像偶尔仍会留下毛线质感 |

最终用[这一张图](../src/lib/fusionFrame.ts)和[固定指令](../src/server/ai/fusionPrompt.ts)编辑。用户调过的位置、大小和角度是视觉参考，模型仍可能改动五官、毛色、纹样和背景。想保留原始像素就选「直接保存」。自动补边只属于确认后的这次融合，旧的独立扩图功能保持关闭。

## English

**Try first.** Cropping, colour matching, brim placement and square PNG export run locally. A line over the forehead gives the fitter a centre, width and angle when the on-device detector misses a face or a pet. Make a separate 1080 × 1440 card for the tag, joke and QR code. The avatar itself stays clean.

**Knit.** Submitting a word or picture starts a server job. The same finished artwork may be reused. Each browser gets three personal attempts in a rolling 24 hours and can rewear recent hats for free. Attaching one to a public page is a separate owner action worth zero points.

**Blend.** Use Full photo, adjust the hat and confirm to send one composed PNG for moderation and editing by OpenAI. The edit request omits the separate original, name and messages. The app returns the result to your browser without adding it to a public page or object storage. AI may change faces, fur or patterns. Save the regular try-on to keep the original details.

The hosted site gives one blend per signed browser. The first delivered gift from a friend unlocks one more across all that browser’s pages. A share click, a visit or a personal knit earns nothing. Credits stay with the browser that created the page. A signed cookie identifies a browser. It cannot verify a person’s identity. Network and budget limits also apply.

**Recovery.** Open How to play → My saved blends to view or remove local results. Exact matches can reopen without spending another credit. The [cache](../src/lib/fusionCache.ts) holds up to six images and prunes entries older than seven days on access. Browser settings and eviction can remove them sooner.

**What we learned from 50 edits.** We tried two references (01–08), room for the crown (09–21), smaller references, illustration instructions and numeric placement (22–37). A single composed guide held the pose better (38–45) but could lose a cropped crown. In the last five we added transparent space around close-ups to show the full hat. Flat icons can still gain unwanted yarn detail. The inputs changed between rounds, so these examples cannot establish an accuracy rate.

## Local demo

The default local setup keeps blending off. For a simulated run, put just these settings in an untracked `.env.local` in a fresh checkout. Restart `npm run dev`. The mock changes the colour slightly so the entire consent, saving and credit flow can be tested without provider calls.

```dotenv
REPO=memory
AI_PROVIDER=mock
SANTA_ENABLE_FUSION=1
SANTA_FUSION_BASE=1
SANTA_FUSION_BONUS=1
```

[Credits](../src/server/fusionPolicy.ts) · [Admission and moderation](../src/server/fusion.ts) · [Fitting tests](../e2e/fusion.spec.ts) · [Knit tests](../e2e/personal.spec.ts) · [Cost guard](operations.md#spend-ceiling)
