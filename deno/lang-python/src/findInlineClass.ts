import invariant from 'npm:tiny-invariant@1.3.3'
import { SnippetBase } from '@skmtc/core'
import type { DefinitionBase, GenerateContextType, StackTrail } from '@skmtc/core'

export type FindInlineClassArgs = {
  /** The name of the class: `toInlineClassName` of the schema, with the generator's suffix. */
  name: string
  /** Where the inline schema is in the document. */
  stackTrail: StackTrail
  /** The file that declares the class. */
  destinationPath: string
}

/** The place in the document of the schema that a definition was made from. */
const toSource = (definition: DefinitionBase): string =>
  definition.value instanceof SnippetBase && !definition.value.stackTrail.isEmpty()
    ? `the schema at '${definition.value.stackTrail.toSchemaPointer()}'`
    : 'a definition that is not an inline schema'

/**
 * The class of an inline schema, when the file already has it.
 *
 * - No definition of that name in the file: `undefined`. The caller
 *   registers the class.
 * - A definition of that name that was made from the same schema: that
 *   definition. A second walk of one schema gets the class of the first.
 * - A definition of that name that was made from another schema: an
 *   error that names both. Two schemas never get one class.
 * - A definition of that name that is not an inline class, or a schema
 *   with no place in the document: the same error.
 *
 * The error fails the subject, and a failed subject fails the run: the
 * run then writes no file. That is the choice here. A class with the
 * fields of another schema is wrong output that nothing reports.
 *
 * The schema of a definition is the `stackTrail` of its value. So the
 * caller makes the value of the class with the `stackTrail` of the schema:
 *
 * ```ts
 * const model = new PydanticModel({ context, objectSchema, ... }) // stackTrail: objectSchema.stackTrail.clone()
 *
 * findInlineClass(context, { name, stackTrail: objectSchema.stackTrail, destinationPath }) ??
 *   this.defineAndRegister({ identifier: createClass(name), value: model, destinationPath })
 * ```
 *
 * It reads one file. A component that the file imports under the same
 * name is not a definition of the file: `PyFile` stops the run for that
 * when it renders.
 */
export const findInlineClass = (
  context: GenerateContextType,
  { name, stackTrail, destinationPath }: FindInlineClassArgs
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
    `'${destinationPath}' has two schemas for the class '${name}': ${toSource(definition)}, ` +
      `and the inline schema at '${pointer}'. Their places in the document give the same name. ` +
      `Move one of them to components.schemas under a name of its own: in the document, ` +
      `or with an overlay when the document is not yours. Or clone the generator and change the name.`
  )

  return definition
}
