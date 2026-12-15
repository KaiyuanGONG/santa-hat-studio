import { en } from './en';
import { pickLocale, t, type MessageKey } from './index';
import { zhCN } from './zh-CN';
import { PRESETS } from '@/shared/hats/kit';

test('both locales have the same keys and no empty strings', () => { expect(Object.keys(en).sort()).toEqual(Object.keys(zhCN).sort()); for (const v of [...Object.values(en), ...Object.values(zhCN)]) expect(v.trim()).not.toBe(''); });
test('the site describes the avatar and tells owners how to adjust it', () => {
  for (const copy of [zhCN, en]) {
    expect(Object.values(copy).join(' ')).not.toMatch(/毛衣|sweater/i);
    expect(copy['home.sub']).toBe(copy['rail.hint']);
  }
  expect(zhCN['home.sub']).toContain('点头像调位置');
  expect(zhCN['page.manage']).toBe('管理头像页');
});

test('locale choice and interpolation', () => {
  expect(pickLocale('zh-TW,zh;q=0.9,en;q=0.8')).toBe('zh-CN'); expect(pickLocale('fr-FR,fr;q=0.9')).toBe('en'); expect(pickLocale('en-US', 'zh-CN')).toBe('zh-CN');
  expect(t('zh-CN', 'hint.fling', { name: '小满' })).toBe('按住帽子，往上甩到 小满 头上');
});
test('every server error code has a message', () => { for (const c of ['not_found','forbidden','bad_input','bad_image','blocked','tries_exhausted','rate_limited','page_full','moderation_unavailable','internal']) expect(zhCN[`error.${c}` as MessageKey]).toBeTruthy(); });

test('pickLocale edge cases', () => {
  expect(pickLocale(null)).toBe('en');
  expect(pickLocale('')).toBe('en');
  expect(pickLocale('ZH')).toBe('zh-CN');
  expect(pickLocale('en-US,en;q=0.9,zh-CN;q=0.8')).toBe('en');
  expect(pickLocale('zh-CN', 'en')).toBe('en');
  expect(pickLocale('zh-CN', 'klingon')).toBe('zh-CN');
  expect(pickLocale('fr', '')).toBe('en');
});

test('t fills every placeholder, leaves a missing one untouched and works in both locales', () => {
  expect(t('en', 'hint.fling', { name: 'Sam' })).toContain('Sam');
  expect(t('zh-CN', 'hint.fling')).toBe('按住帽子，往上甩到 {name} 头上');
  expect(t('zh-CN', 'page.daysToXmas', { days: 3 })).toBe('距圣诞还有 3 天');
  expect(t('zh-CN', 'page.daysToXmas', { name: 'x' })).toBe('距圣诞还有 {days} 天');
  // @ts-expect-error unknown keys are a type error
  t('en', 'no.such.key');
});

test('key controls in the gift flow', () => {
  expect(zhCN['notFound.title']).toBe('这个页面不存在');
  expect(zhCN['card.headline']).toBe('新帽子织好啦！');
  expect(zhCN['page.give']).toBe('送 TA 一顶');
  expect(zhCN['pick.knit']).toBe('织');
  expect(t('zh-CN', 'sign.send', { name: '小满' })).toBe('送给小满');
  expect(zhCN['sign.name']).toBe('署名（可留空）');
  expect(zhCN['home.nameLabel']).toBe('你的名字');
  expect(zhCN['pick.wordPlaceholder']).toContain('写一个词');
});

test('a message for every stage hint (listed here, not imported from the stage)', () => {
  for (const k of ['hint.view', 'hint.knitting', 'hint.fling', 'hint.miss', 'hint.miss2', 'hint.tooSlow', 'hint.landed', 'hint.unravel']) {
    expect(zhCN[k as MessageKey]).toBeTruthy();
    expect(en[k as MessageKey]).toBeTruthy();
  }
});

test('error.network, hat and origin names for every preset, page metadata', () => {
  expect(zhCN['error.network']).toBeTruthy();
  for (const id of Object.keys(PRESETS)) {
    expect(zhCN[`hat.${id}` as MessageKey]).toBe(PRESETS[id as keyof typeof PRESETS].name);
    expect(zhCN[`from.${id}` as MessageKey]).toBe(PRESETS[id as keyof typeof PRESETS].from);
  }
  expect(t('zh-CN', 'hat.fromWord', { word: '暴富' })).toBe('「暴富」帽');
  expect(t('en', 'meta.title', { name: 'Sam' })).toContain('Sam');
  for (const k of ['hat.fromAvatar', 'meta.homeTitle', 'meta.description', 'home.privacy', 'home.create', 'home.creating', 'home.try', 'home.changeAvatar', 'home.cropHint'] as const) expect(en[k]).toBeTruthy();
});

test('placeholders match between locales', () => {
  const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const k of Object.keys(zhCN) as MessageKey[]) expect(vars(en[k]), k).toBe(vars(zhCN[k]));
});

test('ready-made hats do not claim to come from someone\'s picture', () => {
  expect(zhCN['hat.shiba']).toBe('柴犬帽'); expect(zhCN['from.shiba']).toBe('毛茸茸的耳朵'); expect(en['from.shiba']).toBe('Fluffy ears');
  expect(zhCN['hat.girl']).toBe('波点帽'); expect(en['hat.girl']).toBe('Polka dot hat'); expect(zhCN['from.girl']).toBe('粉色毛球'); expect(en['from.girl']).toBe('Pink pom-pom');
  expect(zhCN['from.gold']).toBe('「暴富」');
  for (const id of Object.keys(PRESETS)) {
    expect(zhCN[`from.${id}` as MessageKey]).not.toMatch(/头像/);
    expect(en[`from.${id}` as MessageKey]).not.toMatch(/picture/i);
  }
});

test('error wording: nobody is blamed, nothing claims to be about pictures only, a lost cookie makes sense', () => {
  expect(en['error.rate_limited']).toMatch(/network/i);
  expect(en['error.rate_limited']).not.toMatch(/\byou\b/i);
  expect(zhCN['error.rate_limited']).toContain('网络');
  expect(zhCN['error.rate_limited']).not.toContain('你');
  expect(en['error.moderation_unavailable']).not.toMatch(/picture/i);
  expect(zhCN['error.moderation_unavailable']).not.toContain('图片');
  expect(en['error.forbidden']).toMatch(/browser/i);
  expect(zhCN['error.forbidden']).toContain('浏览器');
});

test('privacy copy covers public fields and AI processing without promising immediate deletion', () => {
  expect(en['home.privacy']).toMatch(/checks your picture/);
  expect(en['home.privacy']).toMatch(/delete the page/i);
  expect(zhCN['home.privacy']).toContain('拿到链接的人能看到你的头像、名字和收到的礼物');
  expect(zhCN['sign.public']).toContain('署名、留言和织帽的词');
  expect(en['sign.public']).toContain('Anyone with the link');
  expect(zhCN['pick.avatarNote']).toContain('AI');
  expect(zhCN['pick.avatarNote']).not.toMatch(/织完就删|做好就删/);
  expect(en['pick.avatarNote']).not.toContain('deleted');
});

test('t never reads inherited properties as placeholder values', () => {
  expect(t('en', 'hint.fling', Object.create({ name: 'inherited' }) as Record<string, string>)).toBe(en['hint.fling']);
});

test('gift choices explain who receives the hat and what uses a try', () => {
  expect(t('zh-CN', 'pick.title', { name: '小满' })).toBe('给小满送一顶');
  expect(t('zh-CN', 'pick.triesLeft', { n: 2 })).toBe('AI 还能试 2 次');
  expect(zhCN['pick.body']).toContain('1 份礼物');
  expect(zhCN['pick.terms']).toContain('取消也会用掉一次机会');
  expect(zhCN['pick.free']).toContain('不占 AI 次数');
  expect(t('zh-CN', 'pick.presetOdds', { odds: 'N 100%' })).toContain('N 100%');
  expect(t('zh-CN', 'pick.odds', { odds: 'R 60% · SR 28% · SSR 10% · UR 2%' })).toBe('照片款 · R 60% · SR 28% · SSR 10% · UR 2%');
  expect(zhCN['page.cancelKnit']).toBe('取消制作');
  expect(zhCN['card.revealGo']).toBe('去给 TA 戴上');
  expect(t('zh-CN', 'card.revealAgain', { n: 1 })).toBe('重织一顶（AI 还可试 1 次）');
  expect(zhCN['page.seeMine']).toBe('我送的帽');
  expect(t('zh-CN', 'done.tellText', { tier: 'SR', url: 'https://x/p/a' })).toBe('给你织了顶 SR 帽子，看看像不像你？https://x/p/a');
});

test('hints do not promise a fixed wait time', () => {
  expect(zhCN['hint.again']).not.toMatch(/拆/);
  expect(en['hint.again']).not.toMatch(/open/i);
  for (const key of ['hint.opening', 'meta.pageDescription'] as const) {
    expect(zhCN[key]).not.toContain('秒');
    expect(en[key]).not.toContain('seconds');
  }
});

test('the gallery\'s strings, as the product asks for them', () => {
  expect(zhCN['gallery.title']).toBe('展馆');
  expect(zhCN['gallery.self']).toBe('自选款');
  expect(t('zh-CN', 'score.percentile', { pct: 87 })).toBe('积分超过 87% 的头像页');
  expect(t('zh-CN', 'label.stats', { n: 12, score: 283 })).toBe('收到 12 顶 · 283 分');
  expect(t('en', 'label.statsOne', { score: 3 })).toBe('1 hat received · 3 pts');
});

test('owning a page, first-visit guidance and the operator: the agreed wording', () => {
  expect(zhCN['owner.keep']).toContain('我的主页');
  expect(zhCN['owner.keep']).toContain('换手机或清除数据后');
  expect(zhCN['owner.lose']).toContain('修改或删除');
  expect(zhCN['owner.retry']).toBe('网络不太好，再试一次');
  expect(zhCN['owner.copyKey']).toBe('复制管理链接');
  expect(zhCN['owner.copyKey']).not.toBe(zhCN['shareCard.copyLink']);
  expect([zhCN['guide.f1'], zhCN['guide.f2'], zhCN['guide.f3']]).toEqual(['挑个最像 TA 的词，织进帽子里', '往上一甩戴到头上（也能点直接戴上）', '留句话，送给 TA']);
  expect([zhCN['guide.o1'], zhCN['guide.o2']]).toEqual(['点选或拖动旁边的帽子换款', '点头像微调大小，也能试 AI 融合']);
  expect(t('zh-CN', 'hint.visitor', { name: '小满' })).toBe('哪个词最像小满？');
  expect(zhCN['home.back']).toBe('我的主页');
  expect([zhCN['admin.on'], zhCN['admin.chip'], zhCN['admin.tier'], zhCN['admin.testGift']]).toEqual(['站长模式已打开', '站长模式', '指定稀有度', '站长试送']);
});

test('the first seconds and a phone held sideways (spec-2 §10)', () => {
  expect(zhCN['loading.thread']).toBe('穿针引线中…');
  expect(en['loading.thread']).toBeTruthy();
  expect(zhCN['rotate.please']).toBeTruthy();
  expect(en['rotate.please']).toBeTruthy();
  expect(en['page.share']).toBe('Share with friends');
});

test('English counts use the singular only for one and never alter user text', () => {
  for (const n of [0, 1, 2]) {
    const suffix = n === 1 ? '' : 's';
    expect(t('en', 'label.stats', { n, score: n })).toBe(`${n} hat${suffix} received · ${n} pt${suffix}`);
    expect(t('en', 'page.daysToXmas', { days: n })).toBe(`${n} day${suffix} to Christmas`);
    expect(t('en', 'pick.triesLeft', { n })).toBe(`${n} AI ${n === 1 ? 'try' : 'tries'} left`);
    expect(t('en', 'gallery.gifts', { n })).toBe(`${n} gift${suffix}`);
    expect(t('en', 'gallery.wearHint', { n })).toContain(`${n} hat${suffix}`);
  }
  expect(t('en', 'page.wants', { name: '1 friends', n: 1 })).toBe('1 friends wants a Christmas hat');
  expect(t('en', 'meta.pageDescription', { n: 1 })).toContain('1 friend so far');
  expect(t('en', 'label.statsOne', { score: 1 })).toBe('1 hat received · 1 pt');
});
