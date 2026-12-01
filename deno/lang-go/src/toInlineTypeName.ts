import type { StackTrail } from '@skmtc/core'
import { GoName } from '@/src/GoName.ts'

/**
 * What a keyword of the document adds to a type name. A keyword that is
 * not here adds itself (`get`, `anyOf`).
 */
const keywordNames: ReadonlyMap<string, string> = new Map([
  ['components', ''],
  ['schemas', ''],
  ['properties', ''],
  ['paths', ''],
  ['content', ''],
  ['schema', ''],
  ['application/json', ''],
  ['requestBody', 'Body'],
  ['responses', 'Response'],
  ['items', 'Item'],
  ['additionalProperties', 'Value']
])

/**
 * The keywords whose next frame is a key that the author of the document
 * chose: a property, a component, a path. A key is never read as a keyword,
 * so a property named `items` adds `Items`, and not `Item`.
 */
const keyedKeywords: ReadonlySet<string> = new Set([
  'properties',
  'schemas',
  'paths',
  'responses',
  'requestBodies',
  'parameters',
  'headers',
  'webhooks'
])

/**
 * The keywords whose key is the last part of a name: a property, a
 * component. Such a key must add a part, or its schema gets the name of
 * its parent. The key of a path is followed by a method and more
 * keywords, so `/` can add nothing: `GET /` gives `GetResponse200`.
 */
const namingKeywords: ReadonlySet<string> = new Set(['properties', 'schemas'])

/** What each frame is: a keyword, or the key of the keyword before it. */
type InlineName = { parts: string[]; keyOf: string | undefined }

/**
 * The part of a key that has no letter and no digit: `Empty` for the
 * empty key, and for any other key its code points as numbers (`_` is
 * `U95`). A number has one form in every case.
 */
const toSignPart = (key: string): string =>
  key === '' ? 'Empty' : Array.from(key, character => `U${character.codePointAt(0)}`).join(' ')

/** A key as a part of a name. */
const toKeyPart = (key: string, keyOf: string): string =>
  namingKeywords.has(keyOf) && new GoName(key).words.length === 0 ? toSignPart(key) : key

/**
 * The type name of an inline object schema, from where it is in the
 * document.
 *
 * Go has no type with fields that a field can write in place: an object
 * is a struct with a name. A model generator declares that struct beside
 * the definition that uses it, and writes its name.
 *
 * - `components/schemas/Order/properties/shipTo` → `OrderShipTo`
 * - `components/schemas/Order/properties/lines/items` → `OrderLinesItem`
 * - `paths/~1pets/post/requestBody/content/application~1json/schema` →
 *   `PetsPostBody`
 * - `components/schemas/Order/properties/_` → `OrderU95`: a property with
 *   no letter and no digit adds its code points, and the empty property
 *   adds `Empty`
 *
 * The name depends on the schema's place only, so a second walk of one
 * schema gives the same name, and a generator that names a schema gets
 * the name that another generator gave it.
 *
 * Two schemas can give one name: the keys `ship_to` and `shipTo` both
 * give `ShipTo`. Look for the type with
 * {@link import('@/src/findInlineType.ts').findInlineType}, which fails
 * the run for a name that is the type of another schema.
 */
export const toInlineTypeName = (stackTrail: StackTrail): string =>
  new GoName(
    stackTrail
      .toSchemaPointer()
      .split('/')
      .map(frame => frame.replaceAll('~1', '/').replaceAll('~0', '~'))
      .reduce<InlineName>(
        ({ parts, keyOf }, frame) => ({
          parts: [
            ...parts,
            keyOf === undefined ? keywordNames.get(frame) ?? frame : toKeyPart(frame, keyOf)
          ],
          keyOf: keyOf === undefined && keyedKeywords.has(frame) ? frame : undefined
        }),
        { parts: [], keyOf: undefined }
      )
      .parts.join(' ')
  ).toExported()
