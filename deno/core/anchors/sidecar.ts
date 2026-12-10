/**
 * @fileoverview Sidecar v2 — pooled, position-indexed attribution
 * format. One sidecar per generated file. Lives at
 * `<root>/.skmtc/<project>/.maps/<rel-to-basePath>.skm.json` (Phase D
 * wires the path).
 *
 * Stable enough for round-trip via Valibot (see {@link sidecarSchema}).
 * Format details: docs/notes/gen-maps/plan.md §4.1.
 */

import * as v from 'valibot'

/** A registry pool entry. See {@link registryEntry}. */
export type RegistryEntry = {
  host: string
  type: 'jsr' | 'jsr-private'
}

/** A generator pool entry. See {@link sidecarGenerator}. */
export type SidecarGenerator = {
  name: string
  version: string
  r: number
}

/**
 * One row in the anchor table:
 * `[Li, Pi, gi, si, vi, fromByte, toByte]`. See {@link anchorRow}.
 */
export type AnchorRow = [number, number, number, number, number, number, number]

/** Sidecar v2. See {@link sidecarSchema}. */
export type Sidecar = {
  v: 2
  f: string
  src: string
  parser: string
  R: RegistryEntry[]
  G: SidecarGenerator[]
  S: string[]
  V: string[]
  L: string[]
  P: string[]
  A: AnchorRow[]
  N?: string[] | undefined
  An?: number[] | undefined
}

/**
 * Registry pool entry. References the JSR-protocol registry that
 * hosts a generator's source — `jsr.io` for public, `jsr.skmtc.dev`
 * for the SKMTC private registry, plus any future SKMTC-compatible
 * hosts.
 */
export const registryEntry: v.GenericSchema<RegistryEntry> = v.object({
  host: v.string(),
  type: v.union([v.literal('jsr'), v.literal('jsr-private')])
})

/**
 * Generator pool entry. `r` indexes into the registry pool so the
 * viewer can build a URL without baking the registry host into every
 * item of the pool.
 */
export const sidecarGenerator: v.GenericSchema<SidecarGenerator> = v.object({
  name: v.string(),
  version: v.string(),
  r: v.number()
})

/**
 * One row in the anchor table. Tuple of pool indices + byte range:
 *
 *   `[Li, Pi, gi, si, vi, fromByte, toByte]`
 *
 * Where `Li` = landmark, `Pi` = AST path, `gi` = generator,
 * `si` = schema pointer, `vi` = variant. Each index is a non-negative
 * integer; pools are flat string arrays (or objects for `R` / `G`).
 */
export const anchorRow: v.GenericSchema<AnchorRow> = v.tuple([
  v.number(), // Li (landmark)
  v.number(), // Pi (AST path)
  v.number(), // gi (generator)
  v.number(), // si (schema pointer)
  v.number(), // vi (variant)
  v.number(), // fromByte
  v.number() // toByte
])

/**
 * Sidecar v2. JSON document carried alongside each generated file.
 *
 * - `v` is the format version. Phase 0 froze v2; format evolution
 *   bumps this number and ships an adapter in the viewer.
 * - `f` is the file path (relative to `basePath`), `src` is the
 *   schema source the producer ran against.
 * - `parser` is `"<id>@<version>"` (e.g. `"tsc@5.6.3"`); consumers
 *   that re-anchor a reformatted file warn on mismatch.
 * - `R`, `G`, `S`, `V`, `L`, `P` are pools. `A` is the anchor table
 *   keyed into them.
 * - `N` is the producer-name pool (each producer's own class name);
 *   `An` is parallel to `A` — `An[i]` indexes into `N` for `A[i]`'s
 *   producer. Both are optional + additive (the `A` tuple stays at 7),
 *   so v2 consumers that don't know about them are unaffected.
 */
export const sidecarSchema: v.GenericSchema<Sidecar> = v.object({
  v: v.literal(2),
  f: v.string(),
  src: v.string(),
  parser: v.string(),
  R: v.array(registryEntry),
  G: v.array(sidecarGenerator),
  S: v.array(v.string()),
  V: v.array(v.string()),
  L: v.array(v.string()),
  P: v.array(v.string()),
  A: v.array(anchorRow),
  N: v.optional(v.array(v.string())),
  An: v.optional(v.array(v.number()))
})

/**
 * Empty sidecar with the given file/source/parser metadata. Anchor
 * pools start empty and grow via `intern`-style appends during
 * `buildSidecar`.
 */
export const emptySidecar = (filePath: string, schemaSrc: string, parser: string): Sidecar => ({
  v: 2,
  f: filePath,
  src: schemaSrc,
  parser,
  R: [],
  G: [],
  S: [],
  V: [],
  L: [],
  P: [],
  A: [],
  N: [],
  An: []
})
