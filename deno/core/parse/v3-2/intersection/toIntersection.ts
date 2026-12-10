import { isNonNullJsonValue } from '@/types/JsonValue.ts'
import { Maybe } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { OasIntersection } from '@/oas/intersection/Intersection.ts'
import { isRef } from '@/helpers/refFns.ts'
import { hasShapeKeyword } from '@/parse/anyOfSystem.ts'
import { withKeywordType } from '@/parse/keptIntersection.ts'
import { toSchemaV3 } from '@/parse/v3-2/schema/toSchemasV3.ts'
import { toUnknown } from '@/parse/v3-2/unknown/toUnknown.ts'
import { toSpecificationExtensionsV3 } from '@/parse/v3-2/specificationExtensions/toSpecificationExtensionsV3.ts'
import { parseNullable } from '@/parse/v3-2/_helpers/parseNullable.ts'
import { parseExample } from '@/parse/v3-2/_helpers/parseExample.ts'
import { parseExamples } from '@/parse/v3-2/_helpers/parseExamples.ts'
import { parseDefault } from '@/parse/v3-2/_helpers/parseDefault.ts'
import { toExternalDocs } from '@/parse/v3-2/externalDocs/toExternalDocs.ts'

export type ToIntersectionArgs = {
  /** The intersection's own keywords, without `allOf`. */
  value: OpenAPIV3.SchemaObject
  members: (OpenAPIV3.ReferenceObject | OpenAPIV3.SchemaObject)[]
  stackTrail: StackTrail
  context: ParseContextType
}

export const toIntersection = ({ value, members, stackTrail, context }: ToIntersectionArgs): OasIntersection => {
  const { nullable, value: valueWithoutNullable } = parseNullable({ value, context, stackTrail })

  const {
    title,
    description,
    externalDocs,
    readOnly,
    writeOnly,
    deprecated,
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
    parentType: 'schema:allOf'
  })

  // A member with no shape of its own (`{ description }`) is any value: the
  // parser must not guess a type from its `example`.
  const membersParsed = members.map(withKeywordType).map((member, index) =>
    stackTrail.trace(`${index}`, st =>
      isRef(member) || hasShapeKeyword(member) || 'anyOf' in member || 'not' in member
        ? toSchemaV3({ schema: member, stackTrail: st, context })
        : toUnknown({ value: member, stackTrail: st, context })
    )
  )

  return context.withStackTrail(
    stackTrail,
    () =>
      new OasIntersection(
        {
          title: toProse(title),
          description: toProse(description),
          externalDocs: stackTrail.trace('externalDocs', st =>
            toExternalDocs({ externalDocs, stackTrail: st, context })
          ),
          nullable,
          readOnly,
          writeOnly,
          deprecated,
          default: Maybe.fromUndefined(defaultValue),
          members: membersParsed,
          example: Maybe.fromUndefined(example),
          examples: Maybe.fromUndefined(examples),
          extensionFields
        },
        context
      )
  )
}

// A value matches every member, so without resolving them the most we can
// check is that a present default/example is JSON, and is not `null` on a
// non-nullable schema.
