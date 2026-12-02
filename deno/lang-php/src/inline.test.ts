/**
 * `findInlineType` and `toGeneratedPath` through the real pipeline: a model
 * projection declares a class for each inline object of its properties.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { type EmptyEnrichments, emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import type { ClientSettings } from '@skmtc/core/Settings'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { createClass } from '@/src/createIdentifier.ts'
import { findInlineType } from '@/src/findInlineType.ts'
import { PhpClassValue } from '@/src/PhpClassValue.ts'
import { PhpName } from '@/src/PhpName.ts'
import { PhpSnippet } from '@/src/PhpSnippet.ts'
import { defineAndRegister } from '@/src/register.ts'
import { toGeneratedPath } from '@/src/toGeneratedPath.ts'
import { toPhpModelProjectionBase } from '@/src/toPhpModelProjectionBase.ts'

const ID = '@test/gen-php-inline'

const inline = { type: 'object', properties: { city: { type: 'string' } } }

/** Two walks of the property `ship_to` give one class. */
const oneSchema = {
  Order: { type: 'object', properties: { ship_to: inline } },
}

/** `ship_to` and `shipTo` are two schemas, and both give the name `OrderShipTo`. */
const twoSchemas = {
  Order: { type: 'object', properties: { ship_to: inline, shipTo: inline } },
}

const ModelBase = toPhpModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new PhpName(ref.refName).toClassName(),
  toIdentifierType: () => ({ type: 'class' }),
  toExportPath({ ref, enrichments, variant }) {
    return `@/Model/${this.toIdentifierName({ ref, enrichments, variant })}.php`
  },
})

/** The definitions that each walk of an inline object got. */
const found: unknown[] = []

class InlineClass extends PhpSnippet {
  value = new PhpClassValue({ members: [] })

  override toString(): string {
    return `${this.value}`
  }
}

class OrderModel extends ModelBase {
  value = new PhpClassValue({ members: [] })

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const { context, ref } = args
    const schema = context.resolveSchemaRefOnce(ref)
    const properties = schema.type === 'object' ? schema.properties ?? {} : {}
    const owner = new PhpName(this.settings.identifier.name)

    // Each property is walked twice, as two files that refer to one schema walk it.
    Object.entries({ ...properties }).concat(Object.entries({ ...properties })).forEach(
      ([key, property]) => {
        const name = owner.with(key).toClassName()
        const destinationPath = toGeneratedPath(context, `@/Model/${name}.php`)
        const stackTrail = 'stackTrail' in property ? property.stackTrail : new StackTrail()

        const existing = findInlineType(context, { name, stackTrail, destinationPath })

        found.push(existing)

        existing ?? defineAndRegister(context, {
          identifier: createClass(name),
          value: new InlineClass({ context, stackTrail: stackTrail.clone() }),
          destinationPath,
        })
      },
    )
  }

  override toString(): string {
    return `${this.value}`
  }
}

const entry = toModelEntry<EmptyEnrichments>({
  id: ID,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [OrderModel],
  transform({ context, ref }) {
    context.insertModel(OrderModel, ref)
  },
})

const generate = (schemas: unknown, settings: ClientSettings) =>
  toArtifacts({
    traceId: 'lang-php-inline-test',
    spanId: 'lang-php-inline-test',
    // The document is a plain literal; its type is asserted here, in test code.
    document: {
      type: 'oas',
      value: {
        openapi: '3.0.3',
        info: { title: 'Test', version: '1.0.0' },
        paths: {},
        components: { schemas },
      } as never,
    },
    settings,
    stackTrail: new StackTrail(['lang-php', 'test']),
    // The cast bridges the caller-chosen EnrichmentType generic. Test only.
    toGeneratorConfigMap: (() => ({ [ID]: entry })) as Parameters<
      typeof toArtifacts
    >[0]['toGeneratorConfigMap'],
    startAt: Date.now(),
    silent: true,
  })

Deno.test('findInlineType gives the second walk of a schema the class of the first', () => {
  found.length = 0

  const { artifacts } = generate(oneSchema, { basePath: './src', generatedSuffix: '' })

  assertEquals(Object.keys(artifacts).toSorted(), [
    'src/Model/Order.php',
    'src/Model/OrderShipTo.php',
  ])
  assertEquals(found.length, 2)
  assertEquals(found[0], undefined)
  assertEquals(found[1] === undefined, false)
})

Deno.test('findInlineType fails the run for a second schema with the name, and names both', () => {
  const { artifacts, manifest } = generate(twoSchemas, { basePath: './src', generatedSuffix: '' })

  assertEquals(Object.keys(artifacts), [])
  assertStringIncludes(
    JSON.stringify(manifest.parseIssues),
    "has two schemas for the class 'OrderShipTo': the schema at '#/components/schemas/Order/properties/ship_to', and the inline schema at '#/components/schemas/Order/properties/shipTo'",
  )
})

Deno.test('toGeneratedPath adds the suffix of the settings, and the default with none', () => {
  const byDefault = generate(oneSchema, { basePath: './src' })

  assertEquals(Object.keys(byDefault.artifacts).toSorted(), [
    'src/Model/Order.generated.php',
    'src/Model/OrderShipTo.generated.php',
  ])

  const withNone = generate(oneSchema, { basePath: './src', generatedSuffix: '' })

  assertEquals(Object.keys(withNone.artifacts).toSorted(), [
    'src/Model/Order.php',
    'src/Model/OrderShipTo.php',
  ])
})
