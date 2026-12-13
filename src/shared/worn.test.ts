import { pushedOff, wearOnTop } from './worn';

test('wearOnTop puts the hat on top, once, and the bottom ones leave past three', () => {
  expect(wearOnTop([], 'n')).toEqual(['n']);
  expect(wearOnTop(['a'], 'n')).toEqual(['a', 'n']);
  expect(wearOnTop(['a', 'b', 'c'], 'n')).toEqual(['b', 'c', 'n']);
  expect(wearOnTop(['a', 'b', 'c'], 'a')).toEqual(['b', 'c', 'a']);
});
test('pushedOff names the hats that leave the head', () => {
  expect(pushedOff(['a', 'b', 'c'], 'n')).toEqual(['a']);
  expect(pushedOff(['a', 'b'], 'n')).toEqual([]);
  expect(pushedOff(['a', 'b', 'c'], 'c')).toEqual([]);
});
