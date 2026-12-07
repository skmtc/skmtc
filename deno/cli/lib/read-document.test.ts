import { assertEquals, assertRejects } from '@std/assert'
import { DocumentError, isOasDocument, readDocument } from '@/lib/read-document.ts'

Deno.test('readDocument reads YAML as YAML 1.2', async () => {
  const document = [
    'openapi: 3.1.0',
    'x-date: 2024-01-15',
    'x-yes: yes',
    'x-old: 017',
    'x-oct: 0o17',
    'x-hex: 0x1F',
    'x-max: .inf',
    'x-base: &base { a: 1 }',
    'x-merged:',
    '  <<: *base',
    '  b: 2',
    'paths:',
    '  /pets:',
    '    get:',
    '      responses:',
    '        200: { description: ok }',
    ''
  ].join('\n')

  assertEquals(await readDocument(document), {
    openapi: '3.1.0',
    'x-date': '2024-01-15',
    'x-yes': 'yes',
    'x-old': 17,
    'x-oct': 15,
    'x-hex': 31,
    'x-max': null,
    'x-base': { a: 1 },
    'x-merged': { a: 1, b: 2 },
    paths: { '/pets': { get: { responses: { '200': { description: 'ok' } } } } }
  })
})

Deno.test('readDocument reads text that starts with { as JSON', async () => {
  assertEquals(await readDocument(' {"openapi":"3.1.0","x-date":"2024-01-15"}'), {
    openapi: '3.1.0',
    'x-date': '2024-01-15'
  })
  await assertRejects(() => readDocument('{a: 1}'), SyntaxError)
})

Deno.test('readDocument refuses YAML that it cannot read, with the line', async () => {
  const twice = await assertRejects(() => readDocument('a: 1\nb: 2\na: 3\n'), DocumentError)
  const two = await assertRejects(() => readDocument('a: 1\n---\nb: 2\n'), DocumentError)
  const syntax = await assertRejects(() => readDocument('a: [1\n'), DocumentError)

  assertEquals(twice.message, 'Duplicate key: a (line 3)')
  assertEquals(two.message, 'The text has more than one YAML document (line 2)')
  assertEquals(syntax.message.endsWith('(line 2)'), true)
})

Deno.test('isOasDocument is true for an object with an openapi or a swagger field', () => {
  assertEquals(
    [{ openapi: '3.1.0' }, { swagger: '2.0' }, { info: {} }, ['openapi'], 'openapi', null].map(isOasDocument),
    [true, true, false, false, false, false]
  )
})
