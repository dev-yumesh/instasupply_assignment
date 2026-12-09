import * as SecureStore from "expo-secure-store";

/**
 * Session storage for supabase-js backed by the Keychain / Android Keystore.
 * SecureStore values are limited to ~2 KB, so long values are split into chunks.
 */
const CHUNK = 1800;
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK, // readable by background location updates
};

const key = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, "_");

export const secureStorage = {
  async getItem(name: string): Promise<string | null> {
    const base = key(name);
    const count = await SecureStore.getItemAsync(`${base}.n`, options);
    if (count == null) return null;
    const parts: string[] = [];
    for (let i = 0; i < Number(count); i++) {
      const part = await SecureStore.getItemAsync(`${base}.${i}`, options);
      if (part == null) return null;
      parts.push(part);
    }
    return parts.join("");
  },

  async setItem(name: string, value: string): Promise<void> {
    const base = key(name);
    const old = Number((await SecureStore.getItemAsync(`${base}.n`, options)) ?? 0);
    const chunks = Math.ceil(value.length / CHUNK) || 1;
    for (let i = 0; i < chunks; i++) {
      await SecureStore.setItemAsync(`${base}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK), options);
    }
    for (let i = chunks; i < old; i++) await SecureStore.deleteItemAsync(`${base}.${i}`, options);
    await SecureStore.setItemAsync(`${base}.n`, String(chunks), options);
  },

  async removeItem(name: string): Promise<void> {
    const base = key(name);
    const count = Number((await SecureStore.getItemAsync(`${base}.n`, options)) ?? 0);
    for (let i = 0; i < count; i++) await SecureStore.deleteItemAsync(`${base}.${i}`, options);
    await SecureStore.deleteItemAsync(`${base}.n`, options);
  },
};

/** Small non-session values (e.g. active delivery id for the background task). */
export const kv = {
  get: (k: string) => SecureStore.getItemAsync(key(k), options),
  set: (k: string, v: string) => SecureStore.setItemAsync(key(k), v, options),
  remove: (k: string) => SecureStore.deleteItemAsync(key(k), options),
};
