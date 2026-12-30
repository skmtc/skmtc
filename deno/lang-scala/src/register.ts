import invariant from 'tiny-invariant'
import { hasWorkspaceAnchor, normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import type { GenerateContextType } from '@skmtc/core/generate'
import { ScalaFile } from '@/src/ScalaFile.ts'
import { ScalaImport } from '@/src/ScalaImport.ts'
import { ScalaDefinition } from '@/src/ScalaDefinition.ts'
import type { ScalaIdentifier } from '@/src/ScalaIdentifier.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * What a Scala generator can register in a file.
 *
 * There is no `reExports` field: this package writes no `export` clause.
 */
export type ScalaRegisterArgs = {
  /**
   * The names that the file imports, by package:
   * `{ 'io.circe': ['Decoder', 'Encoder'], 'io.circe.syntax': ['*'] }`.
   * The producer that writes a name registers its import.
   */
  imports?: Record<string, string[]>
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
 * Scala's register function, behind
 * {@link import('@/src/ScalaSnippet.ts').ScalaSnippet}'s `register` and the
 * projection bases.
 *
 * It makes the {@link ScalaFile} on the first write, changes the concise
 * imports into {@link ScalaImport} objects, and passes them to the engine.
 * It throws when the file exists and another language made it.
 */
export const register = (
  context: GenerateContextType,
  args: ScalaRegisterArgs & { destinationPath: WorkspacePath },
): void => {
  const file = context.getFile(args.destinationPath) ??
    context.addFile(
      new ScalaFile({
        path: args.destinationPath,
        settings: context.settings,
      }),
    )

  invariant(
    file instanceof ScalaFile,
    `Cannot register Scala content into '${file.path}': another language made the file`,
  )

  context.register({
    imports: Object.entries(args.imports ?? {}).map(
      ([module, names]) =>
        // An export path has more than one spelling, and the engine registers the normalized one.
        new ScalaImport({
          module: hasWorkspaceAnchor(module) ? normalizeWorkspacePath(module) : module,
          names,
        }),
    ),
    definitions: args.definitions,
    custom: args.custom,
    destinationPath: file.path,
  })
}

/** Arguments for {@link defineAndRegister}. */
export type ScalaDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: ScalaIdentifier
  value: Value
  destinationPath: WorkspacePath
}

/**
 * Makes a {@link ScalaDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Where one
 * definition must serve many callers, make it a projection and call
 * `context.insert`, which builds it once.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: ScalaDefineAndRegisterArgs<Value>,
): ScalaDefinition<Value> => {
  const definition = new ScalaDefinition({ context, identifier, value, description: nothing })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
