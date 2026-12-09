/**
 * `toGeneratedPath` through the real pipeline: a model projection registers
 * a second file itself, and that file gets the suffix of generated files.
 */
import { assertEquals } from '@std/assert'
import { type EmptyEnrichments, emptyEnrichmentSchema } from '@skmtc/core/Enrichments'
import type { ModelProjectionConstructorArgs } from '@skmtc/core/modelTypes'
import type { ClientSettings } from '@skmtc/core/Settings'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import { toModelEntry } from '@skmtc/core/toModelEntry'
import { createClass } from '@/src/createIdentifier.ts'
import { PhpClassValue } from '@/src/PhpClassValue.ts'
import { PhpName } from '@/src/PhpName.ts'
import { PhpSnippet } from '@/src/PhpSnippet.ts'
import { defineAndRegister } from '@/src/register.ts'
import { toGeneratedPath } from '@/src/toGeneratedPath.ts'
import { toPhpModelProjectionBase } from '@/src/toPhpModelProjectionBase.ts'

const ID = '@test/gen-php-generated-path'

const schemas = {
  Order: { type: 'object', properties: { ship_to: { type: 'string' } } },
}

const ModelBase = toPhpModelProjectionBase<EmptyEnrichments>({
  id: ID,
  toIdentifierName: ({ ref }) => new PhpName(ref.refName).toClassName(),
  toIdentifierType: () => ({ type: 'class' }),
  toExportPath({ ref, enrichments, variant }) {
    return `@/Model/${this.toIdentifierName({ ref, enrichments, variant })}.php`
  },
})

class SecondClass extends PhpSnippet {
  value = new PhpClassValue({ members: [] })

  override toString(): string {
    return `${this.value}`
  }
}

class OrderModel extends ModelBase {
  value = new PhpClassValue({ members: [] })

  constructor(args: ModelProjectionConstructorArgs<EmptyEnrichments>) {
    super(args)

    const { context } = args
    const name = new PhpName(this.settings.identifier.name).with('ship_to').toClassName()

    defineAndRegister(context, {
      identifier: createClass(name),
      value: new SecondClass({ context, stackTrail: new StackTrail() }),
      destinationPath: toGeneratedPath(context, `@/Model/${name}.php`),
    })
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

const generate = (settings: ClientSettings) =>
  toArtifacts({
    traceId: 'lang-php-generated-path-test',
    spanId: 'lang-php-generated-path-test',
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

Deno.test('toGeneratedPath adds the suffix of the settings, and the default with none', () => {
  const byDefault = generate({ basePath: './src' })

  assertEquals(Object.keys(byDefault.artifacts).toSorted(), [
    'src/Model/Order.generated.php',
    'src/Model/OrderShipTo.generated.php',
  ])

  const withNone = generate({ basePath: './src', generatedSuffix: '' })

  assertEquals(Object.keys(withNone.artifacts).toSorted(), [
    'src/Model/Order.php',
    'src/Model/OrderShipTo.php',
  ])
})
