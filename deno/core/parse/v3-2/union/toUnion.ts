import { isNonNullJsonValue } from '@/types/JsonValue.ts'
import { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { OasUnion } from '@/oas/union/Union.ts'
import { toDiscriminatorV3 } from '../discriminator/toDiscriminatorV3.ts'
import { toSchemaV3 } from '../schema/toSchemasV3.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { parseNullable } from '../_helpers/parseNullable.ts'
import { parseExample } from '../_helpers/parseExample.ts'
import { parseExamples } from '@/parse/v3-2/_helpers/parseExamples.ts'
import { parseDefault } from '../_helpers/parseDefault.ts'
import { toExternalDocs } from '../externalDocs/toExternalDocs.ts'
import type { OasFlatSchema, OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { toPlacedMembers } from '@/parse/unionMemberSteps.ts'
export type ToUnionArgs = {
  value: OpenAPIV3.SchemaObject
  members: (OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject)[]
  parentType: 'anyOf' | 'oneOf'
  stackTrail: StackTrail
  context: ParseContextType
}

export const toUnion = ({
  value,
  members,
  parentType,
  stackTrail,
  context
}: ToUnionArgs): OasUnion => {
  const { nullable, value: valueWithoutNullable } = parseNullable({
    value,
    context,
    stackTrail
  })

  const {
    discriminator,
    title,
    description,
    externalDocs,
    example: unparsedExample,
    examples: unparsedExamples,
    default: unparsedDefaultValue,
    ...skipped
  }: typeof valueWithoutNullable & { examples?: unknown } = valueWithoutNullable

  const examples = parseExamples({ value: unparsedExamples, parent: value, context, stackTrail })

  const example = parseExample({
    value: unparsedExample,
    context,
    parent: value,
    nullable,
    check: isNonNullJsonValue,
    toMessage: item => `Removed invalid example. Expected a JSON value that is not null, got: ${item}`,
    stackTrail
  })

  const defaultValue = parseDefault({
    value: unparsedDefaultValue,
    context,
    parent: value,
    nullable,
    check: isNonNullJsonValue,
    toMessage: item => `Removed invalid default. Expected a JSON value that is not null, got: ${item}`,
    stackTrail
  })

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: value,
    context,
    stackTrail,
    parentType: `schema:${parentType}`
  })

  const discriminatorParsed = stackTrail.trace('discriminator', st =>
    toDiscriminatorV3({ discriminator, stackTrail: st, context })
  )

  // A member has the trail of its place in the document, and not of its index in `members`.
  // A member that the merge changed has the step `merged` first, so its trail is the pointer of no schema.
  const membersParsed = toPlacedMembers(members).reduce<(OasFlatSchema | OasRef<'schema'>)[]>((acc, { member: item, steps }) => {
    if (item === undefined || item === null) {
      return acc
    }

    return [
      ...acc,
      stackTrail.trace(steps, st =>
        context.extractSchema({ value: toSchemaV3({ schema: item, stackTrail: st, context }), schema: item, stackTrail: st })
      )
    ]
  }, [])

  return context.withStackTrail(
    stackTrail,
    () =>
      new OasUnion(
        {
          title: toProse(title),
          description: toProse(description),
          externalDocs: stackTrail.trace('externalDocs', st =>
            toExternalDocs({ externalDocs, stackTrail: st, context })
          ),
          nullable,
          default: Maybe.fromUndefined(defaultValue),
          discriminator: Maybe.fromUndefined(discriminatorParsed),
          members: membersParsed,
          example: Maybe.fromUndefined(example),
          examples: Maybe.fromUndefined(examples),
          extensionFields
        },
        context
      )
  )
}

// A union (anyOf/oneOf) value may match any of its members, so the most we
// can validate without resolving members is that a present default/example
// is JSON, and is not a bare `null` on a non-nullable schema.
