import { capitalize, decapitalize } from '@skmtc/core'
import { sanitizeIdentifier } from '@skmtc/lang-typescript'

// This clone's names, from the refName only. The gen-typescript clone keeps
// a copy of this file: the two write each model into one file, so they must
// agree. Keep them in step.

/**
 * The refName's words, joined camel style across every run of characters
 * that cannot be in an identifier: `aaa_account-id` → `aaa_accountId`,
 * `Pet<T>` → `PetT`, `Foo Bar` → `FooBar`. Letters and digits of any script,
 * `_` and `$` stay, so `stream_watermarkAtUpload` and
 * `stream_watermark_at_upload` (both in Cloudflare's document) stay apart.
 * Upstream's camelCase drops `_` and gave them one name.
 */
const toJoinedName = (refName: string): string =>
  refName.replace(/[^\p{L}\p{N}_$]+(.)?/gu, (_separators, next?: string) => next?.toUpperCase() ?? '')

/** The zod schema's name: `user_profile` → `user_profile`, `2fa` → `_2fa`, `class` → `classValue`. */
export const toSchemaName = (refName: string): string => sanitizeIdentifier(decapitalize(toJoinedName(refName)))

/**
 * The TypeScript type's name: the schema's name capitalized. When
 * capitalizing changes nothing (`2fa`, `_user`), the type gets `Type`, so the
 * schema and the type, which share one file, never share a name.
 */
export const toTypeName = (refName: string): string => {
  const schemaName = toSchemaName(refName)
  const typeName = sanitizeIdentifier(capitalize(toJoinedName(refName)))

  return typeName === schemaName ? `${typeName}Type` : typeName
}

/**
 * The model's file: `@/types/<refName>.generated.ts`, each character that is
 * not a letter, a digit, `.`, `-` or `_` replaced by `_`, since Windows
 * refuses `<>:"/\|?*` in file names. OpenAPI allows only those characters in
 * a component name, so a valid document keeps its refNames as they are.
 */
export const toModelPath = (refName: string): string =>
  `@/types/${refName.replace(/[^\p{L}\p{N}._-]/gu, '_')}.generated.ts`
