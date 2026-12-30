import invariant from 'tiny-invariant'
import { hasWorkspaceAnchor, normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { RubyFile } from '@/src/RubyFile.ts'
import { RubyImport, type RubyImportArg } from '@/src/RubyImport.ts'
import { RubyDefinition } from '@/src/RubyDefinition.ts'
import type { RubyIdentifier } from '@/src/RubyIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * What a Ruby generator can register in a file.
 *
 * There is no `reExports` field: Ruby has no re-export.
 */
export type RubyRegisterArgs = {
  /**
   * What the file imports: the name of a library (`'time'`), or
   * `{ path, name }` for a constant of another file of the project. The
   * producer that writes a name of a library registers its import.
   */
  imports?: RubyImportArg[]
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file, below the magic comment. It replaces
   * the line that says the file is generated. The last value that is not
   * `undefined` stays.
   */
  custom?: Stringable
}

/**
 * Ruby's register function, behind
 * {@link import('@/src/RubySnippet.ts').RubySnippet}'s `register` and the
 * projection bases.
 *
 * It makes the {@link RubyFile} on the first write, changes the concise
 * imports into {@link RubyImport} objects, and passes them to the engine.
 * It throws when the file exists and another language made it.
 */
export const register = (
  context: GenerateContextType,
  args: RubyRegisterArgs & { destinationPath: WorkspacePath }
): void => {
  const file =
    context.getFile(args.destinationPath) ??
    context.addFile(
      new RubyFile({
        path: args.destinationPath,
        settings: context.settings
      })
    )

  invariant(
    file instanceof RubyFile,
    `Cannot register Ruby content into '${file.path}': another language made the file`
  )

  context.register({
    imports: (args.imports ?? []).map(argument => {
      const { path, name } = RubyImport.fromConcise(argument)

      // An export path has more than one spelling, and the engine registers the normalized one.
      return new RubyImport({
        path: hasWorkspaceAnchor(path) ? normalizeWorkspacePath(path) : path,
        name
      })
    }),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path
  })
}

/** Arguments for {@link defineAndRegister}. */
export type RubyDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: RubyIdentifier
  value: Value
  destinationPath: WorkspacePath
}

/**
 * Makes a {@link RubyDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Where one
 * definition must serve many callers, make it a projection and call
 * `context.insert`, which builds it once.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: RubyDefineAndRegisterArgs<Value>
): RubyDefinition<Value> => {
  const definition = new RubyDefinition({ context, identifier, value, description: nothing })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
