import type { ParseContextType } from '@/context/parseTypes.ts'
import type { KeptRefs } from '@/parse/keptRefs.ts'
import { mergesCycles, type MergeStep } from '@/parse/recursiveMerge.ts'
import type { StackTrail } from '@/context/StackTrail.ts'

/** What the `allOf` merge reads of `skmtc.config.json#settings.parse`, and what it reports back. */
type AllOfSystem = {
  allOf: 'strict' | 'latestWins'
  not: 'strict' | 'unknown'
  anyOf: 'union' | 'unknown'
  /** The keywords a later member replaced under `latestWins`. */
  replaced: Set<string>
  /** The keywords the merge read as any value: `anyOf` under `parse.anyOf: unknown`. */
  unknown: Set<string>
  /** The refs that stay refs (`parse.intersections`). */
  keptRefs: KeptRefs | undefined
  /** The steps the merge is inside (`mergeOnce`); `undefined` where the `$ref`s in a cycle stay refs. */
  steps: MergeStep[] | undefined
}

/**
 * The `system` settings for one merge: the `allOf` mode, `strict` when the
 * settings leave it out, and an empty set for the keywords a later member
 * replaces. Shared by the 3.0, 3.1 and 3.2 parsers.
 */
export const toAllOfSystem = (context: ParseContextType): AllOfSystem => ({
  // A test's mock context may have no `system`.
  allOf: context.system?.allOf ?? 'strict',
  not: context.system?.not ?? 'strict',
  anyOf: context.system?.anyOf ?? 'union',
  replaced: new Set(),
  unknown: new Set(),
  keptRefs: context.keptRefs,
  steps: mergesCycles(context.system) ? [] : undefined
})

type LogAllOfContradictionsArgs = {
  system: AllOfSystem
  /** The trail of the schema whose members were merged. */
  stackTrail: StackTrail
  parent: unknown
  context: ParseContextType
}

/**
 * One warning for a schema whose `allOf` members contradicted, naming the
 * keywords the later member kept (`parse.allOf: latestWins`). Nothing when
 * no keyword was replaced.
 */
export const logAllOfContradictions = ({ system, stackTrail, parent, context }: LogAllOfContradictionsArgs): void => {
  if (system.replaced.size === 0) {
    return
  }

  context.logIssueNoKey({
    level: 'warning',
    message: `The allOf members contradict on ${[...system.replaced].join(', ')}; the later member's values are kept (parse.allOf is latestWins).`,
    parent,
    stackTrail,
    type: 'ALLOF_CONTRADICTION'
  })
}
