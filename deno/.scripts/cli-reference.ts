/**
 * The CLI reference, built from the code: `cli/cli-reference.json`.
 *
 * Each command of `COMMAND_DESCRIPTORS` with its description, args, flags and
 * agent mode, the JSON it prints with `--json` (its section of the `output`
 * guide topic), and the guide topics that name it. docs.skmtc.dev renders the
 * file from the `@skmtc/cli` package on JSR, so the reference matches a
 * released CLI.
 *
 * `deno task build-cli-reference` writes the file, and verify-docs fails when
 * it is not what the code gives. `deno task bump` and `deno task release`
 * write it again when they change the CLI version. The CLI does not import
 * this module.
 */

import { join } from '@std/path'
import { COMMAND_DESCRIPTORS } from '../cli/lib/cli-schema.ts'
import type { CommandDescriptor, FlagDescriptor } from '../cli/lib/cli-schema.ts'
import type { GuideTopic } from '../cli/guide/topic.ts'
import { isRecord } from './api-surface.ts'
import { buildGuideTopics, findCodeUses, readGuideSources, toInFence } from './guide-topics.ts'

/** A guide topic that names a command: `skmtc guide <id>`. */
export type CliReferenceTopic = {
  id: string
  summary: string
}

export type CliReferenceCommand = {
  name: string
  description: string
  args: string[]
  flags: FlagDescriptor[]
  agentMode: CommandDescriptor['agentMode']
  /** The section of the `output` topic for this command, as Markdown, or `null` when it has none. */
  jsonOutput: string | null
  /** The guide topics that name `skmtc <name>` in code. */
  guideTopics: CliReferenceTopic[]
}

export type CliReference = {
  /** The version of `@skmtc/cli` that the file describes. */
  cliVersion: string
  commands: CliReferenceCommand[]
}

type BuildCliReferenceArgs = {
  descriptors: CommandDescriptor[]
  topics: GuideTopic[]
  cliVersion: string
}

type NamesCommandArgs = {
  topic: GuideTopic
  /** A command name, such as `generate` or `api publish`. */
  name: string
}

/** The topic that holds the `--json` output of each command. */
export const OUTPUT_TOPIC_ID = 'output'

const COMMAND_SECTION = /^### `([a-z][a-z0-9 -]*)`$/

/** A heading that ends a command section: any heading of level 1 to 3. */
const SECTION_END = /^#{1,3} /

/**
 * The sections of the `output` topic, by command name: the text under each
 * ``### `<command>` `` heading, up to the next heading of level 3 or higher.
 * A heading in a code block is text of its section.
 */
export const parseOutputSections = (body: string): Map<string, string> => {
  const lines = body.split('\n')
  const inFence = toInFence(lines)
  const starts = lines.flatMap((line, index) => {
    const match = inFence[index] ? null : line.match(COMMAND_SECTION)

    return match ? [{ line: index, name: match[1] }] : []
  })

  // A second section for one command would replace the first in the map.
  const repeated = starts.find((start, index) =>
    starts.some((other, otherIndex) => otherIndex < index && other.name === start.name)
  )

  if (repeated) {
    throw new Error(`cli reference: the output topic has two sections for \`${repeated.name}\``)
  }

  return new Map(
    starts.map(({ line, name }) => {
      const after = lines.slice(line + 1)
      const endOffset = after.findIndex(
        (text, offset) => !inFence[line + 1 + offset] && SECTION_END.test(text)
      )
      const sectionLines = endOffset === -1 ? after : after.slice(0, endOffset)

      return [name, sectionLines.join('\n').trim()]
    })
  )
}

/** The API ref after `skmtc api`, as in `skmtc api @acme/pets publish`. */
const API_REF = /(skmtc\s+api)\s+(?:@[^\s`]+|<@[^\s`>]+>)/g

/**
 * Whether a topic names the command in code: `skmtc generate`, or
 * `skmtc api publish` for a command of two words. An API ref after
 * `skmtc api` does not count: `skmtc api @acme/pets publish` names
 * `api publish`.
 */
export const namesCommand = ({ topic, name }: NamesCommandArgs): boolean => {
  const words = name.split(' ')
  const prefix = ['skmtc', ...words.slice(0, -1)].join(' ')
  const text = topic.body.replace(API_REF, '$1')

  return findCodeUses({ text, prefix }).includes(words[words.length - 1])
}

/**
 * The reference for these descriptors. A section of the `output` topic that
 * names no command is an error: its text would be in no command's entry.
 */
export const buildCliReference = ({
  descriptors,
  topics,
  cliVersion
}: BuildCliReferenceArgs): CliReference => {
  const outputTopic = topics.find(topic => topic.id === OUTPUT_TOPIC_ID)

  if (!outputTopic) {
    throw new Error(`cli reference: the guide has no \`${OUTPUT_TOPIC_ID}\` topic`)
  }

  const sections = parseOutputSections(outputTopic.body)
  const names = descriptors.map(descriptor => descriptor.name)
  const stray = [...sections.keys()].find(name => !names.includes(name))

  if (stray !== undefined) {
    throw new Error(
      `cli reference: the \`${OUTPUT_TOPIC_ID}\` topic has a section for \`${stray}\`, ` +
        'which is not in COMMAND_DESCRIPTORS'
    )
  }

  return {
    cliVersion,
    commands: descriptors.map(({ name, description, args, flags, agentMode }) => ({
      name,
      description,
      args,
      flags,
      agentMode,
      jsonOutput: sections.get(name) ?? null,
      guideTopics: topics
        .filter(topic => namesCommand({ topic, name }))
        .map(({ id, summary }) => ({ id, summary }))
    }))
  }
}

/** The `version` of the text of `cli/deno.json`. */
export const toCliVersion = (denoJsonText: string): string => {
  const parsed: unknown = JSON.parse(denoJsonText)
  const version = isRecord(parsed) ? parsed.version : undefined

  if (typeof version !== 'string') {
    throw new Error('cli reference: cli/deno.json has no `version`')
  }

  return version
}

/** The text of `cli-reference.json`. */
export const renderCliReference = (reference: CliReference): string =>
  `${JSON.stringify(reference, null, 2)}\n`

/**
 * The text that `cli-reference.json` in `cliDir` must hold: the command
 * descriptors, the guide in `cliDir/guide` and the version in
 * `cliDir/deno.json`.
 */
export const readCliReference = async (cliDir: string): Promise<string> =>
  renderCliReference(
    buildCliReference({
      descriptors: COMMAND_DESCRIPTORS,
      topics: buildGuideTopics(await readGuideSources(join(cliDir, 'guide'))),
      cliVersion: toCliVersion(await Deno.readTextFile(join(cliDir, 'deno.json')))
    })
  )
