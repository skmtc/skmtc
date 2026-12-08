/**
 * Keywords next to a reference in a one-member `allOf`
 * (`{ allOf: [{ $ref: Name }], minLength: 3 }`), through the project's gen-zod
 * clone. Every site refers to the model by name. A site whose keywords change
 * which values it accepts adds them there, as zod checks and added properties;
 * the model keeps its own keywords, and both apply, as in `allOf`. Keywords
 * the target cannot take are left out, with a warning at generate time.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { run } from './run.ts'
import { assertHasResultError, assertNoResultErrors, toDocumentObject } from './support.ts'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const ok = { '200': { description: 'OK' } }
const jsonBody = (name: string) => ({ required: true, content: { 'application/json': { schema: ref(name) } } })

const document = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Pools', version: '1' },
  paths: { '/pools': { post: { summary: 'Create a pool', requestBody: jsonBody('NewPool'), responses: ok } } },
  components: {
    schemas: {
      Name: { type: 'string', maxLength: 50 },
      Tags: { type: 'array', items: { type: 'string' } },
      Owner: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      // Components written as a one-member allOf: each is its own model.
      ShortName: { allOf: [ref('Name')], minLength: 2 },
      TinyName: { allOf: [ref('ShortName')], maxLength: 5 },
      MaybeName: { allOf: [ref('Name')], nullable: true },
      NewPool: {
        type: 'object',
        required: ['name'],
        properties: {
          name: ref('Name'),
          nick: { allOf: [ref('Name')], nullable: true, minLength: 3 },
          motto: { allOf: [ref('Name')], description: 'A motto.' },
          tags: { allOf: [ref('Tags')], minLength: 2 },
          owner: { allOf: [ref('Owner')], required: ['email'], properties: { email: { type: 'string' } } },
          short: ref('ShortName'),
          tiny: ref('TinyName'),
          maybe: ref('MaybeName'),
        },
      },
    },
  },
}, 'pools document')

const { artifacts, manifest, logs } = run({ document })
const newPool = artifacts['src/types/NewPool.generated.ts']

Deno.test('a site whose keywords change its values adds them to the model by name', () => {
  assertNoResultErrors(manifest)

  // This site's minLength and nullable; Name keeps its maxLength.
  assertStringIncludes(newPool, `nick: name.check(z.minLength(3)).nullable().optional()`)
  // The trap: the shared Name keeps its own values for every other site.
  assertStringIncludes(artifacts['src/types/Name.generated.ts'], `export const name = z.string().max(50)`)
  assertStringIncludes(newPool, `name: name,`)
})

Deno.test('a site whose keywords only describe it refers to the model by name', () => {
  assertStringIncludes(newPool, `motto: name.optional()`)
})

Deno.test('an object site adds its properties and required names to the model by name', () => {
  assertStringIncludes(newPool, `owner: owner.and(z.object({email: z.string()})).optional()`)
  assertStringIncludes(artifacts['src/types/Owner.generated.ts'], `export const owner = z.object({id: z.string()})`)
  assertStringIncludes(artifacts['src/cli/pools/create.generated.ts'], `'--owner-email <value>'`)
})

Deno.test('a keyword the target cannot take is left out, with a warning when the site renders', () => {
  assertStringIncludes(newPool, `tags: tags.optional()`)

  const warnings = logs.filter(({ level }) => level === 'WARN').map(({ message }) => message)

  // Once for the schema of the check, and once for the type of the SDK's request function.
  assertEquals([...new Set(warnings)], [
    'The keywords minLength next to the reference to #/components/schemas/Tags at parse:components:schemas:NewPool:properties:tags:allOf do not fit its target and are left out.',
  ])
})

Deno.test('a component with keywords next to its reference is one step to the target, with those keywords', () => {
  assertStringIncludes(artifacts['src/types/ShortName.generated.ts'], `export const shortName = z.string().min(2).max(50)`)
  // One step from TinyName is ShortName, itself a reference with keywords:
  // the step carries both sites' keywords, TinyName's winning, onto Name.
  assertStringIncludes(artifacts['src/types/TinyName.generated.ts'], `export const tinyName = name.check(z.minLength(2), z.maxLength(5))`)
  // The trap: one step from a nullable alias used to drop `nullable`.
  assertStringIncludes(artifacts['src/types/MaybeName.generated.ts'], `export const maybeName = z.string().max(50).nullable()`)
  assertStringIncludes(newPool, `tiny: tinyName.optional()`)
})

const nodes = (next: Record<string, unknown>) =>
  toDocumentObject({
    openapi: '3.0.3',
    info: { title: 'Nodes', version: '1' },
    paths: { '/nodes': { post: { summary: 'Create a node', requestBody: jsonBody('Node'), responses: ok } } },
    components: { schemas: { Node: { type: 'object', properties: { next: { allOf: [ref('Node')], ...next } } } } },
  }, 'nodes document')

Deno.test('a site inside its own model refers to the model by name, so it ends', () => {
  const { artifacts, manifest } = run({ document: nodes({ properties: { label: { type: 'string' } } }) })

  assertNoResultErrors(manifest)
  // The trap: an inline copy of Node.next holds Node.next again, without end.
  assertStringIncludes(
    artifacts['src/types/Node.generated.ts'],
    `get next() { return node.and(z.object({label: z.string().optional()})).optional() }`,
  )
})

Deno.test('a keyword with no form next to a name fails the run, and says where', () => {
  const failed = run({ document: nodes({ minProperties: 1 }) })

  assertHasResultError(failed.manifest)

  const errors = failed.logs
    .filter(({ level }) => level === 'ERROR')
    .map(({ error, message }) => error?.message ?? message)

  assertStringIncludes(
    errors.join('\n'),
    'The keywords minProperties next to the reference to #/components/schemas/Node at parse:components:schemas:Node:properties:next:allOf change its values, and this generator has no form for them next to a name yet.',
  )
})
