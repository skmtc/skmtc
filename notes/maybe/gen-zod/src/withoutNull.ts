/**
 * The members of an enum other than JSON `null`.
 *
 * `nullable` decides whether a value can be null, and `applyModifiers` adds
 * `.nullable()` for it. So an enum list leaves `null` out: written as a
 * member, it renders as the string `"null"` in `z.enum`. The string `"null"`
 * is a member like any other string, and stays.
 */
export const withoutNull = <T>(enums: readonly (T | null)[]): T[] =>
  enums.filter((value): value is T => value !== null);
