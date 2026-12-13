import { renderToStaticMarkup } from 'react-dom/server';
import { starterGift, STYLES } from '@/shared/display';
import { derive } from '@/shared/palette';
import type { PublicPage } from '@/shared/types';
import GallerySheet, { type GallerySheetProps } from './GallerySheet';

const starter = { ...starterGift('classic'), id: 'my-hat' };
const gift = { ...starterGift('cat'), self: false, id: 'their-hat', giverName: '小满' };
const page: PublicPage = {
  slug: 'example', name: '小鹿', avatarUrl: '/avatar.png',
  palette: derive('#246650', '#a42e1e'), anchor: { x: 0.5, y: 0.4, w: 0.5, tilt: 0, corner: false },
  score: 1, percentile: null, giftCount: 1, gifts: [starter, gift], worn: [starter.id],
  display: { main: starter.id, starter: 'night', featured: [gift.id], fit: null },
  viewer: { admin: false, gave: null, triesLeft: 3 },
};

function render(props: Partial<GallerySheetProps> = {}) {
  const noop = () => {};
  return renderToStaticMarkup(<GallerySheet page={page} open owner onOpen={noop} onClose={noop}
    onStyle={noop} onPin={noop} onToggle={noop} {...props} />);
}

test('starter styles change one hat, preserving the original gift grid, pin and score', () => {
  const html = render();
  const options = [...html.matchAll(/data-starter-style="([^"]+)"/g)].map(match => match[1]);
  expect(options).toEqual(STYLES);
  expect(html).toContain('data-starter-style="night" aria-pressed="true"');
  expect(html).toContain('class="gal-pin" aria-pressed="true"');
  expect(html.match(/class="gal-cell[ "]/g)).toHaveLength(2);
  expect(html).toContain('朋友送 1 顶 · 自选 1 顶');
  expect(html).toContain('class="gal-score"><b>1 分');
});

test('a worn gift leaves all starter styles unselected even when a previous style is remembered', () => {
  const html = render({ page: { ...page, display: { main: gift.id, starter: 'night', featured: [], fit: null } } });
  expect(html).toContain('data-starter-style="night" aria-pressed="false"');
  expect(html).not.toMatch(/data-starter-style="[^"]+" aria-pressed="true"/);
});

test('visitors and galleries without an editable starter never get the style picker', () => {
  expect(render({ owner: false })).not.toContain('data-starter-style');
  expect(render({ onStyle: undefined })).not.toContain('data-starter-style');
  expect(render({ page: { ...page, gifts: [gift] } })).not.toContain('data-starter-style');
});
