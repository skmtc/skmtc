import invariant from 'npm:tiny-invariant@1.3.3'
import { hasWorkspaceAnchor, normalizeWorkspacePath } from '@skmtc/core'
import type { DefinitionBase, GenerateContextType, GeneratedValue, Stringable } from '@skmtc/core'
import { PyFile } from '@/src/PyFile.ts'
import { PyImport, type PyImportNameArg } from '@/src/PyImport.ts'
import { PyDefinition } from '@/src/PyDefinition.ts'
import type { PyIdentifier } from '@/src/PyIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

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
  args: PyRegisterArgs & { destinationPath: WorkspacePath }
): void => {
  const file =
    context.getFile(args.destinationPath) ??
    context.addFile(
      new PyFile({
        path: args.destinationPath,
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
        PyImport.fromConcise(toModuleKey(module), names)
      ),
      ...Object.entries(args.deferredImports ?? {}).map(([module, names]) =>
        PyImport.fromConcise(toModuleKey(module), names, { deferred: true })
      )
    ],
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path
  })
}

/**
 * A module as the file keys it. An export path has more than one spelling
 * (`@/a/b.py`, `./a/b.py`), and the engine registers the normalized one.
 * With one spelling, a deferred import merges with its plain twin, and the
 * file knows an import of itself.
 */
const toModuleKey = (module: string): string =>
  hasWorkspaceAnchor(module) ? normalizeWorkspacePath(module) : module

/** Arguments for {@link defineAndRegister}. */
export type PyDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: PyIdentifier
  value: Value
  destinationPath: WorkspacePath
}

/**
 * Makes a {@link PyDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Where one
 * definition must serve many callers, make it a projection and call
 * `context.insert`, which builds it once.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: PyDefineAndRegisterArgs<Value>
): PyDefinition<Value> => {
  const definition = new PyDefinition({ context, identifier, value })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
