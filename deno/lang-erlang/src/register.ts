import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { ErlangFile } from '@/src/ErlangFile.ts'
import { ErlangDefinition } from '@/src/ErlangDefinition.ts'
import type { ErlangIdentifier } from '@/src/ErlangIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * What an Erlang generator can register in a file.
 *
 * There is no `imports` field and no `reExports` field: an Erlang module
 * reads another module through its name, with no import, and Erlang has
 * no re-export.
 */
export type ErlangRegisterArgs = {
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file, above the `-module` line. It replaces
   * the line that says the file is generated. The last value that is not
   * `undefined` stays.
   */
  custom?: Stringable
}

/**
 * Erlang's register function, behind
 * {@link import('@/src/ErlangSnippet.ts').ErlangSnippet}'s `register` and
 * the projection bases.
 *
 * It makes the {@link ErlangFile} on the first write and passes the
 * definitions to the engine. It throws when the file exists and another
 * language made it.
 */
export const register = (
  context: GenerateContextType,
  args: ErlangRegisterArgs & { destinationPath: WorkspacePath },
): void => {
  const file = context.getFile(args.destinationPath) ??
    context.addFile(
      new ErlangFile({
        path: args.destinationPath,
        settings: context.settings,
      }),
    )

  if (!(file instanceof ErlangFile)) {
    throw new Error(
      `Cannot register Erlang content into '${file.path}': another language made the file`,
    )
  }

  context.register({
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path,
  })
}

/** Arguments for {@link defineAndRegister}. */
export type ErlangDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: ErlangIdentifier
  value: Value
  destinationPath: WorkspacePath
  /** The documentation of the declaration, or `nothing`. */
  description: Maybe<Stringable>
}

/**
 * Makes an {@link ErlangDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Where one
 * definition must serve many callers, make it a projection with params and
 * call `context.insert`, which builds it once.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath, description }: ErlangDefineAndRegisterArgs<Value>,
): ErlangDefinition<Value> => {
  const definition = new ErlangDefinition({ context, identifier, value, description })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
