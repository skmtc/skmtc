/**
 * End to end: a CLI whose body models form a cycle across two files, and
 * whose command tree loads them in another order than generation reached
 * them. Needs to spawn `deno`: `deno task test:e2e`.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { assertNoResultErrors, toDocumentObject } from '../support.ts'
import { run } from '../run.ts'
import { writeProject } from './project.ts'

const ok = { '200': { description: 'OK' } }
const jsonBody = (ref: string) => ({
  required: true,
  content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
})
const literal = (value: string) => ({ type: 'string', enum: [value] })

// The order is the trap. Generation reaches the cycle at Group (`beta two`
// comes before `alpha three` in the document). The command tree loads
// `alpha` before `beta`, so at run time Condition's file is loaded first.
// With only the reference back deferred, Group's file then read
// `condition` before it was defined, and `--help` failed:
// ReferenceError: Cannot access 'condition' before initialization.
const document = toDocumentObject({
  openapi: '3.0.3',
  info: { title: 'Order', version: '1' },
  servers: [{ url: 'http://127.0.0.1:1' }],
  paths: {
    '/alpha/one': { post: { summary: 'One', responses: ok } },
    '/beta/two': { post: { summary: 'Two', requestBody: jsonBody('Group'), responses: ok } },
    '/alpha/three': { post: { summary: 'Three', requestBody: jsonBody('Condition'), responses: ok } },
  },
  components: {
    schemas: {
      Group: {
        type: 'object',
        required: ['type', 'operator', 'conditions'],
        properties: {
          type: literal('group'),
          operator: { type: 'string', enum: ['and', 'or'] },
          conditions: { type: 'array', items: { $ref: '#/components/schemas/Condition' } },
          // Keywords next to a reference that add a property: both clones
          // render the site inline, or Group's z.ZodType<Group> does not check.
          owner: {
            allOf: [{ $ref: '#/components/schemas/Owner' }],
            required: ['email'],
            properties: { email: { type: 'string' } },
          },
        },
      },
      Owner: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
      // Cloudflare's email rule condition: a discriminated union with a member in the cycle.
      Condition: {
        oneOf: [{ $ref: '#/components/schemas/Scalar' }, { $ref: '#/components/schemas/Group' }],
        discriminator: { propertyName: 'type' },
      },
      Scalar: { type: 'object', required: ['type', 'field'], properties: { type: literal('scalar'), field: { type: 'string' } } },
    },
  },
}, 'cycle document')

const generated = run({ document })
const { deno, cli } = await writeProject(generated.artifacts, 'gen-cli-cycle-')

Deno.test('the cycle CLI type-checks', async () => {
  assertNoResultErrors(generated.manifest)
  // gen-typescript types the site as gen-zod renders it: the model by name,
  // with the properties the site adds.
  assertStringIncludes(generated.artifacts['src/types/Group.generated.ts'], `owner?: Owner & {email: string} | undefined`)

  const check = await deno(['check', '--quiet', 'bin.ts'])

  assertEquals(check.stderr, '')
  assertEquals(check.code, 0)
})

Deno.test('the cycle CLI starts although it loads the cycle from the other end', async () => {
  const help = await cli(['--help'])

  assertEquals(help.stderr, '')
  assertEquals(help.code, 0)
  assertStringIncludes(help.stdout, 'alpha')
})

Deno.test('a body through the cycle is checked at any depth', async () => {
  const nested = {
    type: 'group',
    operator: 'and',
    conditions: [{ type: 'scalar', field: 'subject' }, { type: 'group', operator: 'or', conditions: [] }],
  }
  const accepted = await cli(['alpha', 'three', 'create', '--dry-run', '--body', JSON.stringify(nested)])

  assertEquals(accepted.stderr, '')
  assertEquals(accepted.code, 0)

  // The bad operator is two groups down: only a schema that follows the
  // cycle sees it.
  const deep = { ...nested, conditions: [{ type: 'group', operator: 'xor', conditions: [] }] }
  const refused = await cli(['alpha', 'three', 'create', '--dry-run', '--body', JSON.stringify(deep)])

  assertEquals(refused.code === 0, false)
})
