import { isIdentifierName } from '@/src/isIdentifierName.ts'
import { List } from './List.ts'
import { camelCase } from '@skmtc/core'
import { protectedKeywords } from './protectedKeywords.ts'
import { handleKey } from '@/src/identifiers.ts'
import type { Stringable } from '@skmtc/core'

export const sanitizePropertyName = (propertyName: string): string | Stringable => {
  const sanitizedKeyword = protectedKeywords[propertyName]

  if (sanitizedKeyword) {
    return List.toKeyValue(propertyName, sanitizedKeyword)
  }

  if (!isIdentifierName(propertyName)) {
    return List.toKeyValue(handleKey(propertyName), camelCase(propertyName))
  }

  return propertyName
}
