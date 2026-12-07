import { type GenerateContextType, List as Words, type Maybe } from '@skmtc/core'
import { createVariable, defineAndRegister, List } from '@skmtc/lang-typescript'
import { CliApi } from './CliApi.ts'
import {
  CliDescription,
  CliExitOverride,
  CliGlobalOption,
  CliHelpAfter,
  CliNewCommand,
  CliSortHelp,
  CliVersion,
} from './CliCalls.ts'
import { CliProse } from './CliProse.ts'
import { CliParent } from './CliParent.ts'
import { GroupCatalog } from './GroupCatalog.ts'
import { API_FILE, CLI_ROOT, LIB_LAZY } from './paths.ts'
import { ProgramSettings } from './ProgramSettings.ts'

/** Arguments for {@link CliProgram}. */
type CliProgramArgs = {
  context: GenerateContextType
}

/**
 * The root command, `cli`, in `@/cli/index.generated.ts`. The first top-level
 * group or root command creates it. It builds the `GroupCatalog` that every
 * group reads its help from, and `api`, which every command imports.
 *
 * Spec R42: the children are not in the chain. They load on demand, so they
 * are exported as `lazyChildren`, one entry per line, and `bin.ts` adds them
 * with `addLazyChildren`, which loads only the one the arguments call.
 */
export class CliProgram extends CliParent {
  newCommand: CliNewCommand
  version: CliVersion
  /** The `description` setting, else the document's `info.description`. `nothing` when there is none. */
  description: Maybe<CliDescription>
  /** Spec R40: tell agents how to see a request. */
  schemaHelp: CliHelpAfter
  sortHelp: CliSortHelp
  exitOverride: CliExitOverride
  /** Spec R26: the base URL, before its environment variable and `servers[0]`. */
  baseUrl: CliGlobalOption
  /** Spec R8: one global option for each context parameter. */
  contextOptions: List<CliGlobalOption[], '\n  ', 'none'>

  constructor({ context }: CliProgramArgs) {
    const settings = new ProgramSettings({ context })
    const destinationPath = `${CLI_ROOT}/index.generated.ts`
    const catalog = new GroupCatalog({ extensionFields: settings.extensionFields, groups: settings.groups })

    // A document value of the wrong type was left out: a warning, as on a command.
    catalog.problems.forEach((problem) => context.logger.warn(problem))

    super({ context, catalog, children: new List([], { separator: ',\n  ', bookends: '[]' }) })

    this.newCommand = new CliNewCommand({ context, cliName: settings.bin })
    this.version = new CliVersion({ context, text: settings.version })
    this.description = CliDescription.from({ context, text: new CliProse({ text: settings.description }).text })
    this.schemaHelp = new CliHelpAfter({
      context,
      text: 'To see the request a command sends, without sending it, run the command with --schema.',
    })
    this.sortHelp = new CliSortHelp({ context })
    this.exitOverride = new CliExitOverride({ context, destinationPath })
    this.baseUrl = new CliGlobalOption({
      context,
      cliName: 'base-url',
      short: undefined,
      description: `The API's base URL (else ${settings.envPrefix}_BASE_URL, else the document's first server)`,
    })
    this.contextOptions = new List(
      Object.values(settings.contextParameters).map(({ option, short, env, description }) =>
        new CliGlobalOption({
          context,
          cliName: option,
          short,
          description: `${new Words([new CliProse({ text: description }).text, `(else ${env})`], ' ')}`,
        })
      ),
      { separator: '\n  ' },
    )

    this.register({ imports: { commander: ['Command'] }, destinationPath })

    defineAndRegister(context, {
      identifier: createVariable('lazyChildren', { typeName: 'LazyChild[]' }),
      value: this.children,
      destinationPath,
    })
    this.register({ imports: { [LIB_LAZY]: [{ name: 'LazyChild', type: 'type' }] }, destinationPath })

    const found = context.findDefinition({ name: 'api', exportPath: API_FILE })

    if (found === undefined) {
      defineAndRegister(context, {
        identifier: createVariable('api'),
        value: new CliApi({ context, settings }),
        destinationPath: API_FILE,
      })
    }
  }

  override toString(): string {
    return `${this.newCommand}
  ${this.version}
  ${this.description}
  ${this.schemaHelp}
  ${this.sortHelp}
  ${this.exitOverride}
  ${this.baseUrl}
  ${this.contextOptions}`
  }
}
