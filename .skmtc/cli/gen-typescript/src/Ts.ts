import { TsString } from './TsString.ts'
import { TsArray } from './TsArray.ts'
import { match } from 'ts-pattern'
import { TsRef } from './TsRef.ts'
import { TsRefSite } from './TsRefSite.ts'
import { TsObject } from './TsObject.ts'
import { TsUnion } from './TsUnion.ts'
import { TsIntersection } from './TsIntersection.ts'
import type { Modifiers, SchemaToValueFn, SchemaType } from '@skmtc/core'
import { TsNumber } from './TsNumber.ts'
import { TsInteger } from './TsInteger.ts'
import { TsBoolean } from './TsBoolean.ts'
import { TsVoid } from './TsVoid.ts'
import { TsUnknown } from './TsUnknown.ts'
import { toGeneratorOnlyKey } from '@skmtc/core'
import { typescriptEntry } from './mod.ts'

/**
 * Maps a parsed schema node to its TypeScript snippet. Fine-grained
 * attribution is captured via each snippet's super call, which snapshots the
 * schema's `stackTrail` (`stackTrail: schema.stackTrail.clone()`) — no
 * router-level wrapper. The originating node is passed to
 * every snippet, including the ones that otherwise receive only decomposed
 * parts (`items` / `members` / `refName`) or nothing (`number` / `unknown`).
 * `void` takes none — `OasVoid` is not part of the `OasSchema` union.
 */
export const toTsValue: SchemaToValueFn = ({
  schema,
  destinationPath,
  required,
  context
}) => {
  const modifiers: Modifiers = {
    required,
    // description: 'description' in schema ? schema.description : undefined,
    nullable: 'nullable' in schema ? schema.nullable : undefined
  }

  const generatorKey = toGeneratorOnlyKey({ generatorId: typescriptEntry.id })

  return match(schema satisfies SchemaType)
    .with({ type: 'custom' }, custom => custom)
    .with({ type: 'ref' }, ref => {
      // As in the project's gen-zod clone: the keywords next to a reference
      // that its target does not take are left out, and logged here.
      const skipped = ref.toSkippedSiblings()

      if (skipped.length > 0) {
        context.logger.warn(
          `The keywords ${skipped.join(', ')} next to the reference to ${ref.$ref} at ${ref.stackTrail} do not fit its target and are left out.`
        )
      }

      // As in the project's gen-zod clone: keywords next to a reference that
      // change which values it accepts render with the model's name (see
      // TsRefSite). Both clones must agree, as gen-zod annotates a recursive
      // model `z.ZodType<T>` with this type.
      if (ref.hasValueSiblings()) {
        return new TsRefSite({ context, generatorKey, destinationPath, ref, modifiers })
      }

      return new TsRef({
        context,
        destinationPath,
        ref,
        modifiers,
        schema: ref
      })
    })
    .with({ type: 'array' }, arraySchema => {
      return new TsArray({
        context,
        destinationPath,
        modifiers,
        items: arraySchema.items,
        generatorKey,
        schema: arraySchema
      })
    })
    .with({ type: 'object' }, matched => {
      return new TsObject({
        context,
        destinationPath,
        value: matched,
        modifiers,
        generatorKey
      })
    })
    .with({ type: 'union' }, unionSchema => {
      return new TsUnion({
        context,
        destinationPath,
        members: unionSchema.members,
        discriminator: unionSchema.discriminator,
        modifiers,
        generatorKey,
        schema: unionSchema
      })
    })
    .with({ type: 'intersection' }, intersectionSchema => {
      return new TsIntersection({
        context,
        destinationPath,
        modifiers,
        generatorKey,
        schema: intersectionSchema,
        // As in stock gen-typescript: an object with no properties and no
        // `additionalProperties` key constrains nothing, and rendered it would
        // turn each property of the other member into `never`.
        members: intersectionSchema.members.filter(
          member =>
            !(
              member.type === 'object' &&
              Object.keys(member.properties ?? {}).length === 0 &&
              member.additionalProperties === undefined
            )
        )
      })
    })
    .with(
      { type: 'number' },
      numberSchema => new TsNumber({ context, modifiers, generatorKey, schema: numberSchema })
    )
    .with(
      { type: 'integer' },
      integerSchema => new TsInteger({ context, integerSchema, modifiers, generatorKey })
    )
    .with(
      { type: 'boolean' },
      booleanSchema => new TsBoolean({ context, booleanSchema, modifiers, generatorKey })
    )
    .with({ type: 'void' }, () => new TsVoid({ context, generatorKey }))
    .with(
      { type: 'string' },
      stringSchema => new TsString({ context, stringSchema, modifiers, generatorKey })
    )
    .with(
      { type: 'unknown' },
      unknownSchema => new TsUnknown({ context, generatorKey, schema: unknownSchema, modifiers })
    )
    .exhaustive()
}
