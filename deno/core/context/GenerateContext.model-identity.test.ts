/**
 * `toModelContentSettings` asks a model projection's identity statics
 * (`toIdentifierName`, `toExportPath`) once in a run for each projection,
 * model and variant, when the call has no projection options.
 *
 * Uses neutral doubles only (MockFile / MockDefinition / MockImport /
 * IdentifierBase) — core tests stay language-agnostic.
 */

import { assertEquals } from '@std/assert'
import * as log from '@std/log'
import { assertSpyCalls, spy } from '@std/testing/mock'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { SnippetBase } from '@/dsl/SnippetBase.ts'
import { IdentifierBase } from '@/dsl/IdentifierBase.ts'
import { MockDefinition, MockFile, MockImport } from '@/test/MockFile.ts'
import { toModelProjectionBase } from '@/dsl/model/toModelProjectionBase.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import { toRefParts } from '@/helpers/refFns.ts'
import type { Enrichments } from '@/types/Enrichments.ts'
import type { IdentifierType } from '@/dsl/IdentifierType.ts'
import type { Lang } from '@/dsl/Lang.ts'
import type { ClientSettings } from '@/types/Settings.ts'

// An unconfigured named logger has no handlers, so it is silent.
const mockLogger: log.Logger = log.getLogger('model-identity-test-silent')

const neutralLang: Lang = {
  createFile: ({ path }) => new MockFile({ path }),
  toDefinition: ({ context, identifier, value }) =>
    new MockDefinition({ context, identifier, value }),
  toImport: ({ identifier, module }) => new MockImport({ names: [identifier.name], module }),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName })
}

class NeutralSnippet extends SnippetBase {
  static lang: Lang = neutralLang

  override toString(): string {
    return ''
  }
}

type SuffixOptions = { suffix: string } | undefined

/** A projection class whose name and path say which class, ref, variant and options made them. */
const toProjection = (prefix: string) =>
  toModelProjectionBase<Enrichments, IdentifierType, SuffixOptions>(NeutralSnippet, {
    id: `@test/${prefix}`,
    toIdentifierName: ({ ref, variant, options }) =>
      `${prefix}:${ref.refPath}:${ref.refName}:${variant}:${options?.suffix ?? ''}`,
    toIdentifierType: () => ({ type: 'entity' }),
    toExportPath: ({ ref, variant, options, toWorkspacePath }) =>
      toWorkspacePath(`@/${prefix}/${encodeURIComponent(ref.refPath)}/${ref.refName}-${variant}${options?.suffix ?? ''}.ts`)
  })

const toContext = (settings?: ClientSettings) =>
  new GenerateContext({
    document: { type: 'oas', value: new OasDocument() },
    settings,
    logger: mockLogger,
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf(['@test/model', '@test/first', '@test/second'])
  })

const pet = toRefParts({ $ref: '#/components/schemas/Pet' })

Deno.test('a second call for one model asks the name and path statics no more', () => {
  const context = toContext()
  const projection = toProjection('model')
  using toIdentifierName = spy(projection, 'toIdentifierName')
  using toExportPath = spy(projection, 'toExportPath')

  const first = context.toModelContentSettings({ ref: pet, projection })
  // The same model by another object, with the default variant spelled out.
  const second = context.toModelContentSettings({
    ref: toRefParts({ $ref: '#/components/schemas/Pet' }),
    projection,
    variant: 'main'
  })

  assertSpyCalls(toIdentifierName, 1)
  assertSpyCalls(toExportPath, 1)
  assertEquals(second.identifier, first.identifier)
  assertEquals(second.exportPath, first.exportPath)
  assertEquals(first.identifier.name, 'model:#/components/schemas:Pet:main:')
  assertEquals(first.exportPath, '@/model/%23%2Fcomponents%2Fschemas/Pet-main.generated.ts')
})

Deno.test('a call with projection options asks the statics each time', () => {
  const context = toContext()
  const projection = toProjection('model')
  using toIdentifierName = spy(projection, 'toIdentifierName')
  using toExportPath = spy(projection, 'toExportPath')

  const toName = (options: SuffixOptions) =>
    context.toModelContentSettings({ ref: pet, projection, options }).identifier.name

  const plain = 'model:#/components/schemas:Pet:main:'

  assertEquals(toName(undefined), plain)
  assertEquals(toName({ suffix: 'Input' }), `${plain}Input`)
  assertEquals(toName({ suffix: 'Input' }), `${plain}Input`)
  assertEquals(toName({ suffix: 'Output' }), `${plain}Output`)
  // An options call leaves the answer for a call with none as it was.
  assertEquals(toName(undefined), plain)

  assertSpyCalls(toIdentifierName, 4)
  assertSpyCalls(toExportPath, 4)
})

Deno.test('each variant, model and ref path gets its own name and path', () => {
  const context = toContext()
  const projection = toProjection('model')

  const refs = [
    { ref: pet, variant: 'main' },
    { ref: pet, variant: 'input' },
    { ref: toRefParts({ $ref: '#/components/schemas/Owner' }), variant: 'main' },
    { ref: toRefParts({ $ref: '#/$defs/Pet' }), variant: 'main' }
  ]

  // Twice over, so the second round reads what the first one kept.
  const names = [...refs, ...refs].map(
    ({ ref, variant }) =>
      context.toModelContentSettings({ ref, projection, variant }).identifier.name
  )

  const expected = [
    'model:#/components/schemas:Pet:main:',
    'model:#/components/schemas:Pet:input:',
    'model:#/components/schemas:Owner:main:',
    'model:#/$defs:Pet:main:'
  ]

  assertEquals(names, [...expected, ...expected])
})

Deno.test('parts that run together to one text stay different models', () => {
  const context = toContext()
  const projection = toProjection('model')

  // In pairs: ref path, ref name and variant spell one text, joined bare or by newlines.
  const calls = [
    { $ref: '#/$defs/Foo/ab', variant: 'cmain' },
    { $ref: '#/$defs/Fooa/bc', variant: 'main' },
    { $ref: '#/$defs/Bar/a', variant: 'bmain' },
    { $ref: '#/$defs/Bar/ab', variant: 'main' },
    { $ref: '#/$defs/Baz/x\ny', variant: 'main' },
    { $ref: '#/$defs/Baz\nx/y', variant: 'main' }
  ]

  const names = calls.map(
    ({ $ref, variant }) =>
      context.toModelContentSettings({ ref: toRefParts({ $ref }), projection, variant }).identifier
        .name
  )

  assertEquals(names, [
    'model:#/$defs/Foo:ab:cmain:',
    'model:#/$defs/Fooa:bc:main:',
    'model:#/$defs/Bar:a:bmain:',
    'model:#/$defs/Bar:ab:main:',
    'model:#/$defs/Baz:x\ny:main:',
    'model:#/$defs/Baz\nx:y:main:'
  ])
})

Deno.test('two projection classes of one model each get their own name and path', () => {
  const context = toContext()
  const first = toProjection('first')
  const second = toProjection('second')

  const settings = [first, second, first, second].map(projection =>
    context.toModelContentSettings({ ref: pet, projection })
  )

  assertEquals(
    settings.map(({ identifier }) => identifier.name.split(':')[0]),
    ['first', 'second', 'first', 'second']
  )
  assertEquals(
    settings.map(({ exportPath }) => exportPath.split('/')[1]),
    ['first', 'second', 'first', 'second']
  )
})

Deno.test('the enrichments are read on every call', () => {
  const context = toContext()
  const projection = toProjection('model')
  using parseEnrichments = spy(context, 'parseEnrichments')

  context.toModelContentSettings({ ref: pet, projection })
  context.toModelContentSettings({ ref: pet, projection })
  context.toModelContentSettings({ ref: pet, projection, options: { suffix: 'Input' } })

  assertSpyCalls(parseEnrichments, 3)
})

Deno.test('a second run works out its own name and path', () => {
  const projection = toProjection('model')

  const toExportPath = (generatedSuffix: string) =>
    toContext({ generatedSuffix }).toModelContentSettings({ ref: pet, projection }).exportPath

  assertEquals(toExportPath('.first').endsWith('.first.ts'), true)
  assertEquals(toExportPath('.second').endsWith('.second.ts'), true)
})
