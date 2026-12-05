/**
 * Bounded LRU cache for rendered Path2D / ImageBitmap objects so large or
 * long-running sessions stay within predictable memory limits on mobile browsers.
 */
export class BoundedLRUCache<K, V> {
  private readonly map = new Map<K, V>();
  private readonly maxEntries: number;
  private readonly onEvict?: (value: V, key: K) => void;

  constructor(maxEntries = 600, onEvict?: (value: V, key: K) => void) {
    this.maxEntries = maxEntries;
    this.onEvict = onEvict;
  }

  get(key: K): V | undefined {
    const val = this.map.get(key);
    if (val === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldest = this.map.entries().next().value;
      if (oldest !== undefined) {
        this.map.delete(oldest[0]);
        this.onEvict?.(oldest[1], oldest[0]);
      }
    }
    this.map.set(key, value);
  }

  clear(): void {
    if (this.onEvict) {
      for (const [k, v] of this.map.entries()) {
        this.onEvict(v, k);
      }
    }
    this.map.clear();
  }
}

const cacheClearListeners = new Set<() => void>();

export function registerEngineCacheClear(clearFn: () => void): void {
  cacheClearListeners.add(clearFn);
}

/** Explicitly clears all engine render caches when switching or closing boards. */
export function clearAllEngineCaches(): void {
  for (const clearFn of cacheClearListeners) {
    clearFn();
  }
}
