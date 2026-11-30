import { assertEquals, assertThrows } from '@std/assert'
import * as log from '@std/log'
import { spy } from '@std/testing/mock'
import * as v from 'valibot'
import { GenerateContext } from '@/context/GenerateContext.ts'
import { OasDocument } from '@/oas/document/Document.ts'
import { toStackOf } from '@/test/toStackOf.ts'
import { emptyEnrichmentSchema } from '@/types/Enrichments.ts'
import type { ClientSettings } from '@/types/Settings.ts'

const formSchema = v.object({
  subject: v.optional(
    v.object({
      title: v.optional(v.string()),
      submitLabel: v.optional(v.string())
    })
  ),
  generator: v.optional(v.object({ basePackage: v.optional(v.string()) })),
  stack: v.optional(v.object({ theme: v.optional(v.string()) }))
})

const GENERATOR_ID = '@test/gen-form'

/** The real context, and the warnings it reports. */
const toContext = (settings: ClientSettings | undefined) => {
  const context = new GenerateContext({
    document: { type: 'oas', value: new OasDocument() },
    settings,
    // An unconfigured named logger has no handlers, so it is silent.
    logger: log.getLogger('parse-enrichments-test-silent'),
    captureCurrentResult: () => {},
    toGeneratorConfigMap: toStackOf([])
  })
  const report = spy(context, 'reportEnrichmentWarning')

  return { context, toWarnings: () => report.calls.map(({ args: [warning] }) => warning) }
}

const parseWith = <EnrichmentType>(
  settings: ClientSettings | undefined,
  schema: v.GenericSchema<EnrichmentType>
) => {
  const { context, toWarnings } = toContext(settings)
  const parsed = context.parseEnrichments({
    generatorId: GENERATOR_ID,
    subjectPath: ['/pets', 'post', 'main'],
    schema
  })

  return { parsed, warnings: toWarnings() }
}

const parseFor = (settings: ClientSettings | undefined) => parseWith(settings, formSchema)

Deno.test('parseEnrichments - valid config parses and emits no warnings', () => {
  const { warnings, parsed } = parseFor({
    enrichments: {
      [GENERATOR_ID]: {
        '/pets': { post: { main: { title: 'New Pet', submitLabel: 'Create' } } }
      }
    }
  })

  assertEquals(parsed.subject, { title: 'New Pet', submitLabel: 'Create' })
  assertEquals(warnings, [])
})

Deno.test('parseEnrichments - misspelled optional subject key warns with the full routing path', () => {
  const { warnings, parsed } = parseFor({
    enrichments: {
      [GENERATOR_ID]: {
        '/pets': { post: { main: { submitLabl: 'Create' } } }
      }
    }
  })

  // The key was dropped by the parse — the generator sees the default.
  assertEquals(parsed.subject, {})

  assertEquals(warnings.length, 1)
  const [warning] = warnings
  assertEquals(warning.type, 'UNKNOWN_ENRICHMENT_KEY')
  assertEquals(warning.level, 'warning')
  assertEquals(warning.path, [GENERATOR_ID, '/pets', 'post', 'main', 'submitLabl'])
  assertEquals(warning.suggestion, 'submitLabel')
  assertEquals(
    warning.message,
    `unknown enrichment key 'submitLabl' at ` +
      `'${GENERATOR_ID} → /pets → post → main' — ignored (did you mean 'submitLabel'?)`
  )
})

Deno.test('parseEnrichments - unknown generator-scope key warns under _generator', () => {
  const { warnings } = parseFor({
    enrichments: {
      [GENERATOR_ID]: {
        _generator: { basePackge: 'com.example' }
      }
    }
  })

  assertEquals(warnings.length, 1)
  assertEquals(warnings[0].path, [GENERATOR_ID, '_generator', 'basePackge'])
  assertEquals(warnings[0].suggestion, 'basePackage')
})

Deno.test('parseEnrichments - stack scope is exempt from unknown-key detection', () => {
  // The stack leaf is a shared bag: each generator declares only the
  // fields it reads, so keys owned by other generators must not warn.
  const { warnings } = parseFor({
    enrichments: {
      _stack: { theme: 'dark', someOtherGeneratorsField: true }
    }
  })

  assertEquals(warnings, [])
})

const FIX_LINE = `Enrichments for '${GENERATOR_ID}' do not match its enrichment schema. Fix them in skmtc.config.json (settings.enrichments):`

Deno.test('parseEnrichments - a wrong-typed value throws, naming its place in skmtc.config.json', () => {
  assertThrows(
    () =>
      parseFor({
        enrichments: {
          [GENERATOR_ID]: {
            '/pets': { post: { main: { title: 123 } } }
          }
        }
      }),
    Error,
    `${FIX_LINE}\n- '${GENERATOR_ID} → /pets → post → main → title': Invalid type: Expected string but received 123`
  )
})

Deno.test('parseEnrichments - every wrong value is listed, not only the first', () => {
  const error = assertThrows(() =>
    parseFor({
      enrichments: {
        [GENERATOR_ID]: {
          '/pets': { post: { main: { title: 123, submitLabel: false } } }
        }
      }
    })
  )

  assertEquals(
    error instanceof Error ? error.message : undefined,
    [
      FIX_LINE,
      `- '${GENERATOR_ID} → /pets → post → main → title': Invalid type: Expected string but received 123`,
      `- '${GENERATOR_ID} → /pets → post → main → submitLabel': Invalid type: Expected string but received false`
    ].join('\n')
  )
})

Deno.test('parseEnrichments - a value where the generator reads none says to remove it', () => {
  const settings = {
    enrichments: { [GENERATOR_ID]: { '/pets': { post: { main: { title: 'New Pet' } } } } }
  }

  assertThrows(
    () => parseWith(settings, emptyEnrichmentSchema),
    Error,
    `- '${GENERATOR_ID} → /pets → post → main': '${GENERATOR_ID}' reads no enrichments here. Remove the value.`
  )
})

Deno.test('parseEnrichments - wrong run-constant values name _generator and _stack', () => {
  const error = assertThrows(() =>
    parseFor({
      enrichments: {
        [GENERATOR_ID]: { _generator: { basePackage: 5 } },
        _stack: { theme: 1 }
      }
    })
  )

  assertEquals(
    error instanceof Error ? error.message : undefined,
    [
      FIX_LINE,
      `- '${GENERATOR_ID} → _generator → basePackage': Invalid type: Expected string but received 5`,
      `- '_stack → theme': Invalid type: Expected string but received 1`
    ].join('\n')
  )
})

Deno.test('parseEnrichments - empty schema with no config parses to the all-undefined umbrella', () => {
  const { parsed, warnings } = parseWith(undefined, emptyEnrichmentSchema)

  assertEquals(parsed, { subject: undefined, generator: undefined, stack: undefined })
  assertEquals(warnings, [])
})
