export interface StoredObject {
  bytes: Uint8Array;
  contentType: string;
}

/** Byte store behind the `/img` route. Accepts any key; only the route decides what is public. */
export interface Storage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  /** Removes the object; a missing key is not an error. */
  delete(key: string): Promise<void>;
}
