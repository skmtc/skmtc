import { assertEquals, assertThrows } from '@std/assert'
import { dirname, fromFileUrl, join } from '@std/path'
import { COMMAND_DESCRIPTORS } from '../cli/lib/cli-schema.ts'
import type { CommandDescriptor } from '../cli/lib/cli-schema.ts'
import type { GuideTopic } from '../cli/guide/topic.ts'
import {
  buildCliReference,
  namesCommand,
  parseOutputSections,
  readCliReference,
  renderCliReference,
  toCliVersion
} from './cli-reference.ts'
import { buildGuideTopics, readGuideSources } from './guide-topics.ts'
import { applyPlan } from './release.ts'
import type { WorkspacePackage } from './release.ts'

const cliDir = join(dirname(fromFileUrl(import.meta.url)), '..', 'cli')

const toDescriptor = (name: string): CommandDescriptor => ({
  name,
  description: `Run ${name}`,
  args: ['[project]'],
  flags: [{ flag: '--json', description: 'Emit JSON.' }],
  agentMode: 'full'
})

const OUTPUT_BODY = [
  '## Common JSON output shapes',
  '',
  'Intro.',
  '',
  '### `generate`',
  '',
  '```jsonc',
  '### `not a heading`',
  '{ "type": "generated" }',
  '```',
  '',
  'Exit `1` on failure.',
  '',
  '### `api publish`',
  '',
  '```jsonc',
  '{ "type": "published" }',
  '```'
].join('\n')

const TOPICS: GuideTopic[] = [
  {
    id: 'output',
    group: 'reference',
    title: 'Common JSON output shapes',
    summary: 'The JSON of each command',
    body: OUTPUT_BODY
  },
  {
    id: 'setup',
    group: 'tasks',
    title: 'Setting up',
    summary: 'Create a project and generate',
    body: '## Setting up\n\nRun `skmtc init`, then:\n\n```bash\nskmtc generate my-api\n```'
  },
  {
    id: 'ship',
    group: 'tasks',
    title: 'Shipping',
    summary: 'Publish an API',
    body: '## Shipping\n\nRun `skmtc api publish my-api`. A skmtc project can generate too.'
  }
]

Deno.test('a section of the output topic runs to the next heading, and a heading in a code block is its text', () => {
  const sections = parseOutputSections(OUTPUT_BODY)

  assertEquals([...sections.keys()], ['generate', 'api publish'])
  assertEquals(
    sections.get('generate'),
    '```jsonc\n### `not a heading`\n{ "type": "generated" }\n```\n\nExit `1` on failure.'
  )
})

Deno.test('a command with a section has its Markdown, and one with none has null', () => {
  const reference = buildCliReference({
    descriptors: ['generate', 'api publish', 'init'].map(toDescriptor),
    topics: TOPICS,
    cliVersion: '1.2.3'
  })

  assertEquals(reference.cliVersion, '1.2.3')
  assertEquals(
    reference.commands.map(command => [command.name, command.jsonOutput === null]),
    [
      ['generate', false],
      ['api publish', false],
      ['init', true]
    ]
  )
  assertEquals(reference.commands[0].jsonOutput?.startsWith('```jsonc'), true)
})

// The trap: `skmtc api publish` starts with `skmtc api`, so a check of the
// first word alone would link the topic to no command, or to `api`.
Deno.test('a topic links to each command it names in code, of one word or two', () => {
  const reference = buildCliReference({
    descriptors: ['init', 'generate', 'api publish', 'publish'].map(toDescriptor),
    topics: TOPICS,
    cliVersion: '1.2.3'
  })

  assertEquals(
    reference.commands.map(command => [command.name, command.guideTopics.map(topic => topic.id)]),
    [
      ['init', ['setup']],
      ['generate', ['setup']],
      ['api publish', ['ship']],
      ['publish', []]
    ]
  )
  assertEquals(reference.commands[0].guideTopics, [
    { id: 'setup', summary: 'Create a project and generate' }
  ])
})

Deno.test('a topic names an api command that follows an API ref', () => {
  const topic = {
    id: 'source',
    group: 'tasks',
    title: 'Sources',
    summary: 'Follow a URL',
    body: 'Run `skmtc api @acme/pets source`, or:\n\n```bash\nskmtc api <@account/slug> link\n```'
  }

  assertEquals(namesCommand({ topic, name: 'api source' }), true)
  assertEquals(namesCommand({ topic, name: 'api link' }), true)
  assertEquals(namesCommand({ topic, name: 'api publish' }), false)
})

// The trap: a section for a command that is renamed or removed would be in
// no entry, and the reference would drop it with no error.
Deno.test('a section of the output topic that names no command is an error', () => {
  assertThrows(
    () =>
      buildCliReference({
        descriptors: ['generate'].map(toDescriptor),
        topics: TOPICS,
        cliVersion: '1.2.3'
      }),
    Error,
    'has a section for `api publish`'
  )
})

// The trap: a map keeps the last section for a name, so the first would be
// in no entry, with no error.
Deno.test('two sections for one command are an error', () => {
  assertThrows(
    () => parseOutputSections('### `generate`\n\nOne.\n\n### `generate`\n\nTwo.'),
    Error,
    'two sections for `generate`'
  )
})

// The trap: `deno task bump core` cascades a patch bump to the CLI, and the
// file names the CLI version, so a bump that left it alone would fail
// verify-docs, and a release would publish a file naming the old version.
Deno.test('applyPlan writes cli-reference.json again when it bumps the CLI', async () => {
  const dir = await Deno.makeTempDir()

  try {
    await copyDir(join(cliDir, 'guide'), join(dir, 'guide'))
    await Deno.writeTextFile(
      join(dir, 'deno.json'),
      JSON.stringify({ name: '@skmtc/cli', version: '0.1.0', imports: {} })
    )

    const cli: WorkspacePackage = {
      name: '@skmtc/cli',
      version: '0.1.0',
      dir,
      imports: {},
      deps: []
    }

    await applyPlan([cli], new Map([['@skmtc/cli', { version: '0.1.1', imports: {} }]]))

    const written = await Deno.readTextFile(join(dir, 'cli-reference.json'))

    assertEquals(written, await readCliReference(dir))
    assertEquals(written.includes('"cliVersion": "0.1.1"'), true)
  } finally {
    await Deno.remove(dir, { recursive: true })
  }
})

Deno.test('cli-reference.json is what the descriptors and the guide give', async () => {
  const topics = buildGuideTopics(await readGuideSources(join(cliDir, 'guide')))
  const reference = buildCliReference({
    descriptors: COMMAND_DESCRIPTORS,
    topics,
    cliVersion: toCliVersion(await Deno.readTextFile(join(cliDir, 'deno.json')))
  })

  assertEquals(
    reference.commands.map(command => command.name),
    COMMAND_DESCRIPTORS.map(descriptor => descriptor.name)
  )
  assertEquals(
    await Deno.readTextFile(join(cliDir, 'cli-reference.json')),
    renderCliReference(reference)
  )
})

const copyDir = async (from: string, to: string): Promise<void> => {
  await Deno.mkdir(to, { recursive: true })

  for await (const entry of Deno.readDir(from)) {
    if (entry.isFile) {
      await Deno.copyFile(join(from, entry.name), join(to, entry.name))
    }
  }
}
