import { assertEquals } from '@std/assert'
import { COMMAND_DESCRIPTORS } from '@/lib/cli-schema.ts'
import {
  COMMANDS_THAT_NEED_REGISTRY_CHECK,
  COMMANDS_THAT_SKIP_REGISTRY_CHECK,
  shouldSkipRegistryCheck
} from '@/lib/registry-check.ts'

type RootCommands = {
  names: string[]
  // `.command(` calls whose first argument is not a string literal.
  unreadable: string[]
}

// The test reads the source text of `mod.ts`: importing it runs the CLI.
// The root command is the chain from `await new Command()` to
// `.parse(Deno.args)`, and each `.command(` in it is a top-level command.
// Command groups such as `project` have no descriptor of their own.
// A name can carry arguments (`'foo <bar:string>'`), so only its first
// word counts. A call the test cannot read is reported, so a command
// cannot slip past the check through a variable or an unusual quote.
const toRootCommands = (source: string): RootCommands => {
  const start = source.indexOf('await new Command()')
  const end = source.indexOf('.parse(Deno.args)', start)
  if (start < 0 || end < 0) return { names: [], unreadable: ['mod.ts has no root command chain'] }
  const chain = source.slice(start, end)
  const calls = [...chain.matchAll(/\.command\(\s*([^,)]*)/g)].map(match => match[1].trim())
  const names = calls.flatMap(call => {
    const literal = call.match(/^(['"`])([^'"`$]+)\1$/)
    return literal ? [literal[2].trim().split(/\s+/)[0]] : []
  })
  const unreadable = calls.filter(call => !/^(['"`])([^'"`$]+)\1$/.test(call))
  return { names, unreadable }
}

const readRootCommands = async (): Promise<RootCommands> =>
  toRootCommands(await Deno.readTextFile(new URL('../mod.ts', import.meta.url)))

const toTopLevelNames = (names: readonly string[]): string[] =>
  names.map(name => name.split(' ')[0])

const toAllCommandNames = (rootNames: readonly string[]): Set<string> =>
  new Set([...rootNames, ...toTopLevelNames(COMMAND_DESCRIPTORS.map(c => c.name))])

const toMissingMessage = (name: string): string =>
  `${name}: add it to COMMANDS_THAT_SKIP_REGISTRY_CHECK or COMMANDS_THAT_NEED_REGISTRY_CHECK ` +
  'in lib/registry-check.ts, with a comment that says why'

const toClassificationProblems = (commands: ReadonlySet<string>): string[] =>
  [...commands].flatMap(name => {
    const skips = COMMANDS_THAT_SKIP_REGISTRY_CHECK.has(name)
    const needs = COMMANDS_THAT_NEED_REGISTRY_CHECK.has(name)
    if (!skips && !needs) return [toMissingMessage(name)]
    if (skips && needs) {
      return [`${name}: is in both sets in lib/registry-check.ts. Keep it in one, with the reason`]
    }
    return []
  })

Deno.test('registry-check - the test can read every command name in mod.ts', async () => {
  const { unreadable } = await readRootCommands()

  assertEquals(
    unreadable,
    [],
    'Give each .command() in the root chain of mod.ts a string literal name, so this test can read it'
  )
})

Deno.test('registry-check - mod.ts registers a command for each descriptor', async () => {
  const registered = new Set((await readRootCommands()).names)
  const missing = [...new Set(toTopLevelNames(COMMAND_DESCRIPTORS.map(c => c.name)))].filter(
    name => !registered.has(name)
  )

  assertEquals(missing, [], 'Each descriptor in cli-schema.ts names a command that mod.ts registers')
})

Deno.test('registry-check - each top-level command is in exactly one of the two sets', async () => {
  const commands = toAllCommandNames((await readRootCommands()).names)

  assertEquals(toClassificationProblems(commands), [])
})

Deno.test('registry-check - each name in the two sets is a command', async () => {
  const commands = toAllCommandNames((await readRootCommands()).names)

  const unknown = [...COMMANDS_THAT_SKIP_REGISTRY_CHECK, ...COMMANDS_THAT_NEED_REGISTRY_CHECK].filter(
    name => !commands.has(name)
  )

  assertEquals(unknown, [], 'Remove names that are not CLI commands from lib/registry-check.ts')
})

Deno.test('registry-check - a new command in mod.ts that is in neither set fails with its name', () => {
  const source = [
    'await new Command()',
    "  .command('generate', generateCommand)",
    '  .command("double-quoted", doubleQuotedCommand)',
    "  .command('with-args <project:string>', withArgsCommand)",
    '  .command(`backticked`, backtickedCommand)',
    '  .parse(Deno.args)'
  ].join('\n')

  const { names, unreadable } = toRootCommands(source)

  assertEquals(names, ['generate', 'double-quoted', 'with-args', 'backticked'])
  assertEquals(unreadable, [])
  assertEquals(toClassificationProblems(new Set(names)), [
    toMissingMessage('double-quoted'),
    toMissingMessage('with-args'),
    toMissingMessage('backticked')
  ])
})

Deno.test('registry-check - a command name the test cannot read is reported', () => {
  const source = [
    'await new Command()',
    "  .command('generate', generateCommand)",
    '  .command(fooName, fooCommand)',
    '  .command(`${prefix}-bar`, barCommand)',
    '  .parse(Deno.args)'
  ].join('\n')

  assertEquals(toRootCommands(source), {
    names: ['generate'],
    unreadable: ['fooName', '`${prefix}-bar`']
  })
})

Deno.test('registry-check - a source with no root command chain is reported', () => {
  assertEquals(toRootCommands("new Command().command('a', a)"), {
    names: [],
    unreadable: ['mod.ts has no root command chain']
  })
})

Deno.test('registry-check - a name that is no command skips the check, so Cliffy rejects it offline', () => {
  assertEquals(shouldSkipRegistryCheck(['status', 'pets', '--check']), true)
  assertEquals(shouldSkipRegistryCheck(['publish', 'pets']), true)
  assertEquals(shouldSkipRegistryCheck(['instal']), true)
})

Deno.test('registry-check - a command and the interactive mode keep their answer', () => {
  for (const name of COMMANDS_THAT_NEED_REGISTRY_CHECK) {
    assertEquals(shouldSkipRegistryCheck([name]), false)
  }
  for (const name of COMMANDS_THAT_SKIP_REGISTRY_CHECK) {
    assertEquals(shouldSkipRegistryCheck([name]), true)
  }
  assertEquals(shouldSkipRegistryCheck([]), false)
  assertEquals(shouldSkipRegistryCheck(['--version']), true)
})
