function cloneUnknown(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if (seen.has(value)) {
    return seen.get(value);
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value) {
      copy.push(cloneUnknown(item, seen));
    }
    return copy;
  }
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  for (const [key, entry] of Object.entries(value)) {
    copy[key] = cloneUnknown(entry, seen);
  }
  return copy;
}

export function cloneValue<T>(value: T): T {
  return cloneUnknown(value, new WeakMap()) as T;
}

export function hasOwnKey<T extends object>(
  record: T,
  key: PropertyKey,
): boolean {
  return Object.hasOwn(record, key);
}

export function getOwnValue<TValue>(
  record: Record<string, TValue>,
  key: string,
): TValue | undefined {
  return hasOwnKey(record, key) ? record[key] : undefined;
}

export function cleanZero(value: number): number {
  return value === 0 ? 0 : value;
}

export function sanitizePositive(
  value: number | undefined,
  fallback: number,
): number {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

export function sanitizeNonNegative(
  value: number | undefined,
  fallback: number,
): number {
  return value !== undefined && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}
