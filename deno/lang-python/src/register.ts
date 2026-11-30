import invariant from 'npm:tiny-invariant@1.3.3'
import { normalizeWorkspacePath } from '@skmtc/core'
import type { DefinitionBase, GenerateContextType, GeneratedValue, Stringable } from '@skmtc/core'
import { PyFile } from '@/src/PyFile.ts'
import { PyImport, type PyImportNameArg } from '@/src/PyImport.ts'
import { PyDefinition } from '@/src/PyDefinition.ts'
import type { PyIdentifier } from '@/src/PyIdentifier.ts'

/**
 * What a Python generator can register in a file.
 *
 * There is no `reExports` field: a Python module passes a name on by
 * importing it.
 */
export type PyRegisterArgs = {
  /**
   * Imports by module: a dotted module (`'pydantic'`) for a library, or an
   * export path (`'@/petstore/types/pet.py'`) for a file of the project.
   * A module with an empty list of names renders `import module`.
   */
  imports?: Record<string, PyImportNameArg[]>
  /**
   * Imports that render below the definitions of the file. Register one for
   * a reference that closes a cycle between two modules, beside the import
   * that the engine writes for it: the statement then moves down.
   */
  deferredImports?: Record<string, PyImportNameArg[]>
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file, above every import: a comment that says
   * the file is generated. The last value that is not `undefined` stays.
   */
  custom?: Stringable
}

/**
 * Python's register function, behind {@link import('@/src/PySnippet.ts').PySnippet}'s
 * `register` and the projection bases.
 *
 * It makes the {@link PyFile} on the first write, changes the concise
 * imports into {@link PyImport} objects, and passes them to the engine.
 * It throws when the file exists and another language made it.
 */
export const register = (
  context: GenerateContextType,
  args: PyRegisterArgs & { destinationPath: string }
): void => {
  const file =
    context.getFile(args.destinationPath) ??
    context.addFile(
      new PyFile({
        path: normalizeWorkspacePath(args.destinationPath),
        settings: context.settings
      })
    )

  invariant(
    file instanceof PyFile,
    `Cannot register Python content into '${file.path}': another language made the file`
  )

  context.register({
    imports: [
      ...Object.entries(args.imports ?? {}).map(([module, names]) =>
        PyImport.fromConcise(module, names)
      ),
      ...Object.entries(args.deferredImports ?? {}).map(([module, names]) =>
        PyImport.fromConcise(module, names, { deferred: true })
      )
    ],
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path
  })
}

/** Arguments for {@link defineAndRegister}. */
export type PyDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: PyIdentifier
  value: Value
  destinationPath: string
}

/**
 * Makes a {@link PyDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Call
 * `context.findDefinition` before it where one definition must serve many
 * callers.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: PyDefineAndRegisterArgs<Value>
): PyDefinition<Value> => {
  const definition = new PyDefinition({ context, identifier, value })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
