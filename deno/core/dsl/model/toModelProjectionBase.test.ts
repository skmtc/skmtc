import { toTestWorkspacePath } from '@/test/toTestWorkspacePath.ts'
import { toModelProjectionBase } from './toModelProjectionBase.ts'
import { toEnrichmentsContext } from '@/test/toEnrichmentsContext.ts'
import { assertEquals } from '@std/assert/equals'
import type { RefName } from '@/types/RefName.ts'
import { toSchemaComponentRef } from '@/helpers/refFns.ts'
import type { GenerateContextType } from '@/context/generateTypes.ts'
import { TsSnippet, createType, createVariable } from '@skmtc/lang-typescript'
import type { ToModelIdentifierNameArgs, ToModelExportPathArgs } from '@/dsl/model/types.ts'
import { withVariant } from '@/helpers/withVariant.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import * as v from 'valibot'

/**
 * The all-undefined enrichment umbrella that core reads for a generator
 * with no enrichments (parsed through `emptyEnrichmentSchema`).
 * The pure `toIdentifierName` / `toExportPath` statics receive this when
 * the projection declares no enrichments.
 */
const emptyEnrichments: Enrichments = {
  subject: undefined,
  generator: undefined,
  stack: undefined
}

Deno.test('toModelProjectionBase - returns a class constructor', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  assertEquals(typeof ModelClass, 'function')
  assertEquals(typeof ModelClass.prototype, 'object')
})

Deno.test('toModelProjectionBase - sets static id from config', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'typescript-models',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  assertEquals(ModelClass.id, 'typescript-models')
})

Deno.test('toModelProjectionBase - sets static type to model', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  assertEquals(ModelClass.type, 'model')
})

Deno.test('toModelProjectionBase - sets static toIdentifierName from config', () => {
  const identifierNameFn = ({ ref }: ToModelIdentifierNameArgs<Enrichments>) => ref.refName

  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: identifierNameFn,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  const name = ModelClass.toIdentifierName({
    ref: toSchemaComponentRef('User' as RefName),
    enrichments: emptyEnrichments,
    variant: 'main'
  })
  assertEquals(name, 'User')
})

Deno.test('toModelProjectionBase - sets static toIdentifierType from config', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  const identifierType = ModelClass.toIdentifierType(toSchemaComponentRef('User' as RefName), {} as GenerateContextType)
  assertEquals(identifierType.type, 'type')
})

Deno.test('toModelProjectionBase - sets static toExportPath from config', () => {
  const exportPathFn = ({ ref, toWorkspacePath }: ToModelExportPathArgs<Enrichments>) =>
    toWorkspacePath(`./generated/${ref.refName}.ts`)

  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: exportPathFn
  })

  const exportPath = ModelClass.toExportPath({

    toWorkspacePath: toTestWorkspacePath,
    ref: toSchemaComponentRef('User' as RefName),
    enrichments: emptyEnrichments,
    variant: 'main'
  })
  assertEquals(exportPath, '@/generated/User.ts')
})

Deno.test('toModelProjectionBase - the base has no isSupported: only an entry has it', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  assertEquals('isSupported' in ModelClass, false)
})

Deno.test('toModelProjectionBase - toIdentifierName works with different refNames', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => `${ref.refName}Model`,
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  const userName = ModelClass.toIdentifierName({
    ref: toSchemaComponentRef('User' as RefName),
    enrichments: emptyEnrichments,
    variant: 'main'
  })
  assertEquals(userName, 'UserModel')

  const productName = ModelClass.toIdentifierName({
    ref: toSchemaComponentRef('Product' as RefName),
    enrichments: emptyEnrichments,
    variant: 'main'
  })
  assertEquals(productName, 'ProductModel')
})

Deno.test('toModelProjectionBase - toExportPath works with different refNames', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./types/${ref.refName.toLowerCase()}.d.ts`)
  })

  assertEquals(
    ModelClass.toExportPath({
      toWorkspacePath: toTestWorkspacePath,
      ref: toSchemaComponentRef('User' as RefName),
      enrichments: emptyEnrichments,
      variant: 'main'
    }),
    '@/types/user.d.ts'
  )
  assertEquals(
    ModelClass.toExportPath({
      toWorkspacePath: toTestWorkspacePath,
      ref: toSchemaComponentRef('Product' as RefName),
      enrichments: emptyEnrichments,
      variant: 'main'
    }),
    '@/types/product.d.ts'
  )
})

Deno.test('toModelProjectionBase - constructor creates correct generatorKey', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'typescript-models',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  const mockContext = {} as GenerateContextType

  const instance = new ModelClass({
    context: mockContext,
    ref: toSchemaComponentRef('User' as RefName),
    settings: {
      identifier: createType('User'),
      exportPath: './models/User.ts',
      enrichments: undefined,
      variant: 'main'
    } as any
  })

  // Verify generatorKey has expected format: id|refName|variant
  assertEquals(instance.generatorKey, 'typescript-models|User|main')
})

Deno.test('toModelProjectionBase - constructor threads non-default variant into generatorKey', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'zod-schemas',
    toIdentifierName: ({ ref, variant }) => withVariant(ref.refName, variant),
    toIdentifierType: () => ({ type: 'variable' }),
    toExportPath: ({ ref, variant, toWorkspacePath }) => toWorkspacePath(`./schemas/${withVariant(ref.refName, variant)}.ts`)
  })

  const mockContext = {} as GenerateContextType

  const instance = new ModelClass({
    context: mockContext,
    ref: toSchemaComponentRef('Customer' as RefName),
    settings: {
      identifier: createVariable('CustomerCoercive'),
      exportPath: './schemas/CustomerCoercive.ts',
      enrichments: undefined,
      variant: 'coercive'
    } as any
  })

  assertEquals(instance.generatorKey, 'zod-schemas|Customer|coercive')
})

Deno.test('toModelProjectionBase - instance is ModelProjectionBase', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  const mockContext = {} as GenerateContextType

  const instance = new ModelClass({
    context: mockContext,
    ref: toSchemaComponentRef('Product' as RefName),
    settings: {
      identifier: createType('Product'),
      exportPath: './models/Product.ts',
      enrichments: undefined,
      variant: 'main'
    } as any
  })

  assertEquals(instance instanceof TsSnippet, true)
  assertEquals(instance instanceof ModelClass, true)
})

Deno.test('toModelProjectionBase - toEnrichmentDefaults returns undefined when not configured', () => {
  const ModelClass = toModelProjectionBase<Enrichments>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`)
  })

  const defaults = ModelClass.toEnrichmentDefaults({
    ref: toSchemaComponentRef('Customer' as RefName),
    context: { settings: {} } as GenerateContextType,
    variant: 'main'
  })

  assertEquals(defaults, undefined)
})

Deno.test('toModelProjectionBase - toEnrichmentDefaults returns the computed seed when configured', () => {
  const ModelClass = toModelProjectionBase<{
    subject?: { label: string }
    generator?: unknown
    stack?: unknown
  }>(TsSnippet, {
    id: 'test-model',
    toIdentifierName: ({ ref }) => ref.refName,
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`./models/${ref.refName}.ts`),
    // Seeds the subject scope from the refName; run-constant scopes stay undefined.
    toEnrichmentDefaults: ({ ref }) => ({
      subject: { label: ref.refName },
      generator: undefined,
      stack: undefined
    })
  })

  const defaults = ModelClass.toEnrichmentDefaults({
    ref: toSchemaComponentRef('Customer' as RefName),
    context: { settings: {} } as GenerateContextType,
    variant: 'main'
  })

  assertEquals(defaults, { subject: { label: 'Customer' }, generator: undefined, stack: undefined })
})
