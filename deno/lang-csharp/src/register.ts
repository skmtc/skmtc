import invariant from 'tiny-invariant'
import { hasWorkspaceAnchor, normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { CsFile } from '@/src/CsFile.ts'
import { CsImport } from '@/src/CsImport.ts'
import { CsDefinition } from '@/src/CsDefinition.ts'
import type { CsIdentifier } from '@/src/CsIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * What a C# generator can register in a file.
 *
 * There is no `reExports` field: C# has no re-export.
 */
export type CsRegisterArgs = {
  /**
   * The namespaces that the file imports:
   * `['System', 'System.Text.Json.Serialization']`. The producer that
   * writes a name of a namespace registers its import. A namespace that
   * is `undefined` is no import: a keyword (`string`) has none.
   */
  imports?: (string | undefined)[]
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file, above its first `using`. It replaces the
   * lines that say the file is generated. The last value that is not
   * `undefined` stays.
   */
  custom?: Stringable
}

/**
 * C#'s register function, behind {@link import('@/src/CsSnippet.ts').CsSnippet}'s
 * `register` and the projection bases.
 *
 * It makes the {@link CsFile} on the first write, changes the namespaces
 * into {@link CsImport} objects, and passes them to the engine. It throws
 * when the file exists and another language made it.
 */
export const register = (
  context: GenerateContextType,
  args: CsRegisterArgs & { destinationPath: WorkspacePath }
): void => {
  const file =
    context.getFile(args.destinationPath) ??
    context.addFile(
      new CsFile({
        path: args.destinationPath,
        settings: context.settings
      })
    )

  invariant(
    file instanceof CsFile,
    `Cannot register C# content into '${file.path}': another language made the file`
  )

  context.register({
    // An export path has more than one spelling, and the engine registers the normalized one.
    imports: (args.imports ?? [])
      .filter(path => path !== undefined)
      .map(
        path =>
          new CsImport({ path: hasWorkspaceAnchor(path) ? normalizeWorkspacePath(path) : path })
      ),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path
  })
}

/** Arguments for {@link defineAndRegister}. */
export type CsDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: CsIdentifier
  value: Value
  destinationPath: WorkspacePath
}

/**
 * Makes a {@link CsDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Where one
 * definition must serve many callers, make it a projection and call
 * `context.insert`, which builds it once.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: CsDefineAndRegisterArgs<Value>
): CsDefinition<Value> => {
  const definition = new CsDefinition({ context, identifier, value, description: nothing })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
