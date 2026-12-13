import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../env';
import { timedFetch } from '../timedFetch';
import type { Storage } from './types';

const BUCKET = 'santa';
/** Uploads and downloads carry image bytes: a longer limit than the database calls. */
const STORAGE_TIMEOUT_MS = 15_000;

export function makeSupabaseStorage(): Storage {
  let client: SupabaseClient | undefined;
  const bucket = () => {
    client ??= createClient(env.supabaseUrl, env.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: timedFetch(STORAGE_TIMEOUT_MS) },
    });
    return client.storage.from(BUCKET);
  };

  return {
    async put(key, bytes, contentType) {
      const { error } = await bucket().upload(key, bytes, { contentType, upsert: true });
      if (error) throw error;
    },
    async get(key) {
      const { data, error } = await bucket().download(key);
      if (error) {
        // supabase-js reports a missing object as a 400/404 StorageApiError.
        const status = (error as { status?: number; statusCode?: string | number }).status
          ?? Number((error as { statusCode?: string | number }).statusCode);
        if (status === 400 || status === 404) return null;
        throw error;
      }
      return { bytes: new Uint8Array(await data.arrayBuffer()), contentType: data.type || 'application/octet-stream' };
    },
    async delete(key) {
      // remove() answers a missing key with an empty list, not an error.
      const { error } = await bucket().remove([key]);
      if (error) throw error;
    },
  };
}
