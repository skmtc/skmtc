import { type GenerateContextType, List, Maybe } from '@skmtc/core'
import { createVariable, defineAndRegister } from '@skmtc/lang-typescript'
import { CliApi } from './CliApi.ts'
import { CliDescription, CliExitOverride, CliGlobalOption } from './CliCalls.ts'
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
 * Spec R42: the program is a `LazyProgram`, a commander `Command` from the
 * base file `lazy.ts`. Each child is one `.addLazyChild({...})` call in the
 * chain, as a group's child is one `.addCommand(...)`. `bin.ts` calls
 * `cli.loadCalled(args)`, which loads only the child that the arguments call.
 */
export class CliProgram extends CliParent {
  /** The name of the program's binary. */
  cliName: string
  version: string
  /** The `description` setting, else the document's `info.description`. `nothing` when there is none. */
  description: Maybe<CliDescription>
  exitOverride: CliExitOverride
  /** Spec R26: the base URL, before its environment variable and `servers[0]`. */
  baseUrl: CliGlobalOption
  /** Spec R8: one global option for each context parameter. */
  contextOptions: List<CliGlobalOption>

  constructor({ context }: CliProgramArgs) {
    const settings = new ProgramSettings({ context })
    const destinationPath = `${CLI_ROOT}/index.generated.ts`
    const catalog = new GroupCatalog({ extensionFields: settings.extensionFields, groups: settings.groups })

    // A document value of the wrong type was left out: a warning, as on a command.
    catalog.problems.forEach((problem) => context.logger.warn(problem))

    super({ context, catalog })

    this.cliName = settings.bin
    this.version = settings.version
    this.description = settings.description.map((text) => new CliDescription({ context, text }))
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
          description: `${new List([Maybe.fromUndefined(description), `(else ${env})`], ' ')}`,
        })
      ),
      '\n  ',
    )

    this.register({ imports: { [LIB_LAZY]: ['LazyProgram'] }, destinationPath })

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
    // Spec R40: the help text tells agents how to see a request. Spec R37:
    // help lists the children by name.
    return `new LazyProgram('${this.cliName}')
  .version(${JSON.stringify(this.version)})
  ${this.description}
  .addHelpText('after', "To see the request a command sends, without sending it, run the command with --schema.")
  .configureHelp({ sortSubcommands: true })
  ${this.exitOverride}
  ${this.baseUrl}
  ${this.contextOptions}
  ${this.children}`
  }
}
