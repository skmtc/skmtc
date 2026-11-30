/**
 * @fileoverview The enrichment consumption audit.
 *
 * The engine already performs every enrichment lookup during the generate
 * walk — the dispatch loops read each `[generatorId][...subject]` block to
 * enumerate variants, the projection statics read each subject leaf and
 * the run-constant scopes, and the Drivers read peer blocks for the
 * variant guard. `EnrichmentAudit` records those lookups (every read is
 * routed through `GenerateContext.readEnrichment`, the single choke
 * point) and, post-walk, diffs them against the paths actually present in
 * `settings.enrichments`. A configured path no lookup touched is dead
 * config — a typo'd generator id / path / method / model name, or an
 * entry orphaned by spec evolution — and becomes an
 * `UNCONSUMED_ENRICHMENT` warning on the manifest.
 *
 * Consumption is recorded prefix-closed: consuming
 * `[id, '/pets', 'post', 'main']` also marks `[id, '/pets', 'post']`,
 * `[id, '/pets']`, and `[id]`. The present-path enumeration walks each
 * generator's slice to the block depth its entry type dictates (model:
 * `[refName]`; operation / webhook: two segments), so the diff
 * compares like with like. Reserved keys (`_generator`, `_stack`) are
 * engine-owned constants and never flagged.
 *
 * Everything here is warn-level and fail-open — the audit can only add
 * warnings to the manifest, never change generation output.
 *
 * @module EnrichmentAudit
 */

import {
  GENERATOR_ENRICHMENT_KEY,
  STACK_ENRICHMENT_KEY,
  isReservedEnrichmentKey,
  type GeneratorEnrichments
} from '@/types/Enrichments.ts'
import { formatEnrichmentPath, type EnrichmentWarning } from '@/enrichments/EnrichmentWarning.ts'
import { nearestKey } from '@/helpers/nearestKey.ts'

/**
 * The slice of a generator entry the audit needs: its id and the entry
 * type that dictates its enrichment routing depth.
 */
export type AuditGenerator = {
  readonly id: string
  readonly type: 'oasOperation' | 'model' | 'webhook'
}

type FinalizeArgs = {
  /** The consumer's `skmtc.config.json#settings.enrichments` record. */
  enrichments: GeneratorEnrichments | undefined
  /** The generators configured for this run. */
  generators: readonly AuditGenerator[]
  /**
   * Generator ids the consumer skipped wholesale (string entries in
   * `settings.skip`). Their slices are reported as info, not warnings —
   * a temporary skip is legitimate, not dead config. Another generator
   * can insert the definitions of a skipped one, and those inserts read
   * its slice, so the audit reports only the entries that no read used.
   */
  skippedGeneratorIds: readonly string[]
}

const toPathKey = (segments: readonly string[]): string => JSON.stringify(segments)

const isRecord = (input: unknown): input is Record<string, unknown> =>
  typeof input === 'object' && input !== null && !Array.isArray(input)

export class EnrichmentAudit {
  /** Prefix-closed set of consumed routing paths, keyed by {@link toPathKey}. */
  #consumed = new Set<string>()
  /** Consumed child segments per parent path — the suggestion candidates. */
  #children = new Map<string, Set<string>>()
  #warnings: EnrichmentWarning[] = []
  /** Identity keys of reported warnings — reads repeat, warnings must not. */
  #reported = new Set<string>()
  /** `false` inside {@link withoutRecording}. */
  #records = true

  /**
   * Runs `fn` with nothing recorded: no lookup counts as a use, and no
   * warning is kept. For a reader that is not the run, such as the file
   * plan: it reads enrichments for projections the run may never insert,
   * and those reads must not make configured paths look used.
   */
  withoutRecording<T>(fn: () => T): T {
    const records = this.#records

    this.#records = false

    try {
      return fn()
    } finally {
      this.#records = records
    }
  }

  /**
   * Record one enrichment lookup. Every prefix of `segments` is marked
   * consumed, so block-level and leaf-level reads land in one namespace.
   */
  consume(segments: readonly string[]): void {
    if (!this.#records) return

    let parentKey = toPathKey([])

    for (let end = 1; end <= segments.length; end++) {
      const key = toPathKey(segments.slice(0, end))
      this.#consumed.add(key)

      const siblings = this.#children.get(parentKey)
      if (siblings) {
        siblings.add(segments[end - 1])
      } else {
        this.#children.set(parentKey, new Set([segments[end - 1]]))
      }

      parentKey = key
    }
  }

  /**
   * Add a warning, deduplicated on `(type, path)` — the same lookup can
   * repeat many times per run (one per insert call) and must produce one
   * warning.
   */
  report(warning: EnrichmentWarning): void {
    if (!this.#records) return

    const key = toPathKey([warning.type, ...warning.path])
    if (this.#reported.has(key)) return

    this.#reported.add(key)
    this.#warnings.push(warning)
  }

  #isConsumed(segments: readonly string[]): boolean {
    return this.#consumed.has(toPathKey(segments))
  }

  /**
   * Nearest consumed sibling of the FIRST segment where `path` diverges
   * from the consumed set — a typo'd path diverges at the path segment,
   * a typo'd method at the method segment, and the suggestion must name
   * the segment that actually went wrong.
   */
  #divergenceSuggestion(path: readonly string[]): string | undefined {
    for (let depth = 0; depth < path.length; depth++) {
      if (this.#isConsumed(path.slice(0, depth + 1))) continue

      const siblings = this.#children.get(toPathKey(path.slice(0, depth)))
      return siblings ? nearestKey(path[depth], siblings) : undefined
    }
    return undefined
  }

  #checkBlock(path: readonly string[]): void {
    if (this.#isConsumed(path)) return

    const suggestion = this.#divergenceSuggestion(path)

    this.report({
      level: 'warning',
      type: 'UNCONSUMED_ENRICHMENT',
      path,
      message:
        `enrichment entry '${formatEnrichmentPath(path)}' was never consumed — ` +
        `no matching generator or subject in this run` +
        (suggestion !== undefined ? ` (did you mean '${suggestion}'?)` : ''),
      ...(suggestion !== undefined ? { suggestion } : {})
    })
  }

  /**
   * Diff the configured enrichment paths against the consumed set and
   * return every warning gathered during the run plus the addressing
   * misses found here. Called once, after the generate walk.
   */
  finalize({ enrichments, generators, skippedGeneratorIds }: FinalizeArgs): EnrichmentWarning[] {
    if (!isRecord(enrichments)) return [...this.#warnings]

    const generatorsById = new Map(generators.map(generator => [generator.id, generator]))
    const skipped = new Set(skippedGeneratorIds)

    for (const [generatorId, slot] of Object.entries(enrichments)) {
      if (generatorId === STACK_ENRICHMENT_KEY) continue
      // Other `_`-prefixed keys are structurally invalid — the
      // `generatorEnrichments` schema flags those at config load.
      if (isReservedEnrichmentKey(generatorId)) continue

      const generator = generatorsById.get(generatorId)

      if (skipped.has(generatorId)) {
        this.#reportSkippedGenerator(generatorId, slot, generator)
        continue
      }

      if (!generator) {
        // A slice that a read touched is live, and without an entry type
        // its depth is unknowable, so the audit leaves it alone. (An insert
        // needs an entry for its generator, so a run's own inserts do not
        // reach this line: a hand-written projection's reads can.)
        if (this.#isConsumed([generatorId])) continue

        const suggestion = nearestKey(generatorId, generatorsById.keys())
        this.report({
          level: 'warning',
          type: 'UNKNOWN_GENERATOR_ID',
          path: [generatorId],
          message:
            `enrichments are configured for '${generatorId}' but no generator ` +
            `with that id is in this run` +
            (suggestion !== undefined ? ` (did you mean '${suggestion}'?)` : ''),
          ...(suggestion !== undefined ? { suggestion } : {})
        })
        continue
      }

      if (!isRecord(slot)) continue

      // The generator is in the run but consumed nothing at all — the
      // document has no subjects of its type (or the wrong protocol).
      // Per-entry warnings would fall back to cross-generator siblings for
      // their "did you mean …?" and could name an unrelated generator, so
      // collapse to one generator-level warning that says what happened.
      const hasSubjectEntries = Object.keys(slot).some(key => !isReservedEnrichmentKey(key))

      if (!this.#isConsumed([generatorId]) && hasSubjectEntries) {
        this.report({
          level: 'warning',
          type: 'UNCONSUMED_ENRICHMENT',
          path: [generatorId],
          message:
            `enrichments are configured for '${generatorId}' but it matched ` +
            `no subjects in this run — its enrichments were never read`
        })
        continue
      }

      // `_generator` (and any other reserved key) is engine-owned — read
      // through the dedicated helpers by known key, always consumed.
      toSubjectBlocks(generator, slot).forEach(path => this.#checkBlock(path))
    }

    return [...this.#warnings]
  }

  /**
   * The slice of a generator that `settings.skip` names whole. The
   * generator takes no subject of its own, but another generator can
   * insert its definitions, and core reads this slice for each of those.
   *
   *  - No configured entry was read: one line for the generator.
   *  - Some were read: one line for each entry that was not, which is the
   *    entry of a subject that no generator inserted, or a mistyped key.
   *  - All were read: no line.
   *
   * An entry counts as read only when a read named it. A read of a subject
   * that the slice does not hold marks the generator's id, and no entry.
   */
  #reportSkippedGenerator(
    generatorId: string,
    slot: unknown,
    generator: AuditGenerator | undefined
  ): void {
    // Without its entry, no generator can insert its definitions.
    const entries = generator !== undefined && isRecord(slot) ? toSkippedEntries(generator, slot) : []
    const unread = entries.filter(path => !this.#isConsumed(path))

    if (unread.length === entries.length) {
      this.report({
        level: 'info',
        type: 'SKIPPED_GENERATOR_ENRICHMENT',
        path: [generatorId],
        message:
          `generator '${generatorId}' is skipped in this run — ` +
          `its enrichments were not applied`
      })

      return
    }

    unread.forEach(path => {
      this.report({
        level: 'info',
        type: 'SKIPPED_SUBJECT_ENRICHMENT',
        path,
        message:
          `enrichment at '${formatEnrichmentPath(path)}' was not applied in this run — ` +
          `generator '${generatorId}' is skipped, and no other generator read this entry`
      })
    })
  }
}

/**
 * The configured subject entries of a generator's slice, each as its path.
 * Block depth per entry type: `[refName]` for models, `[path][method]` /
 * `[name][method]` for the operation-shaped types. Reserved keys are left out.
 */
const toSubjectBlocks = (generator: AuditGenerator, slot: Record<string, unknown>): string[][] => {
  const subjectDepth = generator.type === 'model' ? 1 : 2

  return Object.entries(slot)
    .filter(([subjectKey]) => !isReservedEnrichmentKey(subjectKey))
    .flatMap(([subjectKey, subjectValue]) =>
      subjectDepth === 1 || !isRecord(subjectValue) || Object.keys(subjectValue).length === 0
        ? [[generator.id, subjectKey]]
        : Object.keys(subjectValue).map(methodKey => [generator.id, subjectKey, methodKey])
    )
}

/**
 * What a skipped generator's slice holds: its subject entries, and its
 * `_generator` scope when the slice has one. Each insert of the generator's
 * definitions reads that scope.
 */
const toSkippedEntries = (generator: AuditGenerator, slot: Record<string, unknown>): string[][] => [
  ...toSubjectBlocks(generator, slot),
  ...(GENERATOR_ENRICHMENT_KEY in slot ? [[generator.id, GENERATOR_ENRICHMENT_KEY]] : [])
]

/**
 * Whether an enrichment block declares the given variant — the presence
 * probe behind `SKIPPED_SUBJECT_ENRICHMENT` info lines. Exported for the
 * dispatch loops; a non-record block (absent or malformed) has no
 * variants.
 */
export const hasVariantEnrichment = (block: unknown, variant: string): boolean =>
  isRecord(block) && variant in block
