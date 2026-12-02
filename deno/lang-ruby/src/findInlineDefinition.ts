import invariant from 'tiny-invariant'
import { SnippetBase } from '@skmtc/core/dsl'
import type { DefinitionBase } from '@skmtc/core/dsl'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { StackTrail } from '@skmtc/core/StackTrail'

/** Arguments for {@link findInlineDefinition}. */
export type FindInlineDefinitionArgs = {
  /** The name of the constant: from `toInlineConstantName`. */
  name: string
  /** The place of the inline schema in the document. */
  stackTrail: StackTrail
  /** The file of the declaration. */
  destinationPath: string
}

const toSource = (definition: DefinitionBase): string =>
  definition.value instanceof SnippetBase && !definition.value.stackTrail.isEmpty()
    ? `the schema at '${definition.value.stackTrail.toSchemaPointer()}'`
    : 'a definition that is not an inline schema'

/**
 * The declaration of an inline schema, when an earlier walk of the same
 * schema made it. `undefined` says that the caller declares it now.
 *
 * `context.findDefinition` compares the name and the file only. Two
 * schemas at two places can give one name, and the second would then get
 * the class of the first, with other members. This function stops the
 * run for that, and its message names both places.
 */
export const findInlineDefinition = (
  context: GenerateContextType,
  { name, stackTrail, destinationPath }: FindInlineDefinitionArgs
): DefinitionBase | undefined => {
  const definition = context.findDefinition({ name, exportPath: destinationPath })

  if (!definition) {
    return undefined
  }

  const pointer = stackTrail.toSchemaPointer()

  // A schema with no place in the document is the same as no other schema.
  invariant(
    !stackTrail.isEmpty() &&
      definition.value instanceof SnippetBase &&
      definition.value.stackTrail.toSchemaPointer() === pointer,
    `'${destinationPath}' has two schemas for the constant '${name}': ${toSource(definition)}, ` +
      `and the inline schema at '${pointer}'. Their places in the document give the same name. ` +
      `Move one of them to components.schemas under a name of its own: in the document, ` +
      `or with an overlay when the document is not yours. Or clone the generator and change the name.`
  )

  return definition
}
