import { assertEquals, assertStringIncludes } from '@std/assert'
import { type ApiRefArguments, toApiRefArguments } from '@/lib/api-ref-arguments.ts'

const parsed = (args: string[]): ApiRefArguments => ({ type: 'parsed', args })

Deno.test('toApiRefArguments - moves a ref after api to --api right after the subcommand', () => {
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'publish', 'openapi.yaml', '--json']),
    parsed(['api', 'publish', '--api', '@acme/pets', 'openapi.yaml', '--json'])
  )
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'source']),
    parsed(['api', 'source', '--api', '@acme/pets'])
  )
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'source', 'set', 'https://x']),
    parsed(['api', 'source', 'set', '--api', '@acme/pets', 'https://x'])
  )
})

Deno.test('toApiRefArguments - a last option with no value does not take the ref', () => {
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'source', '--token']),
    parsed(['api', 'source', '--api', '@acme/pets', '--token'])
  )
})

Deno.test('toApiRefArguments - a ref with no subcommand is dropped, so api prints its usage', () => {
  assertEquals(toApiRefArguments(['api', '@acme/pets']), parsed(['api']))
  assertEquals(toApiRefArguments(['api', '@acme/pets', '--help']), parsed(['api', '--help']))
})

Deno.test('toApiRefArguments - leaves a subcommand name after api where it is', () => {
  const args = ['api', 'publish', 'openapi.yaml', '--api', '@acme/pets']

  assertEquals(toApiRefArguments(args), parsed(args))
  assertEquals(
    toApiRefArguments(['api', 'source', 'set', 'https://x']),
    parsed(['api', 'source', 'set', 'https://x'])
  )
})

Deno.test('toApiRefArguments - leaves other commands alone, also with a word that starts with @', () => {
  const install = ['install', '@skmtc/gen-zod', 'my-api']

  assertEquals(toApiRefArguments(install), parsed(install))
  assertEquals(toApiRefArguments(['generate']), parsed(['generate']))
  assertEquals(toApiRefArguments([]), parsed([]))
  assertEquals(toApiRefArguments(['api']), parsed(['api']))
})

Deno.test('toApiRefArguments - moves a ref that is not @account/slug, for the command to refuse', () => {
  assertEquals(
    toApiRefArguments(['api', '@acme', 'link']),
    parsed(['api', 'link', '--api', '@acme'])
  )
})

Deno.test('toApiRefArguments - the same ref given with --api as well is given once', () => {
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'link', '--api', '@acme/pets']),
    parsed(['api', 'link', '--api', '@acme/pets'])
  )
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'link', '--api=@acme/pets']),
    parsed(['api', 'link', '--api=@acme/pets'])
  )
})

Deno.test('toApiRefArguments - a different ref given with --api is a conflict that names both', () => {
  for (const option of [['--api', '@acme/birds'], ['--api=@acme/birds']]) {
    const result = toApiRefArguments(['api', '@acme/pets', 'publish', 'openapi.yaml', ...option])

    assertEquals(result.type, 'conflict')
    if (result.type === 'conflict') {
      assertStringIncludes(result.message, '@acme/pets')
      assertStringIncludes(result.message, '--api @acme/birds')
    }
  }
})

Deno.test('toApiRefArguments - with -h or --help the ref is dropped, as help stands alone', () => {
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'publish', '--help']),
    parsed(['api', 'publish', '--help'])
  )
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'link', '-h']),
    parsed(['api', 'link', '-h'])
  )
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'source', '--', '--help']),
    parsed(['api', 'source', '--api', '@acme/pets', '--', '--help'])
  )
})

Deno.test('toApiRefArguments - reads no --api after a --', () => {
  assertEquals(
    toApiRefArguments(['api', '@acme/pets', 'source', '--', '--api', '@acme/birds']),
    parsed(['api', 'source', '--api', '@acme/pets', '--', '--api', '@acme/birds'])
  )
})
