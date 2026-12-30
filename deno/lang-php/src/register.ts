import invariant from 'tiny-invariant'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { PhpFile } from '@/src/PhpFile.ts'
import { PhpImport, type PhpImportArg } from '@/src/PhpImport.ts'
import { PhpDefinition } from '@/src/PhpDefinition.ts'
import type { PhpIdentifier } from '@/src/PhpIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * What a PHP generator can register in a file.
 *
 * There is no `reExports` field: PHP has no re-export.
 */
export type PhpRegisterArgs = {
  /**
   * The classes that the file names: `['JsonSerializable']`. Each is the
   * full name of a class, with its namespace and no leading backslash.
   * The file writes a `use` line for each, so the code names the class by
   * its short name.
   */
  imports?: PhpImportArg[]
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file, below `<?php`. It replaces the line that
   * says the file is generated. The last value that is not `undefined`
   * stays.
   */
  custom?: Stringable
}

/**
 * PHP's register function, behind {@link import('@/src/PhpSnippet.ts').PhpSnippet}'s
 * `register` and the projection bases.
 *
 * It makes the {@link PhpFile} on the first write, changes the concise
 * imports into {@link PhpImport} objects, and passes them to the engine.
 * It throws when the file exists and another language made it.
 */
export const register = (
  context: GenerateContextType,
  args: PhpRegisterArgs & { destinationPath: WorkspacePath },
): void => {
  const file = context.getFile(args.destinationPath) ??
    context.addFile(
      new PhpFile({
        path: args.destinationPath,
        settings: context.settings,
      }),
    )

  invariant(
    file instanceof PhpFile,
    `Cannot register PHP content into '${file.path}': another language made the file`,
  )

  context.register({
    imports: (args.imports ?? []).map((argument) => {
      const { name, path, alias } = PhpImport.fromConcise(argument)

      // An export path has more than one spelling, and the engine registers the normalized one.
      return new PhpImport({
        name,
        alias,
        path: path.map((path) => normalizeWorkspacePath(path)),
      })
    }),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path,
  })
}

/** Arguments for {@link defineAndRegister}. */
export type PhpDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: PhpIdentifier
  value: Value
  destinationPath: WorkspacePath
}

/**
 * Makes a {@link PhpDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Where one
 * definition must serve many callers, make it a projection and call
 * `context.insert`, which builds it once.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: PhpDefineAndRegisterArgs<Value>,
): PhpDefinition<Value> => {
  const definition = new PhpDefinition({ context, identifier, value, description: nothing })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
