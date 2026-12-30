import invariant from 'npm:tiny-invariant@1.3.3'
import { hasWorkspaceAnchor, normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { GoFile } from '@/src/GoFile.ts'
import { GoImport, type GoImportArg } from '@/src/GoImport.ts'
import { GoDefinition } from '@/src/GoDefinition.ts'
import type { GoIdentifier } from '@/src/GoIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * What a Go generator can register in a file.
 *
 * There is no `reExports` field: Go has no re-export.
 */
export type GoRegisterArgs = {
  /**
   * The packages that the file imports: `['context', 'net/http']`. Go
   * refuses a file that imports a package and does not use it, so the
   * producer that writes a name of a package registers its import.
   */
  imports?: GoImportArg[]
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file, above the `package` line. It replaces
   * the line that says the file is generated. The last value that is not
   * `undefined` stays.
   */
  custom?: Stringable
}

/**
 * Go's register function, behind {@link import('@/src/GoSnippet.ts').GoSnippet}'s
 * `register` and the projection bases.
 *
 * It makes the {@link GoFile} on the first write, changes the concise
 * imports into {@link GoImport} objects, and passes them to the engine.
 * It throws when the file exists and another language made it.
 */
export const register = (
  context: GenerateContextType,
  args: GoRegisterArgs & { destinationPath: WorkspacePath }
): void => {
  const file =
    context.getFile(args.destinationPath) ??
    context.addFile(
      new GoFile({
        path: args.destinationPath,
        settings: context.settings
      })
    )

  invariant(
    file instanceof GoFile,
    `Cannot register Go content into '${file.path}': another language made the file`
  )

  context.register({
    imports: (args.imports ?? []).map(argument => {
      const { path, alias } = GoImport.fromConcise(argument)

      // An export path has more than one spelling, and the engine registers the normalized one.
      return new GoImport({
        path: hasWorkspaceAnchor(path) ? normalizeWorkspacePath(path) : path,
        alias
      })
    }),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path
  })
}

/** Arguments for {@link defineAndRegister}. */
export type GoDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: GoIdentifier
  value: Value
  destinationPath: WorkspacePath
}

/**
 * Makes a {@link GoDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Where one
 * definition must serve many callers, make it a projection with params and
 * call `context.insert`, which builds it once.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: GoDefineAndRegisterArgs<Value>
): GoDefinition<Value> => {
  const definition = new GoDefinition({ context, identifier, value, description: nothing })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
