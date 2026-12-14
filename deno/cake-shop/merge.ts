export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** `base` with each key of `additions` put in: objects merge, arrays get the new items, other values are replaced. */
export const merge = (base: unknown, additions: unknown): unknown => {
  if (Array.isArray(base) && Array.isArray(additions)) {
    return [...base, ...additions]
  }

  if (!isRecord(base) || !isRecord(additions)) {
    return additions
  }

  const merged = Object.entries(additions).map(([key, value]) => [
    key,
    key in base ? merge(base[key], value) : value
  ])

  return { ...base, ...Object.fromEntries(merged) }
}
