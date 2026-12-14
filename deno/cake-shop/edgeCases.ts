import * as v from 'valibot'
import list from './edge-cases.json' with { type: 'json' }

/** One place where an OpenAPI document is not plain, and what core does there. */
export type EdgeCase = {
  /** The name of the case. Each site of Cake Shop Enhanced has one in `x-skmtc-edge-case`. */
  id: string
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
  /** The types of the parse issues that core reports for the case. */
  issues: string[]
  /** How many of the 1,981 harvest documents have the case (2026-11-25), or `null` when it is not counted. */
  documents: number | null
  /** The ticket that can change the reading, or `null`. An entry of each reading can have one. */
  ticket: string | null
  /** The test file that states what core does, from the folder `deno`. */
  test: string
}

const edgeCase: v.GenericSchema<EdgeCase> = v.object({
  id: v.string(),
  rule: v.nullable(v.string()),
  withoutRule: v.nullable(v.string()),
  title: v.string(),
  versions: v.array(v.picklist(['3.0', '3.1', '3.2'])),
  rules: v.string(),
  practice: v.string(),
  reading: v.picklist(['rules', 'practice', 'neither', 'undecided']),
  issues: v.array(v.string()),
  documents: v.nullable(v.number()),
  ticket: v.nullable(v.string()),
  test: v.string()
})

/**
 * The OpenAPI edge cases that core decides. Core's record test, the lint
 * rules of `skmtc:edge-cases`, the reference page and Cake Shop Enhanced read
 * this one list.
 */
export const edgeCases: EdgeCase[] = v.parse(v.array(edgeCase), list)
