import { assertEquals } from '@std/assert'
import * as log from 'jsr:@std/log@^0.224.0'
import { ParseContext } from '@/context/ParseContext.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { toDocumentFieldsV3 as toDocumentFieldsV30 } from '@/parse/v3-0/document/toDocumentFieldsV3.ts'
import { toDocumentFieldsV3 as toDocumentFieldsV31 } from '@/parse/v3-1/document/toDocumentFieldsV3.ts'
import { toDocumentFieldsV3 as toDocumentFieldsV32 } from '@/parse/v3-2/document/toDocumentFieldsV3.ts'

// OpenAPI 3.0 requires `paths`. A 3.0 document whose `paths` is missing or
// `null` reads as no operations with one MISSING_PATHS warning at `paths`.
// `paths: {}` gives no warning. 3.1 and 3.2 make `paths` optional, so they
// do not warn.

type Logged = { type: string; level: string; message: string; location: string }

const toRecordingContext = () => {
  const context = new ParseContext({
    input: {
      type: 'oas',
      value: { openapi: '3.0.0', info: { title: 't', version: '0' }, paths: {} }
    },
    logger: new log.Logger('test', 'ERROR'),
    silent: true
  })

  const toLogged = (): Logged[] =>
    context.issues.map(({ type, level, message, location }) => ({ type, level, message, location }))

  return { context, toLogged }
}

const info = { title: 'Test API', version: '1.0.0' }

const missingPaths: Logged = {
  type: 'MISSING_PATHS',
  level: 'warning',
  message: 'Document has no paths object; read as no operations',
  location: 'paths'
}

const parse30 = (paths: Record<string, never> | null | undefined) => {
  const { context, toLogged } = toRecordingContext()
  const documentObject = paths === undefined ? { openapi: '3.0.3', info } : { openapi: '3.0.3', info, paths }
  const fields = toDocumentFieldsV30({ documentObject, stackTrail: new StackTrail([]), context })

  return { operations: fields.operations, logged: toLogged() }
}

const parsers = [
  { dialect: '3.1', openapi: '3.1.0', toDocumentFields: toDocumentFieldsV31 },
  { dialect: '3.2', openapi: '3.2.0', toDocumentFields: toDocumentFieldsV32 }
]

Deno.test('3.0 paths missing reads as no operations with one warning', () => {
  const { operations, logged } = parse30(undefined)

  assertEquals(operations, [])
  assertEquals(logged, [missingPaths])
})

Deno.test('3.0 paths null reads as no operations with one warning', () => {
  const { operations, logged } = parse30(null)

  assertEquals(operations, [])
  assertEquals(logged, [missingPaths])
})

Deno.test('3.0 paths {} reads as no operations with no warning', () => {
  const { operations, logged } = parse30({})

  assertEquals(operations, [])
  assertEquals(logged, [])
})

for (const { dialect, openapi, toDocumentFields } of parsers) {
  for (const [label, documentObject] of [
    ['missing', { openapi, info }],
    ['{}', { openapi, info, paths: {} }]
  ] as const) {
    Deno.test(`${dialect} paths ${label} reads as no operations with no warning`, () => {
      const { context, toLogged } = toRecordingContext()
      const fields = toDocumentFields({ documentObject, stackTrail: new StackTrail([]), context })

      assertEquals(fields.operations, [])
      assertEquals(toLogged(), [])
    })
  }
}
