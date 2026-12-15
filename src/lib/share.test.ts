import { afterEach, expect, test, vi } from 'vitest';
import { sendLink } from './share';

const page = 'https://hat.example/p/demo';
const invite = '用一个词形容我，给我织顶帽子。';

afterEach(() => { vi.unstubAllGlobals(); });

test('native sharing keeps the invitation separate from the URL and omits it for a gallery', async () => {
  const share = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { share });
  expect(await sendLink(page, 'Sam', invite)).toBe('shared');
  expect(await sendLink(page, 'Gallery')).toBe('shared');
  expect(share.mock.calls).toEqual([[{ title: 'Sam', url: page, text: invite }], [{ title: 'Gallery', url: page }]]);
});

test('a failed share preserves the whole invitation on the clipboard, but a cancellation copies nothing', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const share = vi.fn().mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError')).mockRejectedValueOnce(new Error('Unavailable'));
  vi.stubGlobal('navigator', { share, clipboard: { writeText } });
  expect(await sendLink(page, 'Sam', invite)).toBe('cancelled');
  expect(writeText).not.toHaveBeenCalled();
  expect(await sendLink(page, 'Sam', invite)).toBe('copied');
  expect(writeText.mock.calls).toEqual([[invite + '\n' + page]]);
});

test('a browser without native sharing or clipboard access signals manual copying', async () => {
  vi.stubGlobal('navigator', {});
  expect(await sendLink(page, 'Sam', invite)).toBe('failed');
});
