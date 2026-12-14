import * as v from "valibot";
import list from "./edge-cases.json" with { type: "json" };

const edgeCase = v.object({
  /** The name of the case. Each site of Cake Shop Enhanced has one in `x-skmtc-edge-case`. */
  id: v.string(),
  /** The rule of `skmtc:edge-cases` that finds the case, or `null` when no rule does. */
  rule: v.nullable(v.string()),
  /** The case in a few words. */
  title: v.string(),
  /** The OpenAPI versions that have the case. */
  versions: v.array(v.picklist(["3.0", "3.1", "3.2"])),
  /** What the OpenAPI specification of the version says. */
  rules: v.string(),
  /** What the authors of documents mean. */
  practice: v.string(),
  /**
   * Which of the two core follows. `neither`: decided to stay as it is.
   * `undecided`: no reading is chosen, and core can change.
   */
  reading: v.picklist(["rules", "practice", "neither", "undecided"]),
  /** The types of the parse issues that core reports for the case. */
  issues: v.array(v.string()),
  /** How many of the 1,981 harvest documents have the case (2026-11-25), or `null` when it is not counted. */
  documents: v.nullable(v.number()),
  /** Where the reading is to be decided, when there is a ticket. */
  ticket: v.nullable(v.string()),
  /** The test file that states what core does, from the folder `deno`. */
  test: v.string(),
});

/** One place where an OpenAPI document is not plain, and what core does there. */
export type EdgeCase = v.InferOutput<typeof edgeCase>;

/**
 * The OpenAPI edge cases that core decides. Core's record test, the lint
 * rules of `skmtc:edge-cases`, the reference page and Cake Shop Enhanced read
 * this one list.
 */
export const edgeCases: EdgeCase[] = v.parse(v.array(edgeCase), list);
