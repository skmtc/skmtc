import { assertEquals, assertStringIncludes } from '@std/assert'
import { lint, messagesFrom } from '../test/lint.ts'

const RULE = 'no-undefined-maybe'

// Each of these type-checks and gives the wrong answer:
// a Maybe field is `nothing`, an object, when the document leaves it out.
Deno.test('no-undefined-maybe: flags a comparison with undefined, on either side', () => {
  const messages = messagesFrom(
    RULE,
    `const a = schema.description === undefined
     const b = undefined !== schema.example
     const c = schema.format == void 0`
  )
  assertEquals(messages.length, 3)
  assertStringIncludes(messages[0] ?? '', 'schema.description is a Maybe field')
})

Deno.test('no-undefined-maybe: flags ?? and ??=', () => {
  const messages = messagesFrom(
    RULE,
    `const a = schema.default ?? 'none'
     this.minLength ??= 0`
  )
  assertEquals(messages.length, 2)
  assertStringIncludes(messages[0] ?? '', '?? never takes the fallback')
})

Deno.test('no-undefined-maybe: flags an optional chain on the field', () => {
  const messages = messagesFrom(RULE, `const a = schema.pattern?.length`)
  assertEquals(messages.length, 1)
  assertStringIncludes(messages[0] ?? '', '?. reads the property of nothing')
})

Deno.test('no-undefined-maybe: flags the field read as a condition', () => {
  const messages = messagesFrom(
    RULE,
    `if (schema.title) { run() }
     const a = schema.enums ? one : two
     const b = !operation.summary
     const c = schema.maximum && limit
     while (node.description) { next() }`
  )
  assertEquals(messages.length, 5)
  assertStringIncludes(messages[0] ?? '', 'always true')
})

Deno.test('no-undefined-maybe: flags the fields of an operation and of a type system value', () => {
  const messages = messagesFrom(
    RULE,
    `const a = operation.requestBody !== undefined
     const b = operation.operationId ?? 'unnamed'
     const c = operation.externalDocs ? one : two
     const d = operation.pathItem?.servers
     const e = union.discriminator?.propertyName
     const f = !object.objectProperties
     const g = object.recordProperties && one
     if (identifier.typeName) { run() }`
  )
  assertEquals(messages.length, 8)
})

Deno.test("no-undefined-maybe: flags a prose field compared with ''", () => {
  const messages = messagesFrom(RULE, `const a = operation.summary === ''`)
  assertEquals(messages.length, 1)
  assertStringIncludes(messages[0] ?? '', "against '' never matches")
})

Deno.test('no-undefined-maybe: silent on the correct tests', () => {
  const source = `const a = Nothing.is(schema.description)
    const b = Array.isArray(schema.enums)
    const c = schema.default === null
    const d = Maybe.fromUndefined(modifiers.description)
    const e = schema?.description
    const f = \`\${schema.description}\``
  assertEquals(lint(RULE, source), [])
})

Deno.test('no-undefined-maybe: silent on ?? after an optional chain, where the object can be absent', () => {
  const source = `const a = document?.info.description ?? nothing
    const b = document?.servers ?? []
    const c = webhook?.pathItem ?? nothing`
  assertEquals(lint(RULE, source), [])
})

Deno.test('no-undefined-maybe: silent on a field the rule does not list, and on computed access', () => {
  const source = `const a = schema.items === undefined
    const b = schema['description'] === undefined
    const c = options.alias ?? name`
  assertEquals(lint(RULE, source), [])
})

Deno.test("no-undefined-maybe: silent on '' for a field that is not prose", () => {
  assertEquals(lint(RULE, `const a = schema.format === ''`), [])
})

Deno.test('no-undefined-maybe: one report for a field inside a negated condition', () => {
  assertEquals(lint(RULE, `if (!schema.description) { run() }`).length, 1)
})

Deno.test('no-undefined-maybe: silent in test files', () => {
  assertEquals(lint(RULE, `const a = schema.description === undefined`, '/g/src/V.test.ts'), [])
})
