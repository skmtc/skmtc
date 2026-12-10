import { isDeepEqual } from '@/helpers/isDeepEqual.ts'

/** Arguments for {@link parseConst}. */
export type ParseConstArgs<Value> = {
  /** The raw `const` value of the schema */
  value: unknown
  /**
   * The schema's `enum`, as `parseEnum` gave it. `normalizeSchemaShape` sets
   * it to the one value of the `const`, so `parseEnum` has checked that value.
   */
  enums: readonly unknown[] | undefined
  /** Type guard narrowing an acceptable non-null `const` to `Value` */
  check: (item: unknown) => item is Value
}

/**
 * Parses the `const` keyword of an OpenAPI 3.1 or 3.2 schema. The `const` is
 * kept when `parseEnum` kept it as the one member of `enum`, so it follows the
 * rule of an enum member: `null` stays only on a nullable schema.
 *
 * - `undefined` → `undefined` (no `const`)
 * - the `enum` is not the one value of the `const` → `undefined`: `parseEnum`
 *   removed the value and logged `INVALID_ENUM`, or a merge changed the enum
 * - otherwise the value, narrowed by `check`
 *
 * It logs nothing itself: `parseEnum` has logged an invalid value already.
 */
export const parseConst = <Value>({ value, enums, check }: ParseConstArgs<Value>): Value | null | undefined => {
  if (value === undefined || enums === undefined || enums.length !== 1 || !isDeepEqual(enums[0], value)) {
    return undefined
  }

  return value === null || check(value) ? value : undefined
}
