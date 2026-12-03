import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { StackTrail } from '@skmtc/core/StackTrail'
import type { DefinitionBase } from '@skmtc/core/Definition'
import { defineAndRegister, toRsFile } from '@/src/register.ts'
import type { RsIdentifier } from '@/src/RsIdentifier.ts'
import { toInlineTypeName } from '@/src/toInlineTypeName.ts'

/** Arguments for {@link defineInlineType}. */
export type DefineInlineTypeArgs<Value extends GeneratedValue> = {
  /** The place of the inline schema in the document. */
  stackTrail: StackTrail
  /** The file that declares the type. */
  destinationPath: string
  /** The kind of the declaration: `createStruct`, `createEnum`. */
  createIdentifier: (name: string) => RsIdentifier
  /** What follows the head of the declaration. */
  value: Value
}

/**
 * Declares the type of an inline schema in `destinationPath`, and returns
 * its definition. Write the type as `definition.identifier.name`.
 *
 * Rust has no struct and no enum that a field can write in place: each is
 * a declaration with a name. The name is
 * {@link toInlineTypeName} of the schema's place.
 *
 * - A second walk of the same schema gets the definition of the first,
 *   and `value` is not used.
 * - Two schemas whose places give one name (`ship_to` and `shipTo` both
 *   give `OrderShipTo`) get two types: the second one has a number
 *   (`OrderShipTo2`). The file keeps the name of each place.
 * - A schema with no place in the document is the same as no other
 *   schema, and always gets a type of its own.
 */
export const defineInlineType = <Value extends GeneratedValue>(
  context: GenerateContextType,
  { stackTrail, destinationPath, createIdentifier, value }: DefineInlineTypeArgs<Value>
): DefinitionBase => {
  const { inlineNames } = toRsFile(context, destinationPath)

  const asked = toInlineTypeName(stackTrail)

  const name = stackTrail.isEmpty()
    ? inlineNames.claim(asked)
    : inlineNames.claimFor(stackTrail.toSchemaPointer(), asked)

  return (
    context.findDefinition({ name, exportPath: destinationPath }) ??
    defineAndRegister(context, { identifier: createIdentifier(name), value, destinationPath })
  )
}
