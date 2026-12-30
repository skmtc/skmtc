import { DEFAULT_VARIANT, toWrongVariantNames, variantNameRule } from '@/types/Variant.ts'

type ToVariantListArgs = {
  /**
   * The enrichment block at `[generatorId][path][method]`. Typed as `unknown`
   * because `readEnrichment` returns `unknown` and the engine
   * doesn't pre-validate this branch.
   */
  opEnrichments: unknown
  generatorId: string
  /**
   * Human-readable identifier for the operation used in the
   * missing-`main` error message — e.g. `'PATCH /v2/quotes/{id}'`.
   */
  operationLabel: string
}

/**
 * Enumerate the operation variants the engine should fan out over.
 *
 * - No enrichment block → `['main']` (consumer skipped this generator
 *   entirely, or wrote no per-operation overrides).
 * - Non-object enrichment block → `['main']` (defensive — Valibot at
 *   parse time will catch this once the per-variant wrap lands).
 * - Empty-object enrichment block → `['main']` (no consumer-named
 *   variants, fall back to default).
 * - Object enrichment block with keys → its keys, in JSON-insertion
 *   order. `'main'` must be among them or we throw — silent
 *   zero-output downstream is the worse failure mode. Each key must be a
 *   variant name ({@link variantNameRegex}) or we throw: a name goes into
 *   identifiers and file names through `withVariant`.
 */
export const toVariantList = ({
  opEnrichments,
  generatorId,
  operationLabel
}: ToVariantListArgs): string[] => {
  if (opEnrichments === null || opEnrichments === undefined) {
    return [DEFAULT_VARIANT]
  }

  if (typeof opEnrichments !== 'object' || Array.isArray(opEnrichments)) {
    return [DEFAULT_VARIANT]
  }

  const keys = Object.keys(opEnrichments)

  if (keys.length === 0) {
    return [DEFAULT_VARIANT]
  }

  if (!keys.includes(DEFAULT_VARIANT)) {
    throw new Error(
      `[${generatorId}] Enrichments for '${operationLabel}' must include a ` +
        `'${DEFAULT_VARIANT}' variant. Found variants: ${keys.join(', ')}.`
    )
  }

  const wrong = toWrongVariantNames(keys)

  if (wrong.length > 0) {
    throw new Error(
      `[${generatorId}] Enrichments for '${operationLabel}' have a variant name that is not valid: ` +
        `${wrong.join(', ')}. ${variantNameRule}`
    )
  }

  return keys
}
