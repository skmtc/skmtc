/**
 * Body models that refer to each other, and discriminated unions, through
 * the project's gen-zod and gen-typescript clones (spec R36). Cloudflare's
 * email rules are the real case: a condition is one of several kinds, and a
 * group of conditions is one of them.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { run } from './run.ts'
import { assertNoResultErrors, toDocumentObject } from './support.ts'

const ok = { '200': { description: 'OK' } }
const jsonBody = (ref: string) => ({
  required: true,
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
})
const literal = (value: string) => ({ type: 'string', enum: [value] })

const document = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Rules', version: '1' },
  paths: {
    '/rules': { post: { summary: 'Create a rule', requestBody: jsonBody('Group'), responses: ok } },
    '/pets': { post: { summary: 'Create a pet', requestBody: jsonBody('Pet'), responses: ok } },
    '/shapes': { post: { summary: 'Create a shape', requestBody: jsonBody('Shape'), responses: ok } },
  },
  components: {
    schemas: {
      // Group → Condition → Group: a cycle of two models in two files.
      Group: {
        type: 'object',
        required: ['type', 'conditions'],
        properties: {
          type: literal('group'),
          conditions: { type: 'array', items: { $ref: '#/components/schemas/Condition' } },
          id: { type: 'string', readOnly: true },
        },
      },
      Condition: {
        oneOf: [{ $ref: '#/components/schemas/Scalar' }, { $ref: '#/components/schemas/Group' }],
        discriminator: { propertyName: 'type' },
      },
      Scalar: {
        type: 'object',
        required: ['type', 'field'],
        properties: { type: literal('scalar'), field: { type: 'string' } },
      },
      // Every member an object with a required literal `kind`: zod accepts it.
      Pet: {
        oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }],
        discriminator: { propertyName: 'kind' },
      },
      Cat: { type: 'object', required: ['kind'], properties: { kind: literal('cat') } },
      Dog: { type: 'object', required: ['kind'], properties: { kind: literal('dog') } },
      // `Square.kind` is any string: zod cannot read a value from it.
      Shape: {
        oneOf: [{ $ref: '#/components/schemas/Circle' }, { $ref: '#/components/schemas/Square' }],
        discriminator: { propertyName: 'kind' },
      },
      Circle: { type: 'object', required: ['kind'], properties: { kind: literal('circle') } },
      Square: { type: 'object', required: ['kind'], properties: { kind: { type: 'string' } } },
    },
  },
}, 'recursion document')

const { artifacts, manifest } = run({ document })

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('a cycle of two models in two files: each file imports the other, both references are deferred, and only the first constructed is annotated', () => {
  assertNoResultErrors(manifest)

  const group = artifacts['src/types/Group.generated.ts']
  const condition = artifacts['src/types/Condition.generated.ts']

  // Group is built first (the body refers to it), so Condition's reference
  // back to it is the deferred one, and Group's export is annotated with
  // gen-typescript's type, written to the same file.
  assertStringIncludes(group, `export const group: z.ZodType<Group> = z.object({`)
  assertStringIncludes(group, `export type Group = {`)
  assertStringIncludes(condition, `z.lazy(() => group)`)
  // Group → Condition is inside the cycle too, so it is deferred as well:
  // either file can be the first one loaded (see test/e2e/cycle.e2e.ts).
  assertStringIncludes(group, `conditions: z.array(z.lazy(() => condition))`)
  // The trap: the back-reference crosses files. Before core's toModelRef,
  // nothing imported `group` (or `Group`) here.
  assertStringIncludes(condition, `import {group, type Group} from '@/types/Group.generated.ts'`)
  // Condition is not annotated: it infers its type from Group's.
  assertStringIncludes(condition, `export const condition = `)
  // No model is `any`.
  assertEquals(Object.values(artifacts).some((file) => file.includes('ZodTypeAny')), false)
})

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('a model in no cycle infers its type and refers to its peers directly', () => {
  const scalar = artifacts['src/types/Scalar.generated.ts']

  assertStringIncludes(scalar, `export const scalar = z.object({`)
  assertStringIncludes(artifacts['src/types/Condition.generated.ts'], `z.union([scalar, z.lazy(() => group)])`)
})

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('a discriminated union stays one only when the discriminator picks each member, and no member is lazy', () => {
  assertStringIncludes(artifacts['src/types/Pet.generated.ts'], `z.discriminatedUnion("kind", [cat, dog])`)
  // The trap: zod 4 parses a z.lazy member, but its type has no discriminator
  // when it points at a model typed z.ZodType<T>, so deno check fails (test/e2e/cycle.e2e.ts).
  assertEquals(artifacts['src/types/Condition.generated.ts'].includes('discriminatedUnion'), false)
  // The trap: Shape's square allows any string for `kind`, so z.discriminatedUnion would throw.
  assertStringIncludes(artifacts['src/types/Shape.generated.ts'], `z.union([circle, square])`)
})

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('the type for an annotation leaves out readOnly properties, as the schema does', () => {
  const group = artifacts['src/types/Group.generated.ts']

  // z.ZodType<Group> only type-checks when the schema and the type agree.
  assertEquals(group.includes('id'), false)
})
