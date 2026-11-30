import { assertEquals } from '@std/assert'
import { EnrichmentAudit, hasVariantEnrichment } from './EnrichmentAudit.ts'
import type { EnrichmentWarning } from './EnrichmentWarning.ts'

const OPERATION_GEN = { id: 'form-gen', type: 'oasOperation' as const }
const MODEL_GEN = { id: 'model-gen', type: 'model' as const }

Deno.test('EnrichmentAudit - report deduplicates on (type, path)', () => {
  const audit = new EnrichmentAudit()

  const warning: EnrichmentWarning = {
    level: 'warning',
    type: 'UNKNOWN_ENRICHMENT_KEY',
    path: ['form-gen', '/pets', 'post', 'main', 'submitLabl'],
    message: 'unknown key'
  }

  // The same lookup repeats once per insert call — the warning must not.
  audit.report(warning)
  audit.report({ ...warning })

  const warnings = audit.finalize({
    enrichments: undefined,
    generators: [OPERATION_GEN],
    skippedGeneratorIds: []
  })

  assertEquals(warnings.length, 1)
})

Deno.test('EnrichmentAudit - insert-only peer slice with consumed reads is not flagged', () => {
  // A peer reached only via insertOperation has no entry of its own, so
  // its id is not in the run's generator set — but its projection statics
  // consumed the slice, which marks it live.
  const audit = new EnrichmentAudit()
  audit.consume(['@peer/gen-query', '/pets', 'post', 'main'])

  const warnings = audit.finalize({
    enrichments: {
      '@peer/gen-query': { '/pets': { post: { main: { staleTime: 5000 } } } }
    },
    generators: [OPERATION_GEN],
    skippedGeneratorIds: []
  })

  assertEquals(warnings, [])
})

Deno.test('EnrichmentAudit - unknown id with no consumed reads is flagged', () => {
  const audit = new EnrichmentAudit()

  const warnings = audit.finalize({
    enrichments: {
      '@peer/gen-query': { '/pets': { post: { main: {} } } }
    },
    generators: [OPERATION_GEN],
    skippedGeneratorIds: []
  })

  assertEquals(warnings.length, 1)
  assertEquals(warnings[0].type, 'UNKNOWN_GENERATOR_ID')
  assertEquals(warnings[0].path, ['@peer/gen-query'])
})

Deno.test('EnrichmentAudit - consumption is prefix-closed', () => {
  // Consuming a leaf marks every ancestor block consumed, so leaf-level
  // reads (projection statics) and block-level reads (dispatch loops)
  // land in one namespace.
  const audit = new EnrichmentAudit()
  audit.consume(['model-gen', 'User', 'main'])

  const warnings = audit.finalize({
    enrichments: { 'model-gen': { User: { main: { readonly: true } } } },
    generators: [MODEL_GEN],
    skippedGeneratorIds: []
  })

  assertEquals(warnings, [])
})

Deno.test('EnrichmentAudit - zero-subject generator with only a _generator key stays silent', () => {
  // The generator consumed nothing (no subjects of its type in the
  // document) but its slot holds only the reserved run-constant key —
  // there is no subject entry to be dead, so no warning.
  const audit = new EnrichmentAudit()

  const warnings = audit.finalize({
    enrichments: { 'form-gen': { _generator: { basePackage: 'com.example' } } },
    generators: [OPERATION_GEN],
    skippedGeneratorIds: []
  })

  assertEquals(warnings, [])
})

Deno.test('EnrichmentAudit - malformed (non-record) generator slice is left to structural validation', () => {
  const audit = new EnrichmentAudit()
  audit.consume(['form-gen', '/pets', 'post'])

  const warnings = audit.finalize({
    // deno-lint-ignore no-explicit-any -- deliberately malformed
    enrichments: { 'form-gen': 'not-a-record' } as any,
    generators: [OPERATION_GEN],
    skippedGeneratorIds: []
  })

  assertEquals(warnings, [])
})

// A skipped generator takes no subject of its own. Another generator can
// insert its definitions, and each insert reads `[id, subject, variant]` and
// `[id, _generator]`, whether the slice holds a value there or not.
const insertPet = (audit: EnrichmentAudit): void => {
  audit.consume(['model-gen', 'Pet', 'main'])
  audit.consume(['model-gen', '_generator'])
}

Deno.test('EnrichmentAudit - a skipped generator whose every entry was read gives no line', () => {
  const audit = new EnrichmentAudit()
  insertPet(audit)

  const warnings = audit.finalize({
    enrichments: { 'model-gen': { Pet: { main: { name: 'Animal' } }, _generator: { prefix: 'Api' } } },
    generators: [MODEL_GEN],
    skippedGeneratorIds: ['model-gen']
  })

  assertEquals(warnings, [])
})

// The trap: the insert of `Pet` marks the generator's id as read. The slice
// holds only `Tag`, which no generator inserted, so no value of it was used.
Deno.test('EnrichmentAudit - a read of a subject that the slice does not hold applies none of a skipped generator’s enrichments', () => {
  const audit = new EnrichmentAudit()
  insertPet(audit)

  const warnings = audit.finalize({
    enrichments: { 'model-gen': { Tag: { main: { name: 'Label' } } } },
    generators: [MODEL_GEN],
    skippedGeneratorIds: ['model-gen']
  })

  assertEquals(
    warnings.map(({ type, level, path }) => ({ type, level, path })),
    [{ type: 'SKIPPED_GENERATOR_ENRICHMENT', level: 'info', path: ['model-gen'] }]
  )
})

// The trap: `Pte` is a mistyped `Pet`. The audit cannot tell it from the
// entry of a model that no generator inserted, so it names the entry.
Deno.test('EnrichmentAudit - a skipped generator in use gets one line for each entry that no read used', () => {
  const audit = new EnrichmentAudit()
  insertPet(audit)

  const warnings = audit.finalize({
    enrichments: {
      'model-gen': {
        Pet: { main: { name: 'Animal' } },
        Pte: { main: { name: 'Animal' } },
        _generator: { prefix: 'Api' }
      }
    },
    generators: [MODEL_GEN],
    skippedGeneratorIds: ['model-gen']
  })

  assertEquals(
    warnings.map(({ type, level, path }) => ({ type, level, path })),
    [{ type: 'SKIPPED_SUBJECT_ENRICHMENT', level: 'info', path: ['model-gen', 'Pte'] }]
  )
})

Deno.test('EnrichmentAudit - an operation entry of a skipped generator is read by its path and method', () => {
  const audit = new EnrichmentAudit()
  audit.consume(['form-gen', '/pets', 'post', 'main'])
  audit.consume(['form-gen', '_generator'])

  const warnings = audit.finalize({
    enrichments: {
      'form-gen': { '/pets': { post: { main: { title: 'New pet' } }, get: { main: { title: 'Pets' } } } }
    },
    generators: [OPERATION_GEN],
    skippedGeneratorIds: ['form-gen']
  })

  assertEquals(
    warnings.map(({ type, path }) => ({ type, path })),
    [{ type: 'SKIPPED_SUBJECT_ENRICHMENT', path: ['form-gen', '/pets', 'get'] }]
  )
})

Deno.test('hasVariantEnrichment - detects declared variants on record blocks only', () => {
  assertEquals(hasVariantEnrichment({ main: {} }, 'main'), true)
  assertEquals(hasVariantEnrichment({ main: {} }, 'customer'), false)
  assertEquals(hasVariantEnrichment(undefined, 'main'), false)
  assertEquals(hasVariantEnrichment('nope', 'main'), false)
  assertEquals(hasVariantEnrichment(['main'], 'main'), false)
})
