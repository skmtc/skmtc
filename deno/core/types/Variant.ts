/**
 * @fileoverview Operation Variant axis for SKMTC Core
 *
 * A **variant** is a named axis below `[path][method]` inside
 * `skmtc.config.json#settings.enrichments`. It lets a single operation produce
 * N Definitions instead of one — e.g. a single broad `PATCH` endpoint
 * driving several section-edit forms, each scoped to a subset of fields.
 *
 * The engine reads variant names off `Object.keys` of the per-operation
 * enrichment block. The variant name `'main'` is the canonical default
 * and is guaranteed to be present:
 *
 * - When a consumer's `skmtc.config.json` writes no enrichments at all for a
 *   `(generatorId, path, method)`, the engine still dispatches once with
 *   `variant: 'main'` and `enrichments: undefined`.
 * - When a consumer's `skmtc.config.json` writes any variants for a
 *   `(generatorId, path, method)`, `'main'` must be among them: the
 *   engine throws at runtime.
 *
 * Variant names are lowercase kebab-case (`'main'`, `'customer'`,
 * `'line-items'`). The engine throws for a key of another form, and the
 * JSON Schema of the config has the regex below as the pattern of the
 * keys. Runtime comparisons are case-sensitive.
 *
 * @module Variant
 */

/**
 * The canonical default variant name. Every operation that any
 * variants-aware generator processes is guaranteed to have a `'main'`
 * variant — the engine fills it in when no enrichments exist, and the
 * Valibot wrapping at the per-(path, method) level enforces its
 * presence when other variants are declared.
 *
 * Use the literal string `'main'` in generator code; this constant
 * exists primarily for the engine boundary and for documentation
 * cross-references.
 */
export const DEFAULT_VARIANT = 'main' as const

/**
 * A named variant of an operation. Lowercase kebab-case at the
 * convention level; case-sensitive at runtime.
 *
 * Branded later if useful — kept as a plain string alias today so that
 * literal-typed callers (`variant: 'main'`) interoperate cleanly with
 * dynamic enumeration (`Object.keys(opEnrichments)`).
 */
export type Variant = string

/**
 * The form of a variant name.
 *
 * Allows: lowercase ASCII letter or digit segments joined by single
 * hyphens, with a letter in the first segment. Examples that match:
 * `main`, `customer`, `line-items`, `customer-data-v2`, `2fa-enable`.
 *
 * Rejects: uppercase (`Customer`), leading/trailing hyphen (`-foo`,
 * `foo-`), double hyphens (`line--items`), other separators (`foo_bar`),
 * and a first segment of digits only (`2`): `Object.keys` puts such a key
 * before `main`, and `withVariant` would make the name of a counter from it.
 *
 * The uppercase ban removes the usual collision in `withVariant`: if both
 * `lineItems` and `line-items` were permitted, both would suffix to
 * `LineItems`. One collision stays: a segment that starts with a digit has
 * no capital, so `line-2` and `line2` both give `Line2`. Two such variants
 * of one subject then claim one name, which the engine reports as it does
 * any two definitions with one name.
 */
export const variantNameRegex: RegExp = /^[a-z0-9]*[a-z][a-z0-9]*(-[a-z0-9]+)*$/

/** What a variant name is, for the message of a name that is not one. */
export const variantNameRule: string =
  "A variant name has lower-case letters and digits, in words with one '-' between them, such as 'line-items'. Its first word has a letter."

/** The names that are not variant names. */
export const toWrongVariantNames = (names: string[]): string[] => {
  return names.filter(name => !variantNameRegex.test(name))
}
