/**
 * M1: command settings come from `x-forge-*` extensions and from enrichments,
 * and the enrichment wins (spec R0). Query and header parameters become
 * options (spec R10 to R15).
 */
import { assertEquals, assertObjectMatch, assertStringIncludes } from '@std/assert'
import { toDocumentObject, toResultTypes } from './support.ts'
import { forgeDocument } from './settingsFixtures.ts'
import { id, run } from './run.ts'

const forge = run({ document: forgeDocument })

const enriched = run({
  document: forgeDocument,
  enrichments: {
    _generator: {
      bin: 'cf',
      contextParameters: { account_id: { option: 'account', env: 'CLOUDFLARE_ACCOUNT_ID' } },
      groups: { d1: { description: 'D1 from skmtc.config.json.' } },
    },
    '/accounts/{account_id}/d1/database/{database_id}/query': {
      post: { main: { name: 'run-query', parameters: { database_id: { name: 'db' } } } },
    },
  },
})

Deno.test('x-forge-group-name and x-forge-method-name name the commands, not the path', () => {
  // `broken list` comes from the path: its x-forge-hidden is of the wrong
  // type and left out, and it has no x-forge-group-name.
  assertEquals(Object.keys(forge.artifacts).filter((path) => path.startsWith('src/cli/')).toSorted(), [
    'src/cli/broken/index.generated.ts',
    'src/cli/broken/list.generated.ts',
    'src/cli/d1/delete.generated.ts',
    'src/cli/d1/get.generated.ts',
    'src/cli/d1/index.generated.ts',
    'src/cli/d1/list.generated.ts',
    'src/cli/d1/query.generated.ts',
    'src/cli/d1/time-travel/index.generated.ts',
    'src/cli/d1/time-travel/restore.generated.ts',
    'src/cli/index.generated.ts',
  ])
  assertStringIncludes(forge.artifacts['src/cli/d1/index.generated.ts'], '.description("D1 databases.")')
})

Deno.test('a wrong-typed extension is left out with a warning, and the command is still generated', () => {
  // The document is external data: a bad value must not stop generation,
  // where an error fails the run.
  assertEquals(toResultTypes(forge.manifest.results).includes('error'), false)
  assertObjectMatch(forge.manifest.results, {
    generate: { [id]: { '/broken': { get: { variant: { main: 'warning' } } } } },
  })
  const warnings = forge.logs.filter(({ level }) => level === 'WARN').map(({ message }) => message)
  assertEquals(warnings, ['x-forge-hidden is ignored: Invalid type: Expected boolean but received "yes"'])
  // `x-forge-hidden: "yes"` is left out, so the command is not hidden.
  assertEquals(forge.artifacts['src/cli/broken/list.generated.ts'].includes('.hideHelp()'), false)
})

Deno.test('x-forge-skip is not read: the consumer chooses the operations in skmtc.config.json', () => {
  const ok = { '200': { description: 'OK' } }
  const document = toDocumentObject({
    openapi: '3.0.3',
    info: { title: 'selection', version: '1' },
    paths: {
      '/kept': { get: { responses: ok } },
      '/flagged': { get: { 'x-forge-skip': true, responses: ok } },
    },
  }, 'selection')

  // The trap: the document's flag must not leave the command out. isSupported is structural only.
  assertObjectMatch(run({ document }).manifest.results, {
    generate: { [id]: { '/flagged': { get: { variant: { main: 'success' } } } } },
  })

  const chosen = run({ document, settings: { basePath: './src', include: [{ [id]: { '/kept': { get: [] } } }] } })

  assertEquals(Object.keys(chosen.artifacts).some((path) => path.includes('flagged')), false)
  assertEquals(Object.keys(chosen.artifacts).some((path) => path.includes('kept')), true)
})

Deno.test('x-forge-group-info wins over x-forge-commands for the same group, and adds its epilogue', () => {
  const timeTravel = forge.artifacts['src/cli/d1/time-travel/index.generated.ts']

  assertStringIncludes(timeTravel, '.description("Restore a database from a bookmark.")')
  assertStringIncludes(timeTravel, `.addHelpText('after', "See the D1 docs.")`)
  // The trap: x-forge-commands also describes this group. The lower source must not leak in.
  assertEquals(timeTravel.includes('Point-in-time backups.'), false)
})

Deno.test('hidden, availability and confirmation settings shape the command', () => {
  assertStringIncludes(forge.artifacts['src/cli/d1/index.generated.ts'], '.addCommand(d1GetCommand, { hidden: true })')
  assertStringIncludes(forge.artifacts['src/cli/d1/list.generated.ts'], '.summary("[beta] List D1 Databases")')

  const remove = forge.artifacts['src/cli/d1/delete.generated.ts']

  assertStringIncludes(remove, `.option('-f, --force', 'Skip the confirmation question.')`)
  assertStringIncludes(remove, '"confirm":"This deletes the database."')

  // A command that does not ask first has no --force.
  assertEquals(forge.artifacts['src/cli/d1/list.generated.ts'].includes('--force'), false)
})

Deno.test('query parameters become options, with their value kind and help', () => {
  const list = forge.artifacts['src/cli/d1/list.generated.ts']

  assertStringIncludes(list, `.addOption(new Option('--name <value>', "A database name to search for."))`)
  // The schema default is shown, not sent: no .default() call (spec R12).
  assertStringIncludes(
    list,
    `.addOption(new Option('--page <value>', "Page number. (default: 1)").argParser(parseInteger))`,
  )
  assertStringIncludes(list, `.addOption(new Option('--order <value>', "Sort order.").choices(["asc","desc"]))`)
  assertStringIncludes(list, `import {parseInteger} from '@/cli/lib/parse.ts'`)
  // Auth is global (spec R14): the Authorization header is no option.
  assertEquals(list.toLowerCase().includes('--authorization'), false)
})

Deno.test('a parameter whose name is taken gets its location as a suffix, and overrides apply', () => {
  const restore = forge.artifacts['src/cli/d1/time-travel/restore.generated.ts']

  // `force` is a built-in option name (spec R15).
  assertStringIncludes(restore, `.addOption(new Option('--force-query', "Restore over newer data."))`)
  assertStringIncludes(restore, `.addOption(new Option('--cf-version <value>', "API version."))`)
  // x-forge-params makes `bookmark` required.
  assertStringIncludes(
    restore,
    `.addOption(new Option('--bookmark <value>', "A bookmark to restore to.").makeOptionMandatory())`,
  )
})

Deno.test('positionals follow the path template, not the declaration order', () => {
  // The trap: `query` declares database_id before account_id.
  const query = forge.artifacts['src/cli/d1/query.generated.ts']

  assertEquals(query.indexOf("'<account-id>'") < query.indexOf("'<database-id>'"), true)
})

Deno.test('an enrichment wins over the extension, setting by setting', () => {
  assertEquals(toResultTypes(enriched.manifest.results).includes('error'), false)

  // `name` comes from the enrichment; `group` still comes from x-forge-group-name.
  assertEquals(enriched.artifacts['src/cli/d1/query.generated.ts'], undefined)

  const runQuery = enriched.artifacts['src/cli/d1/run-query.generated.ts']

  assertStringIncludes(runQuery, "new Command('run-query')")
  assertStringIncludes(runQuery, `.addArgument(new Argument('<db>', "D1 database identifier (UUID)."))`)
  assertStringIncludes(runQuery, 'To see the request, run: cf d1 run-query --schema')

  // The `groups` enrichment wins over x-forge-commands.
  assertStringIncludes(enriched.artifacts['src/cli/d1/index.generated.ts'], '.description("D1 from skmtc.config.json.")')
  assertStringIncludes(enriched.artifacts['src/cli/index.generated.ts'], "new LazyProgram('cf')")
})

Deno.test('a context parameter is no positional on any command (spec R8)', () => {
  for (const [path, content] of Object.entries(enriched.artifacts)) {
    assertEquals(content.includes('<account-id>'), false, path)
  }

  // Without the enrichment, account_id is an ordinary parent: a required option (R7).
  assertStringIncludes(
    forge.artifacts['src/cli/d1/list.generated.ts'],
    `.addOption(new Option('--account-id <value>', "").makeOptionMandatory())`,
  )

  // Instead, the program has one global option for it.
  assertStringIncludes(
    enriched.artifacts['src/cli/index.generated.ts'],
    `.option('--account <value>', "(else CLOUDFLARE_ACCOUNT_ID)")`,
  )
})

Deno.test('the description enrichment replaces info.description in the program help (spec R25)', () => {
  const program = (description?: string): string =>
    run({
      document: toDocumentObject({
        openapi: '3.0.3',
        info: { title: 'Docs site', version: '1', description: 'Welcome to our API documentation site.' },
        paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } },
      }, 'docs site'),
      enrichments: description === undefined ? undefined : { _generator: { description } },
    }).artifacts['src/cli/index.generated.ts']

  assertStringIncludes(program(), '.description("Welcome to our API documentation site.")')
  assertStringIncludes(program('Cloudflare API commands.'), '.description("Cloudflare API commands.")')
  // The trap: the document's text must not show as well.
  assertEquals(program('Cloudflare API commands.').includes('Welcome'), false)
})

Deno.test('only the subject is a positional: parents are required options, and a list has none (spec R7)', () => {
  // As in cf: `tunnels connectors get <connector-id> --tunnel-id …`.
  const ok = { '200': { description: 'OK' } }
  const id = (name: string) => ({ name, in: 'path', required: true, schema: { type: 'string' } })
  const nested = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'Nested', version: '1' },
      paths: {
        '/tunnels/{tunnel_id}/connectors': { get: { parameters: [id('tunnel_id')], responses: ok } },
        '/tunnels/{tunnel_id}/connectors/{connector_id}': {
          get: { parameters: [id('tunnel_id'), id('connector_id')], responses: ok },
        },
      },
    }, 'nested'),
  })
  const get = nested.artifacts['src/cli/tunnels/connectors/get.generated.ts']
  const list = nested.artifacts['src/cli/tunnels/connectors/list.generated.ts']

  assertStringIncludes(get, `.addArgument(new Argument('<connector-id>'`)
  assertStringIncludes(get, `new Option('--tunnel-id <value>', "").makeOptionMandatory()`)
  // The trap: positionals for every level made the order of ids the user's problem.
  assertEquals(get.includes(`'<tunnel-id>'`), false)
  assertEquals(list.includes('new Argument('), false)
  assertStringIncludes(list, `new Option('--tunnel-id <value>', "").makeOptionMandatory()`)
})

Deno.test('a subject with a default is an option, not a positional, as in cf (spec R7)', () => {
  // Cloudflare's ai-search namespace commands: `--namespace`, which defaults to `default`.
  const withDefault = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'Defaults', version: '1' },
      paths: {
        '/namespaces/{name}/search': {
          post: {
            'x-forge-params': { name: { default: 'default' } },
            parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }],
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'withDefault'),
  })
  const search = withDefault.artifacts['src/cli/namespaces/search.generated.ts']

  // The trap: a positional with a default cannot be left out before other positionals.
  assertEquals(search.includes('new Argument('), false)
  assertStringIncludes(search, `new Option('--name <value>', "").makeOptionMandatory().default("default")`)
})
