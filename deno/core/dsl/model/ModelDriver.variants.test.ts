/**
 * Driver-level coverage for the model-variant axis.
 *
 * Symmetric with `OasOperationDriver.test.ts → "Variant validation"`.
 * Pins two invariants that only show up when a real Driver runs:
 *
 *   1. `assertPeerVariantExists` — non-`main` variants must be
 *      declared in the peer's `enrichments[id][refName]` block,
 *      otherwise the Driver throws at the call site.
 *   2. `affirmDefinition` — a variants-aware Projection whose
 *      `toIdentifier` ignores `variant` collides on its second
 *      variant; the integrity check throws
 *      `"Registered definition mismatch"`.
 */

import { createVariable, toTsModelProjectionBase } from '@skmtc/lang-typescript'
import { assertEquals, assertThrows } from '@std/assert'
import type * as log from '@std/log'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { ModelDriver } from '@/dsl/model/ModelDriver.ts'
import { toModelGeneratorKey } from '@/dsl/GeneratorKeys.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { OasInfo } from '@/oas/info/Info.ts'
import { OasComponents } from '@/oas/components/Components.ts'
import { OasString } from '@/oas/string/String.ts'
import { withVariant } from '@/helpers/withVariant.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import type { RefName } from '@/types/RefName.ts'
import { toSchemaComponentRef } from '@/helpers/refFns.ts'
import * as v from 'valibot'
import { fillers } from '@/testing/mod.ts'

// A composite umbrella schema that accepts the empty `{}` subject blocks the
// variant-collision tests declare per variant. The subject value is never
// asserted here — these tests pin the peer-variant guard and the
// `generatorKey` collision check, so an empty-object subject is enough.
const variantPlaceholderEnrichmentSchema = v.object({
  subject: v.optional(v.object({})),
  generator: v.optional(v.unknown()),
  stack: v.optional(v.unknown())
})

const mockLogger: log.Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  critical: () => {}
} as unknown as log.Logger

const makeDoc = (refNames: string[]) =>
  new OasDocument({
    openapi: '3.0.0',
    info: new OasInfo({ ...fillers.OasInfo, title: 'Test', version: '1.0.0' }),
    operations: [],
    components: new OasComponents({
      schemas: Object.fromEntries(refNames.map(n => [n, new OasString(fillers.OasString)]))
    })
  })

const makeContext = (args: { document: OasDocument; settings: unknown }) => {
  // Each inserted generator has an entry: the engine reads a generator's
  // enrichments with the schema of its entry. (The Driver still reads the
  // peer's `Lang` off the projection class's static, not off the entry.)
  return new GenerateContext({
    document: { type: 'oas', value: args.document },
    // deno-lint-ignore no-explicit-any
    settings: args.settings as any,
    logger: mockLogger,
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf(
      [
        '@scope/gen-zod-variants',
        '@scope/gen-zod',
        '@scope/gen-cache-zod',
        '@scope/gen-broken-zod',
        '@scope/gen-correct-zod'
      ],
      {
        '@scope/gen-broken-zod': variantPlaceholderEnrichmentSchema,
        '@scope/gen-correct-zod': variantPlaceholderEnrichmentSchema
      }
    )
  })
}

// ─── assertPeerVariantExists ─────────────────────────────────────

Deno.test('ModelDriver - insert with non-main variant for unconfigured peer throws', () => {
  const ZodVariants = class extends toTsModelProjectionBase({
    id: '@scope/gen-zod-variants',
    toIdentifierName: ({ ref, variant }) => withVariant(ref.refName, variant),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, variant, toWorkspacePath }) => toWorkspacePath(`@/schemas/${withVariant(ref.refName, variant)}.ts`)
  }) {
    // deno-lint-ignore no-explicit-any — test stub; the test inserts no schema
    static schemaToValueFn: any = () => ({ toString: () => '' })
    static createIdentifier = createVariable
    override toString() {
      return `z.object({})`
    }
  }

  const context = makeContext({
    document: makeDoc(['Customer']),
    settings: {} // No enrichments at all
  })

  assertThrows(
    () => context.insert({ projection: ZodVariants, ref: toSchemaComponentRef('Customer' as RefName), variant: 'coercive' }),
    Error,
    `Cannot insert variant 'coercive' for 'Customer'`
  )
})

Deno.test('ModelDriver - insert with a variant that is not a variant name throws', () => {
  const ZodVariants = class extends toTsModelProjectionBase({
    id: '@scope/gen-zod-variants',
    toIdentifierName: ({ ref, variant }) => withVariant(ref.refName, variant),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, variant, toWorkspacePath }) => toWorkspacePath(`@/schemas/${withVariant(ref.refName, variant)}.ts`)
  }) {
    // deno-lint-ignore no-explicit-any — test stub; the test inserts no schema
    static schemaToValueFn: any = () => ({ toString: () => '' })
    static createIdentifier = createVariable
    override toString() {
      return `z.object({})`
    }
  }

  // The trap: the peer has the key, so only the name check refuses it.
  const context = makeContext({
    document: makeDoc(['Customer']),
    settings: { enrichments: { '@scope/gen-zod-variants': { Customer: { main: {}, 'my variant': {} } } } }
  })

  assertThrows(
    () => context.insert({ projection: ZodVariants, ref: toSchemaComponentRef('Customer' as RefName), variant: 'my variant' }),
    Error,
    `Cannot insert variant 'my variant': the name is not valid`
  )
})

Deno.test('ModelDriver - insert with non-main variant absent from peer enrichments throws', () => {
  const ZodVariants = class extends toTsModelProjectionBase({
    id: '@scope/gen-zod-variants',
    toIdentifierName: ({ ref, variant }) => withVariant(ref.refName, variant),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, variant, toWorkspacePath }) => toWorkspacePath(`@/schemas/${withVariant(ref.refName, variant)}.ts`)
  }) {
    // deno-lint-ignore no-explicit-any — test stub; the test inserts no schema
    static schemaToValueFn: any = () => ({ toString: () => '' })
    static createIdentifier = createVariable
    override toString() {
      return `z.object({})`
    }
  }

  const context = makeContext({
    document: makeDoc(['Customer']),
    settings: {
      enrichments: {
        '@scope/gen-zod-variants': {
          Customer: {
            main: {} // 'coercive' not declared
          }
        }
      }
    }
  })

  assertThrows(
    () => context.insert({ projection: ZodVariants, ref: toSchemaComponentRef('Customer' as RefName), variant: 'coercive' }),
    Error,
    `Available variants: main`
  )
})

Deno.test('ModelDriver - insert with main variant on a peer with no enrichments succeeds', () => {
  // `'main'` is universally safe — it's the canonical default and
  // always permitted regardless of the peer's enrichment shape.
  const ZodGen = class extends toTsModelProjectionBase({
    id: '@scope/gen-zod',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/schemas/${ref.refName}.ts`)
  }) {
    // deno-lint-ignore no-explicit-any — test stub; the test inserts no schema
    static schemaToValueFn: any = () => ({ toString: () => '' })
    static createIdentifier = createVariable
    override toString() {
      return `z.object({})`
    }
  }

  const context = makeContext({
    document: makeDoc(['Customer']),
    settings: {}
  })

  // Should not throw.
  const inserted = context.insert({ projection: ZodGen, ref: toSchemaComponentRef('Customer' as RefName) })
  assertEquals(inserted.toName(), 'Customer')
})

// ─── affirmDefinition / generatorKey collision ────────────────────

Deno.test('ModelDriver - with deduplicate: none, a variants-aware Projection that forgets to vary toIdentifier collides on second variant', () => {
  // BROKEN: toIdentifier ignores `variant`. Two variants of the
  // same refName produce the same identifier name and same export
  // path, but their `generatorKey`s differ (Driver folds variant
  // into the key). On the second insertion, `findDefinition` hits
  // the cached entry for variant 'main' but the new generatorKey
  // doesn't match — integrity check throws.
  const BrokenZod = class extends toTsModelProjectionBase({
    id: '@scope/gen-broken-zod',
    toIdentifierName: ({ ref }) => ref.refName, // ← ignores variant
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/schemas/${ref.refName}.ts`) // ← ignores variant
  }) {
    // deno-lint-ignore no-explicit-any — test stub; the test inserts no schema
    static schemaToValueFn: any = () => ({ toString: () => '' })
    static createIdentifier = createVariable
    override toString() {
      return `z.object({})`
    }
  }

  const context = makeContext({
    document: makeDoc(['Customer']),
    settings: {
      // With the default, `increment`, the second variant gets a counter
      // and a `DUPLICATE_NAME` warning (`toArtifacts.deduplicate.test.ts`).
      generate: { deduplicate: 'none' },
      enrichments: {
        '@scope/gen-broken-zod': {
          Customer: {
            main: {},
            coercive: {}
          }
        }
      }
    }
  })

  // First insertion (main) succeeds and registers the Definition.
  context.insert({ projection: BrokenZod, ref: toSchemaComponentRef('Customer' as RefName), variant: 'main' })

  // Second insertion (coercive) hits the cache for the same
  // (name, exportPath) pair but its generatorKey ends in
  // `|coercive` vs cached `|main` — affirmDefinition throws.
  assertThrows(
    () => context.insert({ projection: BrokenZod, ref: toSchemaComponentRef('Customer' as RefName), variant: 'coercive' }),
    Error,
    'Registered definition mismatch'
  )
})

Deno.test('ModelDriver - variants-aware Projection that varies toIdentifier produces distinct Definitions', () => {
  // CORRECT: toIdentifier folds variant into the name via
  // `withVariant`, and toExportPath inherits the variant suffix.
  // Two variants of the same refName produce distinct (name,
  // exportPath) cache keys and therefore distinct Definitions.
  const CorrectZod = class extends toTsModelProjectionBase({
    id: '@scope/gen-correct-zod',
    toIdentifierName: ({ ref, variant }) => withVariant(ref.refName, variant),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, variant, toWorkspacePath }) => toWorkspacePath(`@/schemas/${withVariant(ref.refName, variant)}.ts`)
  }) {
    // deno-lint-ignore no-explicit-any — test stub; the test inserts no schema
    static schemaToValueFn: any = () => ({ toString: () => '' })
    static createIdentifier = createVariable
    override toString() {
      return `z.object({})`
    }
  }

  const context = makeContext({
    document: makeDoc(['Customer']),
    settings: {
      enrichments: {
        '@scope/gen-correct-zod': {
          Customer: {
            main: {},
            coercive: {}
          }
        }
      }
    }
  })

  const main = context.insert({ projection: CorrectZod, ref: toSchemaComponentRef('Customer' as RefName), variant: 'main' })
  const coercive = context.insert({ projection: CorrectZod, ref: toSchemaComponentRef('Customer' as RefName), variant: 'coercive' })

  assertEquals(main.toName(), 'Customer')
  assertEquals(coercive.toName(), 'CustomerCoercive')
  assertEquals(main.settings.exportPath, '@/schemas/Customer.generated.ts')
  assertEquals(coercive.settings.exportPath, '@/schemas/CustomerCoercive.generated.ts')
  // Distinct Definitions.
  assertEquals(main.definition === coercive.definition, false)
})

Deno.test('ModelDriver - same variant twice on a correct Projection hits the cache', () => {
  const Zod = class extends toTsModelProjectionBase({
    id: '@scope/gen-cache-zod',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/schemas/${ref.refName}.ts`)
  }) {
    // deno-lint-ignore no-explicit-any — test stub; the test inserts no schema
    static schemaToValueFn: any = () => ({ toString: () => '' })
    static createIdentifier = createVariable
    override toString() {
      return `z.object({})`
    }
  }

  const context = makeContext({
    document: makeDoc(['Customer']),
    settings: {}
  })

  const first = context.insert({ projection: Zod, ref: toSchemaComponentRef('Customer' as RefName) })
  const second = context.insert({ projection: Zod, ref: toSchemaComponentRef('Customer' as RefName) })
  // Same Definition reference.
  assertEquals(first.definition === second.definition, true)
})

// ─── variants-unaware callers (pre-variants generators) ──────────

Deno.test('ModelDriver - constructed without a variant defaults to main', () => {
  // Pre-variants generator clones construct the Driver directly with no
  // `variant` — the Driver must treat that as `'main'`, not throw
  // "Cannot insert variant 'undefined'".
  const ZodGen = class extends toTsModelProjectionBase({
    id: '@scope/gen-zod',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/schemas/${ref.refName}.ts`)
  }) {
    // deno-lint-ignore no-explicit-any — test stub; the test inserts no schema
    static schemaToValueFn: any = () => ({ toString: () => '' })
    static createIdentifier = createVariable
    override toString() {
      return `z.object({})`
    }
  }

  const context = makeContext({
    document: makeDoc(['Customer']),
    settings: {} // No enrichments at all
  })

  const driver = new ModelDriver({
    context,
    projection: ZodGen,
    ref: toSchemaComponentRef('Customer' as RefName)
  })

  assertEquals(driver.variant, 'main')
  assertEquals(driver.settings.variant, 'main')
  assertEquals(driver.settings.identifier.name, 'Customer')
})

Deno.test('toModelGeneratorKey - omitted variant defaults to main', () => {
  assertEquals(
    toModelGeneratorKey({ generatorId: '@scope/gen-zod', ref: toSchemaComponentRef('Customer' as RefName) }),
    toModelGeneratorKey({
      generatorId: '@scope/gen-zod',
      ref: toSchemaComponentRef('Customer' as RefName),
      variant: 'main'
    })
  )
})
