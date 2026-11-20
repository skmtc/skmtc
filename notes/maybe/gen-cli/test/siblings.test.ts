/**
 * Keywords next to a reference in a one-member `allOf`
 * (`{ allOf: [{ $ref: Name }], minLength: 3 }`), through the project's gen-zod
 * clone. A site whose keywords change which values it accepts renders inline,
 * from the copy `resolve()` makes; a site whose keywords only describe it
 * refers to the model by name. Keywords the target cannot take are left out,
 * with a warning at generate time.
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

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('a site whose keywords change its values renders inline, with the model\'s own keywords too', () => {
  assertNoResultErrors(manifest)

  // Name's maxLength, this site's minLength and nullable.
  assertStringIncludes(newPool, `nick: z.string().min(3).max(50).nullable().optional()`)
  // The trap: the shared Name keeps its own values for every other site.
  assertStringIncludes(artifacts['src/types/Name.generated.ts'], `export const name = z.string().max(50)`)
  assertStringIncludes(newPool, `name: name,`)
})

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('a site whose keywords only describe it refers to the model by name', () => {
  assertStringIncludes(newPool, `motto: name.optional()`)
})

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('an object site adds its properties and required names, and its model is not written', () => {
  assertStringIncludes(newPool, `owner: z.object({id: z.string(), email: z.string()}).optional()`)
  // Nothing refers to Owner by name, so it has no file.
  assertEquals(artifacts['src/types/Owner.generated.ts'], undefined)
  assertStringIncludes(artifacts['src/cli/pools/create.generated.ts'], `'--owner-email <value>'`)
})

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('a keyword the target cannot take is left out, with a warning when the site renders', () => {
  assertStringIncludes(newPool, `tags: tags.optional()`)

  const warnings = logs.filter(({ level }) => level === 'WARN').map(({ message }) => message)

  assertEquals(warnings, [
    'The keywords minLength next to the reference to #/components/schemas/Tags at parse:components:schemas:NewPool:properties:tags:allOf do not fit its target and are left out.',
  ])
})

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('a component with keywords next to its reference is one step to the target, with those keywords', () => {
  assertStringIncludes(artifacts['src/types/ShortName.generated.ts'], `export const shortName = z.string().min(2).max(50)`)
  // One step from TinyName is ShortName, itself a reference with keywords:
  // the step carries both sites' keywords, TinyName's winning.
  assertStringIncludes(artifacts['src/types/TinyName.generated.ts'], `export const tinyName = z.string().min(2).max(5)`)
  // The trap: one step from a nullable alias used to drop `nullable`.
  assertStringIncludes(artifacts['src/types/MaybeName.generated.ts'], `export const maybeName = z.string().max(50).nullable()`)
  assertStringIncludes(newPool, `tiny: tinyName.optional()`)
})

const loop = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Nodes', version: '1' },
  paths: { '/nodes': { post: { summary: 'Create a node', requestBody: jsonBody('Node'), responses: ok } } },
  components: {
    schemas: {
      Node: { type: 'object', properties: { next: { allOf: [ref('Node')], minProperties: 1 } } },
    },
  },
}, 'loop document')

// Ignored: clone-only behavior. This test pins what the cli-sandbox's gen-zod
// and gen-typescript clones do; gen-cli now runs on the stock generators.
Deno.test.ignore('an inline site that would reach its own model again fails the run, and says why', () => {
  const failed = run({ document: loop })

  assertHasResultError(failed.manifest)
  // The trap: inlining Node.next inlines Node.next again, without end.
  assertEquals(failed.artifacts, {})

  const errors = failed.logs
    .filter(({ level }) => level === 'ERROR')
    .map(({ error, message }) => error?.message ?? message)

  assertStringIncludes(
    errors.join('\n'),
    'The keywords next to the reference to #/components/schemas/Node at parse:components:schemas:Node:properties:next:allOf change its values, and an inline copy would reach the same model again.',
  )
})
