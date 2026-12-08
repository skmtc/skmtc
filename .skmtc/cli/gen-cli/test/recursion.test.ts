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

Deno.test('a cycle of two models in two files: each file imports the other, the property in the cycle is a getter, and the union is lazy and annotated', () => {
  assertNoResultErrors(manifest)

  const group = artifacts['src/types/Group.generated.ts']
  const condition = artifacts['src/types/Condition.generated.ts']

  // Both references are inside the cycle, so both are deferred: either file
  // can be the first one loaded (see test/e2e/cycle.e2e.ts). Group's is
  // deferred by its property, as a getter, and infers its type.
  assertStringIncludes(group, `export const group = z.object({type: z.literal("group"), get conditions() { return z.array(condition) }})`)
  // Condition's union has no property on the way, so the whole model is
  // lazy, and annotated with gen-typescript's type, which needs Group's.
  assertStringIncludes(condition, `export const condition: z.ZodType<Condition> = z.lazy(() => z.union([scalar, group]))`)
  assertStringIncludes(group, `export type Group = {`)
  // The trap: the back-reference crosses files. Before core's toModelRef,
  // nothing imported `group` (or `Group`) here.
  assertStringIncludes(condition, `import {type Group, group} from '@/types/Group.generated.ts'`)
  // No model is `any`.
  assertEquals(Object.values(artifacts).some((file) => file.includes('ZodTypeAny')), false)
})

Deno.test('a model in no cycle infers its type and refers to its peers directly', () => {
  const scalar = artifacts['src/types/Scalar.generated.ts']

  assertStringIncludes(scalar, `export const scalar = z.object({`)
  assertStringIncludes(artifacts['src/types/Condition.generated.ts'], `z.union([scalar, group])`)
})

Deno.test('a discriminated union stays one only when the discriminator picks each member, and no member is in a cycle', () => {
  assertStringIncludes(artifacts['src/types/Pet.generated.ts'], `z.discriminatedUnion("kind", [cat, dog])`)
  // The trap: zod 4 parses a member inside a cycle, but its type has no
  // discriminator when it runs through a model typed z.ZodType<T>, so deno
  // check fails (test/e2e/cycle.e2e.ts).
  assertEquals(artifacts['src/types/Condition.generated.ts'].includes('discriminatedUnion'), false)
  // The trap: Shape's square allows any string for `kind`, so z.discriminatedUnion would throw.
  assertStringIncludes(artifacts['src/types/Shape.generated.ts'], `z.union([circle, square])`)
})

Deno.test('the type for an annotation leaves out readOnly properties, as the schema does', () => {
  const group = artifacts['src/types/Group.generated.ts']

  // z.ZodType<Condition> holds Group's type, and only type-checks when the
  // schema and the type agree.
  assertEquals(group.includes('id'), false)
})
