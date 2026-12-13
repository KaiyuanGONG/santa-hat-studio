import { persisted, readStore, rememberOwner, removeStore } from './browserStore';
import { pendingJob, rememberJob } from './pendingJob';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test('a silent storage failure cannot hide a valid newly restored key behind a stale value', () => {
  vi.stubGlobal('localStorage', { getItem: () => 'old', setItem() {}, removeItem() {} });
  expect(rememberOwner('abc2378', 'current')).toBe(false);
  expect(persisted('owner:abc2378', 'current')).toBe(false);
  expect(readStore('owner:abc2378')).toBe('current');
  removeStore('owner:abc2378');
});

test('job receipts are per page and stop being offered after one day', () => {
  vi.useFakeTimers();
  rememberJob('first', 'job-1');
  expect(pendingJob('second')).toBeNull();
  expect(pendingJob('first')).toBe('job-1');
  vi.advanceTimersByTime(86_400_001);
  expect(pendingJob('first')).toBeNull();
  rememberJob('first', null);
});
