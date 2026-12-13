import { createHmac } from 'node:crypto';
import { pickRarity, type Rarity, type RaritySource } from '@/shared/rarity';
import { env } from './env';

/**
 * A device keeps its tier for the same normalized source across pages. Other devices draw independently,
 * including on cache hits. JSON preserves the boundaries even when the word contains separators or quotes.
 */
export function rollRarity(source: RaritySource, sourceHash: string, device: string): Rarity {
  const input = JSON.stringify([source, sourceHash, device]);
  const mac = createHmac('sha256', env.deviceSecret).update('rarity:v2:' + input).digest();
  return pickRarity(source, mac.readUIntBE(0, 6) / 2 ** 48);
}
