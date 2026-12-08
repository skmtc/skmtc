import type { ParseContextType } from '@/context/parseTypes.ts'
import type { StackTrail } from '@/context/StackTrail.ts'

type ParseEnumArgs = {
  value: unknown
  nullable: boolean | undefined
  parent: unknown
  check: (item: unknown) => boolean
  toMessage: (item: unknown) => string
  context: ParseContextType
  stackTrail: StackTrail
}

/**
 * The `enum` of a schema: the array, or `undefined` when the value is not an
 * array or a member fails `check`. A member that fails `check` removes the
 * whole list, with an `INVALID_ENUM` warning.
 *
 * `nullable` says whether the schema can be null. A nullable schema keeps a
 * `null` member, and is nullable without one too. On a schema that is not
 * nullable, a `null` member does not make it nullable: the parser removes the
 * member, logs an `INVALID_ENUM` warning, and keeps the other members. When
 * no other member is left, the parser removes the whole list: an enum with no
 * member allows no value, and most target languages have no form for it.
 */
export const parseEnum = ({
  value,
  nullable,
  parent,
  context,
  check,
  toMessage,
  stackTrail
}: ParseEnumArgs) => {
  if (!Array.isArray(value)) {
    return undefined
  }

  // The document's own array when no member goes: a copy for each enum costs memory.
  const members = nullable || !value.includes(null) ? value : value.filter(item => item !== null)

  if (members.length === 0 && value.length > 0) {
    context.logIssue({
      key: 'enum',
      level: 'warning',
      message: 'Removed enum: null is its only member, and the schema is not nullable',
      parent,
      stackTrail,
      type: 'INVALID_ENUM'
    })

    return undefined
  }

  if (members.length < value.length) {
    context.logIssue({
      key: 'enum',
      level: 'warning',
      message: 'Removed null from enum: the schema is not nullable',
      parent,
      stackTrail,
      type: 'INVALID_ENUM'
    })
  }

  const invalid = members.findIndex(item => item !== null && !check(item))

  if (invalid !== -1) {
    context.logIssue({
      key: 'enum',
      level: 'warning',
      message: toMessage(members[invalid]),
      parent,
      stackTrail,
      type: 'INVALID_ENUM'
    })

    return undefined
  }

  return members
}
