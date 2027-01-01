import * as v from 'valibot'
import list from './edge-cases.json' with { type: 'json' }

/** The families of the list. A family is one question, which its cases ask in different forms. */
export const edgeCaseFamilies = [
  'nullability',
  'type-beside-ref',
  'missing-type',
  'value-of-another-type',
  'keyword-of-another-version',
  'closed-object-beside-allof',
  'allof-contradiction',
  'cycle',
  'not-read',
  'meaning-by-position'
] as const

/** One question about a document that more than one case can ask. */
export type EdgeCaseFamily = (typeof edgeCaseFamilies)[number]

/** One value of one parse setting (`skmtc.config.json#settings.parse`). */
export type EdgeCaseSetting = {
  /** The name of the setting, such as `not`. */
  key: string
  /** The value that changes what core does for the case. */
  value: string
}

/**
 * Where a case is handled.
 * - `parser`: what core does by default is the answer. A user does nothing. A parse setting that gives another result does not change this route.
 * - `setting`: what core does by default loses a part of the document. The setting changes what core does, so that the part stays.
 * - `overlay`: the document is changed before the parse. `overlay` is the path of an example overlay, from the folder `deno`.
 * - `generator`: a generator or an enrichment decides.
 * - `none`: decided to stay as it is. Core reports the case, or leaves the part out.
 */
export type EdgeCaseHandling =
  | { route: 'parser' }
  | { route: 'setting'; setting: EdgeCaseSetting }
  | { route: 'overlay'; overlay: string }
  | { route: 'generator' }
  | { route: 'none' }

/** One place where an OpenAPI document is not plain, and what core does there. */
export type EdgeCase = {
  /** The name of the case. Each site of Cake Shop Full has one in `x-skmtc-edge-case`. */
  id: string
  /** The family of the case. Look here first for a case that is a form of one the list has. */
  family: EdgeCaseFamily
  /** The rule of `skmtc:edge-cases` that finds the case, or `null` when no rule does. */
  rule: string | null
  /** Why no rule finds the case. `null` when the case has a rule. */
  withoutRule: string | null
  /** The case in a few words. */
  title: string
  /** The OpenAPI versions that have the case. */
  versions: ('3.0' | '3.1' | '3.2')[]
  /** What the OpenAPI specification of the version says. */
  rules: string
  /** What the authors of documents mean. */
  practice: string
  /**
   * Which of the two core follows. `neither`: decided to stay as it is.
   * `undecided`: no reading is chosen, and core can change.
   */
  reading: 'rules' | 'practice' | 'neither' | 'undecided'
  /** Where the case is handled, or `null` while the reading is `undecided`. */
  handling: EdgeCaseHandling | null
  /** The types of the parse issues that core reports for the case. */
  issues: string[]
  /** How many of the 1,981 harvest documents have the case (2026-11-25), or `null` when it is not counted. */
  documents: number | null
  /** The ticket that can change the reading, or `null`. An entry of each reading can have one. */
  ticket: string | null
  /** The test file that states what core does, from the folder `deno`. */
  test: string
}

const edgeCaseHandling: v.GenericSchema<EdgeCaseHandling> = v.variant('route', [
  v.strictObject({ route: v.literal('parser') }),
  v.strictObject({
    route: v.literal('setting'),
    setting: v.strictObject({ key: v.string(), value: v.string() })
  }),
  v.strictObject({ route: v.literal('overlay'), overlay: v.string() }),
  v.strictObject({ route: v.literal('generator') }),
  v.strictObject({ route: v.literal('none') })
])

const edgeCase: v.GenericSchema<EdgeCase> = v.object({
  id: v.string(),
  family: v.picklist(edgeCaseFamilies),
  rule: v.nullable(v.string()),
  withoutRule: v.nullable(v.string()),
  title: v.string(),
  versions: v.array(v.picklist(['3.0', '3.1', '3.2'])),
  rules: v.string(),
  practice: v.string(),
  reading: v.picklist(['rules', 'practice', 'neither', 'undecided']),
  handling: v.nullable(edgeCaseHandling),
  issues: v.array(v.string()),
  documents: v.nullable(v.number()),
  ticket: v.nullable(v.string()),
  test: v.string()
})

/**
 * The OpenAPI edge cases that core decides. Core's record test, the lint
 * rules of `skmtc:edge-cases`, the reference page and Cake Shop Full read
 * this one list.
 */
export const edgeCases: EdgeCase[] = v.parse(v.array(edgeCase), list)
