import { DOCK_RESERVE, dropLands, nextFlow, onAnyTap, padLine, planWear } from './stage';

test('flow transitions', () => {
  expect(nextFlow('view', 'offer')).toBe('aim'); expect(nextFlow('aim', 'land')).toBe('landed'); expect(nextFlow('aim', 'cancel')).toBe('view');
  expect(nextFlow('landed', 'offer')).toBe('aim'); expect(nextFlow('aim', 'setPage')).toBe('view'); expect(nextFlow('view', 'land')).toBe('view');
});

test('a hat let go near the target lands: 0.55 of the larger of slot and held hat, or inside the old box', () => {
  const fresh = { x: 200, y: 400, w: 126 }, held = 142;   // held hat bigger than the slot: radius 0.55 * 142 = 78.1
  expect(dropLands({ x: 200, y: 400 }, fresh, held)).toBe(true);
  expect(dropLands({ x: 200 + 0.52 * 126, y: 400 }, fresh, held)).toBe(true);
  expect(dropLands({ x: 200, y: 400 + 78 }, fresh, held)).toBe(true);
  expect(dropLands({ x: 200, y: 400 + 79 }, fresh, held)).toBe(false);

  /* a page wearing two or three hats: the next slot is only 74 px wide, the hat in the hand still 142 px */
  const stacked = { x: 200, y: 300, w: 74 };
  for (const [dx, dy] of [[0, 60], [60, 0], [50, 40], [0, -60]]) expect(dropLands({ x: 200 + dx, y: 300 + dy }, stacked, held)).toBe(true);   // the reproduced snap-backs
  expect(dropLands({ x: 200, y: 300 + 0.6 * 142 }, stacked, held)).toBe(false);   // far below: back to the pad
  expect(dropLands({ x: 200 + 70, y: 300 - 70 }, stacked, held)).toBe(false);

  /* the old box's corners still land, e.g. a drop down and to the side at (0.45w, 0.45w) */
  const big = { x: 200, y: 400, w: 150 };
  expect(dropLands({ x: 200 + 0.45 * 150, y: 400 + 0.45 * 150 }, big, 100)).toBe(true);
  expect(dropLands({ x: 200 + 0.49 * 150, y: 400 - 0.54 * 150 }, big, 100)).toBe(true);
  expect(dropLands({ x: 200 + 0.51 * 150, y: 400 + 0.54 * 150 }, big, 100)).toBe(false);
});

test('the pad keeps the gift box (to its shadow, 73 px below the line) above the dock, and stays low when there is room', () => {
  expect(padLine(844, 844 - 40)).toBe(844 - 150);                 // a short dock: the usual place
  for (const [H, dock] of [[844, 740], [667, 579], [640, 552], [640, 533]]) {
    const y = padLine(H, dock);
    expect(y + 73).toBeLessThan(dock);
    expect(y).toBeLessThanOrEqual(H - 150);
  }
  expect(padLine(844, 844 - DOCK_RESERVE)).toBe(844 - DOCK_RESERVE - 78);
});

test('planWear: hats no longer worn leave, kept ones keep their place in the new order, new ones come in', () => {
  expect(planWear(['a', 'b', 'c'], ['b', 'c', 'd'])).toEqual({ gone: ['a'], order: [1, 2, null] });
  expect(planWear(['a', 'b', 'c'], ['a', 'c'])).toEqual({ gone: ['b'], order: [0, 2] });
  expect(planWear(['a', 'b'], [])).toEqual({ gone: ['a', 'b'], order: [] });
  expect(planWear([], ['x', 'y'])).toEqual({ gone: [], order: [null, null] });
  expect(planWear(['a', 'b'], ['b', 'a'])).toEqual({ gone: [], order: [1, 0] });       // a new order re-stacks the same hats
  expect(planWear(['a'], ['a', 'a', 'b'])).toEqual({ gone: [], order: [0, null] });    // a repeated id is worn once
  expect(planWear(['a', 'b'], ['a', 'b'])).toEqual({ gone: [], order: [0, 1] });       // the same list again changes nothing
});

test('onAnyTap: a pointerup or click calls back (a pointerdown does not); the undo stops it', () => {
  const doc = new EventTarget(), order: string[] = [];
  const off = onAnyTap(doc, () => order.push('tap'));
  doc.addEventListener('click', () => order.push('page'));
  doc.dispatchEvent(new Event('pointerup')); doc.dispatchEvent(new Event('click')); doc.dispatchEvent(new Event('pointerdown'));
  expect(order).toEqual(['tap', 'tap', 'page']);
  off();
  doc.dispatchEvent(new Event('pointerup')); doc.dispatchEvent(new Event('click'));
  expect(order).toEqual(['tap', 'tap', 'page', 'page']);
});
