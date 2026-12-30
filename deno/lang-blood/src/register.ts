import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import invariant from 'tiny-invariant'
import type { DefinitionBase } from '@skmtc/core/Definition'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { nothing } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { BloodDefinition } from '@/src/BloodDefinition.ts'
import { BloodFile } from '@/src/BloodFile.ts'
import type { BloodIdentifier } from '@/src/BloodIdentifier.ts'

/**
 * What a Blood generator can register in a file. There is no field for
 * imports: Blood code names a thing of another package by its path.
 */
export type BloodRegisterArgs = {
  /** Definitions to add to the file. */
  definitions?: (DefinitionBase | undefined)[]
  /**
   * Leading content of the file, above the `namespace` line. It replaces
   * the line that says the file is generated. The last value that is not
   * `undefined` stays.
   */
  custom?: Stringable
}

/**
 * Blood's register function, behind
 * {@link import('@/src/BloodSnippet.ts').BloodSnippet}'s `register` and the
 * projection bases.
 *
 * It makes the {@link BloodFile} on the first write. It throws when the
 * file exists and another language made it.
 */
export const register = (
  context: GenerateContextType,
  { definitions, custom, destinationPath }: BloodRegisterArgs & { destinationPath: WorkspacePath }
): void => {
  const file =
    context.getFile(destinationPath) ??
    context.addFile(
      new BloodFile({ path: destinationPath, settings: context.settings })
    )

  invariant(
    file instanceof BloodFile,
    `Cannot register Blood content into '${file.path}': another language made the file`
  )

  context.register({ definitions, custom, destinationPath: file.path })
}

/** Arguments for {@link defineAndRegister}. */
export type BloodDefineAndRegisterArgs<Value extends GeneratedValue> = {
  identifier: BloodIdentifier
  value: Value
  destinationPath: WorkspacePath
}

/**
 * Makes a {@link BloodDefinition} from `value` and registers it at
 * `destinationPath`.
 *
 * It does not look for a definition of the same name first. Where one
 * definition must serve many callers, make it a projection with params and
 * call `context.insert`, which builds it once.
 */
export const defineAndRegister = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { identifier, value, destinationPath }: BloodDefineAndRegisterArgs<Value>
): BloodDefinition<Value> => {
  const definition = new BloodDefinition({ context, identifier, value, description: nothing })

  register(context, { definitions: [definition], destinationPath })

  return definition
}
