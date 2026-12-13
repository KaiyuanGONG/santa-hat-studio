import { readFileSync } from 'node:fs';
import { TEMPLATE_HAT_PNG_BASE64 } from './ai/template-hat';
import { KIT_HATS } from './og-hats';

test('the server template and the six preview sprites match the checked-in source images', () => {
  expect(Buffer.from(TEMPLATE_HAT_PNG_BASE64, 'base64').equals(readFileSync('docs/ai/template-hat.png'))).toBe(true);
  for (const [id, hat] of Object.entries(KIT_HATS)) {
    const file = readFileSync('src/server/og-hats/' + id + '.png');
    expect(Buffer.from(hat.png, 'base64').equals(file), id).toBe(true);
  }
});
