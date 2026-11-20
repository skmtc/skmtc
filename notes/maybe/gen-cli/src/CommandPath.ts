import type { GenerateContextType, OasOperation } from '@skmtc/core'
import { sanitizeIdentifier } from '@skmtc/lang-typescript'
import invariant from 'tiny-invariant'
import { match } from 'ts-pattern'
import { CliGroup } from './CliGroup.ts'
import type { CliParent } from './CliParent.ts'
import { CliProgram } from './CliProgram.ts'
import { CliWords } from './CliWords.ts'
import { type CommandSettings, CommandSettingsChoice } from './CommandSettings.ts'
import type { EnrichmentSchema } from './enrichments.ts'
import { GroupKey } from './GroupCatalog.ts'
import { CLI_ROOT } from './paths.ts'

/** Arguments for {@link GroupPath}. */
type GroupPathArgs = {
  /** One name for each level of the group, top level first. */
  levels: CliWords[]
}

/**
 * A group's place in the command tree, and where the group is written.
 * Pure: the name and file follow from the levels alone, so a command can find
 * its group, and a group its parent, before either is built.
 */
export class GroupPath {
  readonly kind = 'group'
  levels: CliWords[]
  /** The group's own name: its last level. */
  name: CliWords
  /** `databases.tables`: the key of the group's help in the `GroupCatalog`. */
  key: string
  /** `databasesTablesGroup`: the group's identifier in its index file. */
  identifier: string
  /** `@/cli/databases/tables/index.generated.ts`. */
  indexFile: string

  constructor({ levels }: GroupPathArgs) {
    const name = levels.at(-1)

    invariant(name !== undefined, 'a group has at least one level')

    this.levels = levels
    this.name = name
    this.key = new GroupKey({ names: levels.map((level) => level.kebab) }).key
    this.identifier = sanitizeIdentifier(
      `${new CliWords({ text: levels.flatMap((level) => level.words).join(' ') }).camel}Group`,
    )
    this.indexFile = `${CLI_ROOT}/${levels.map((level) => level.kebab).join('/')}/index.generated.ts`
  }

  /** The group above this one, or the program for a top-level group. */
  toParent(): ParentPath {
    return this.levels.length === 1 ? new ProgramPath() : new GroupPath({ levels: this.levels.slice(0, -1) })
  }

  /** A new, empty producer for this group. */
  toProducer(context: GenerateContextType): CliParent {
    return new CliGroup({ context, path: this })
  }
}

/** The root of the command tree: the program, `cli`, in `@/cli/index.generated.ts`. */
export class ProgramPath {
  readonly kind = 'program'
  identifier = 'cli'
  indexFile = `${CLI_ROOT}/index.generated.ts`

  /** A new, empty producer for the program. */
  toProducer(context: GenerateContextType): CliParent {
    return new CliProgram({ context })
  }
}

/** What a command or a group is added to. */
export type ParentPath = GroupPath | ProgramPath

/** The names a method gives a command when they differ from the method's own: any other method names itself (`delete`, `head`). */
const METHOD_NAMES: Readonly<Record<string, string>> = { post: 'create', put: 'update', patch: 'edit' }

/** Arguments for {@link PathNaming}. */
type PathNamingArgs = {
  operation: OasOperation
}

/**
 * The group path and the name that method and path give a command (spec
 * §5.2), for the settings that do not set them. The group path is the
 * path's static segments, and the name comes from the HTTP method: `get` for
 * one item, `list` for many. An action, a POST whose last segment is static
 * and follows a parameter (`/databases/{id}/query`), is named by that
 * segment, which is then not a group.
 */
class PathNaming {
  group: string[]
  name: string

  constructor({ operation }: PathNamingArgs) {
    const segments = operation.path.split('/').filter((segment) => segment !== '')
    const statics = segments.filter((segment) => !segment.startsWith('{'))
    const last = segments.at(-1) ?? ''
    const endsWithParameter = last.startsWith('{')
    const isAction = operation.method === 'post' && last !== '' && !endsWithParameter &&
      (segments.at(-2) ?? '').startsWith('{')

    this.group = isAction ? statics.slice(0, -1) : statics
    this.name = match({ isAction, method: operation.method, endsWithParameter })
      .with({ isAction: true }, () => last)
      .with({ method: 'get', endsWithParameter: true }, () => 'get')
      .with({ method: 'get' }, () => 'list')
      .otherwise(({ method }) => METHOD_NAMES[method] ?? method)
  }
}

/** Arguments for {@link CommandPath}. */
type CommandPathArgs = {
  /** The operation the command calls. */
  operation: OasOperation
  /** The enrichments for this operation, as the identity statics receive them. */
  enrichments: EnrichmentSchema
  /** An index into the operation's aliases (spec R3a), or `undefined` for its own command. */
  alias?: number
}

/**
 * The command's place in the tree (spec R3). The group path and the name come
 * from the settings when they are set (spec §4), else from method and path
 * (spec §5.2, {@link PathNaming}).
 *
 * Pure, so the base's identity statics can build it before the command is
 * constructed.
 */
export class CommandPath {
  settings: CommandSettings
  /** The group the command is added to, or the program for a root command. */
  parent: ParentPath
  /** Every name from the top level down, the command's own last: `databases tables list`. */
  fullName: CliWords[]
  name: CliWords
  /** `databasesTablesListCommand`: the command's identifier in its own file. */
  identifier: string
  /** `@/cli/databases/tables/list.generated.ts`. */
  file: string

  constructor({ operation, enrichments, alias }: CommandPathArgs) {
    const naming = new PathNaming({ operation })

    this.settings = new CommandSettingsChoice({ operation, enrichment: enrichments.subject, alias }).settings

    const levels = (this.settings.group ?? naming.group).map((text) => new CliWords({ text }))

    this.parent = levels.length === 0 ? new ProgramPath() : new GroupPath({ levels })
    this.name = new CliWords({ text: this.settings.name ?? naming.name })
    this.fullName = [...levels, this.name]
    this.identifier = sanitizeIdentifier(
      `${new CliWords({ text: this.fullName.flatMap((name) => name.words).join(' ') }).camel}Command`,
    )
    this.file = `${CLI_ROOT}/${this.fullName.map((name) => name.kebab).join('/')}.generated.ts`
  }
}
