import { afterEach, expect, test, vi } from 'vitest';
import { canvasToJpeg, decodeImage, downscaleImage, takePhoto, workingCopy } from './image';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('cancelling and repeatedly choosing the same file leave the native input empty', () => {
  const file = new File(['jpeg'], 'same.jpg', { type: 'image/jpeg' });
  const input = { files: [], value: '' } as unknown as HTMLInputElement;
  for (const next of [undefined, file, file, undefined, file]) {
    Object.assign(input, { files: next ? [next] : [], value: next?.name ?? '' });
    expect(takePhoto(input)).toBe(next);
    expect(input.value).toBe('');
  }
});

test('an overdue bitmap is closed when it arrives and the next picture can be read', async () => {
  vi.useFakeTimers();
  const close = vi.fn();
  const bitmap = { width: 4000, height: 3000, close };
  let finish!: (value: typeof bitmap) => void;
  vi.stubGlobal('createImageBitmap', vi.fn()
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(bitmap));
  const expired = expect(decodeImage(new Blob())).rejects.toMatchObject({ code: 'bad_image' });
  await vi.advanceTimersByTimeAsync(15_000);
  await expired;
  finish(bitmap);
  await vi.advanceTimersByTimeAsync(0);
  expect(close).toHaveBeenCalledTimes(1);
  const next = await decodeImage(new Blob());
  expect(next.w).toBe(4000);
  next.close();
  expect(close).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

test('a stalled image fallback revokes the object URL and releases the source', async () => {
  vi.useFakeTimers();
  const release = vi.fn();
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  vi.stubGlobal('document', {});
  vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('unsupported')));
  vi.stubGlobal('Image', class {
    removeAttribute = release;
    decode = () => new Promise(() => {});
  });
  const expired = expect(decodeImage(new Blob())).rejects.toMatchObject({ code: 'bad_image' });
  await vi.advanceTimersByTimeAsync(15_000);
  await expired;
  expect(release).toHaveBeenCalledWith('src');
  expect(revoke).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test('JPEG timeout frees upload resources. A new crop owns only its scaled canvas', async () => {
  vi.useFakeTimers();
  const close = vi.fn();
  const canvas = {
    width: 0, height: 0, toBlob: vi.fn(),
    getContext: () => ({ fillRect: vi.fn(), drawImage: vi.fn() }),
  };
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 4000, height: 3000, close }));
  vi.stubGlobal('document', { createElement: () => canvas });
  const expired = expect(downscaleImage(new Blob())).rejects.toMatchObject({ code: 'bad_image' });
  await vi.advanceTimersByTimeAsync(15_000);
  await expired;
  expect(close).toHaveBeenCalledOnce();
  expect(canvas.width).toBe(0);
  const copy = await workingCopy(new Blob());
  expect(copy).toMatchObject({ w: 2048, h: 1536 });
  expect(close).toHaveBeenCalledTimes(2);
  copy.close();
  expect(canvas.height).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

test('a missing JPEG and a thrown encoder error both report bad_image, then retry succeeds', async () => {
  const encoded = new Blob(['jpeg']);
  const canvas = { toBlob: vi.fn().mockImplementationOnce(cb => cb(null))
    .mockImplementationOnce(() => { throw new Error('busy'); }).mockImplementationOnce(cb => cb(encoded)) } as unknown as HTMLCanvasElement;
  await expect(canvasToJpeg(canvas)).rejects.toMatchObject({ code: 'bad_image' });
  await expect(canvasToJpeg(canvas)).rejects.toMatchObject({ code: 'bad_image' });
  await expect(canvasToJpeg(canvas)).resolves.toBe(encoded);
});
