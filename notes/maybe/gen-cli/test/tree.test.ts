/**
 * M0: the command tree builds bottom-up. Each command finds or creates its
 * group and adds itself; each new group does the same with its parent, up to
 * the program. The fixtures run through the real pipeline (`toArtifacts`).
 */
import { assertEquals, assertObjectMatch, assertStringIncludes } from '@std/assert'
import { assertHasResultError, assertNoResultErrors, toFormatted } from './support.ts'
import { clashDocument, treeDocument } from './fixtures.ts'
import { id, run } from './run.ts'

const tree = run({ document: treeDocument })
const clash = run({ document: clashDocument })

const treeFiles = [
  'src/cli/api.generated.ts',
  'src/cli/databases/create.generated.ts',
  'src/cli/databases/get.generated.ts',
  'src/cli/databases/index.generated.ts',
  'src/cli/databases/list.generated.ts',
  'src/cli/databases/tables/index.generated.ts',
  'src/cli/databases/tables/list.generated.ts',
  'src/cli/index.generated.ts',
]

Deno.test('every group up to the program gets an index file, and every command its own file', () => {
  assertNoResultErrors(tree.manifest)
  assertEquals(Object.keys(tree.artifacts).toSorted(), treeFiles)
})

Deno.test('a group adds each direct child once, and imports only its direct children', async () => {
  // The trap: `databases tables list` is a grandchild of `databases`. It must
  // be reached through `databasesTablesGroup`, never imported here.
  assertEquals(
    await toFormatted(tree.artifacts['src/cli/databases/index.generated.ts']),
    await toFormatted(`import {exitOnCommanderError} from '@/cli/lib/exit.ts'
import {Command} from 'commander'
import {databasesListCommand} from '@/cli/databases/list.generated.ts'
import {databasesCreateCommand} from '@/cli/databases/create.generated.ts'
import {databasesGetCommand} from '@/cli/databases/get.generated.ts'
import {databasesTablesGroup} from '@/cli/databases/tables/index.generated.ts'

export const databasesGroup = new Command('databases')
  .configureHelp({ sortSubcommands: true })
  .exitOverride(exitOnCommanderError)
  .addCommand(databasesListCommand)
  .addCommand(databasesCreateCommand)
  .addCommand(databasesGetCommand)
  .addCommand(databasesTablesGroup);
`),
  )

  assertEquals(
    await toFormatted(tree.artifacts['src/cli/databases/tables/index.generated.ts']),
    await toFormatted(`import {exitOnCommanderError} from '@/cli/lib/exit.ts'
import {Command} from 'commander'
import {databasesTablesListCommand} from '@/cli/databases/tables/list.generated.ts'

export const databasesTablesGroup = new Command('tables')
  .configureHelp({ sortSubcommands: true })
  .exitOverride(exitOnCommanderError)
  .addCommand(databasesTablesListCommand);
`),
  )
})

Deno.test('the program loads its top-level groups on demand, and imports none of them (spec R42)', async () => {
  // The trap: a header import of a top-level group loads its whole subtree
  // when the CLI starts, even for `--help`. The group is a lazyChildren entry
  // whose loader imports it when it is called.
  assertEquals(
    await toFormatted(tree.artifacts['src/cli/index.generated.ts']),
    await toFormatted(`import {exitOnCommanderError} from '@/cli/lib/exit.ts'
import {Command} from 'commander'
import type {LazyChild} from '@/cli/lib/lazy.ts'

export const lazyChildren: LazyChild[] = [{name: "databases", summary: "", hidden: false, load: () => import('@/cli/databases/index.generated.ts').then(({ databasesGroup }) => databasesGroup)}];

export const cli = new Command('fixture-api')
  .version("1.2.3")
  .description("A fixture for the command tree.")
  .addHelpText('after', "To see the request a command sends, without sending it, run the command with --schema.")
  .configureHelp({ sortSubcommands: true })
  .exitOverride(exitOnCommanderError)
  .option('--base-url <value>', "The API's base URL (else FIXTURE_API_BASE_URL, else the document's first server)");
`),
  )
})

Deno.test('a command file holds its gen-zod params schema, and no other file does', () => {
  const holders = Object.entries(tree.artifacts)
    .filter(([, content]) => content.includes('export const DatabasesGetCommandParams'))
    .map(([path]) => path)

  assertEquals(holders, ['src/cli/databases/get.generated.ts'])
  assertStringIncludes(holders.length === 1 ? tree.artifacts[holders[0]] : '', "import {z} from 'zod'")

  // A command with no parameters inserts no schema, so it imports no zod.
  assertEquals(tree.artifacts['src/cli/databases/list.generated.ts'].includes('zod'), false)
})

Deno.test('a command whose name clashes with a group fails the run, and the error says how to rename it (spec R6)', () => {
  // The manifest still records which command failed.
  assertHasResultError(clash.manifest)
  assertObjectMatch(clash.manifest.results, {
    generate: { [id]: { '/databases/{database_id}/tables': { post: { variant: { main: 'error' } } } } },
  })

  // The trap: a CLI with one command quietly missing looked complete. A
  // generate error is a bug or a clash to resolve, so nothing is written.
  assertEquals(clash.artifacts, {})
  const errors = clash.logs.filter(({ level }) => level === 'ERROR').map(({ error, message }) => error?.message ?? message)
  assertStringIncludes(errors.join('\n'), `'tables' is already a command or group here. Rename one of the two`)
})
