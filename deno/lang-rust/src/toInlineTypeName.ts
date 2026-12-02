import type { StackTrail } from '@skmtc/core/StackTrail'
import { RsName } from '@/src/RsName.ts'

/**
 * What a keyword of the document adds to a type name. A keyword that is
 * not here adds itself (`get`, `allOf`). A union has the name of its
 * place, and a member of a union adds `Variant` and its number.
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
  ['additionalProperties', 'Value'],
  ['oneOf', ''],
  ['anyOf', '']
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
  'webhooks',
  'oneOf',
  'anyOf'
])

/**
 * The word that stands before a key that is a number. A digit is a part
 * of the word before it, so two numbers with no word between would read as
 * one: member 1 of parameter 1 would have the name of parameter 11.
 */
const keyPrefixes: ReadonlyMap<string, string> = new Map([
  ['oneOf', 'Variant'],
  ['anyOf', 'Variant']
])

/** What each frame is: a keyword, or the key of the keyword before it. */
type InlineName = { parts: string[]; keyOf: string | undefined }

/**
 * The part of a key that has no letter and no digit: `Empty` for the
 * empty key, and for any other key its code points as numbers (`_` is
 * `U95`). A number has one form in every case.
 */
const toSignPart = (key: string): string =>
  key === '' ? 'Empty' : Array.from(key, character => `U${character.codePointAt(0)}`).join(' ')

/**
 * A key as a part of a name. A key with no letter and no digit adds its
 * signs, or its schema gets the name of its parent, and two such keys get
 * one name. The root path adds nothing, as in core's `toEndpointName`.
 */
const toKeyPart = (key: string, keyOf: string): string =>
  new RsName(key).words.length > 0 || (keyOf === 'paths' && key === '/')
    ? `${keyPrefixes.get(keyOf) ?? ''}${key}`
    : toSignPart(key)

/**
 * The type name of an inline schema, from where it is in the document.
 *
 * Rust has no struct and no enum that a field can write in place: each
 * is a declaration with a name. A model generator declares it beside the
 * definition that uses it, and writes its name.
 *
 * - `components/schemas/Order/properties/shipTo` → `OrderShipTo`
 * - `components/schemas/Order/properties/lines/items` → `OrderLinesItem`
 * - `paths/~1pets/post/requestBody/content/application~1json/schema` →
 *   `PetsPostBody`
 * - `components/schemas/Reading/properties/value/anyOf/3` →
 *   `ReadingValueVariant3`
 * - `components/schemas/Order/properties/_` → `OrderU95`: a property with
 *   no letter and no digit adds its code points, and the empty property
 *   adds `Empty`
 *
 * The name depends on the schema's place only, so a second walk of one
 * schema gives the same name.
 *
 * Two schemas can give one name: the keys `ship_to` and `shipTo` both
 * give `ShipTo`. Declare the type with
 * {@link import('@/src/defineInlineType.ts').defineInlineType}, which
 * gives the second schema of a name a number.
 */
export const toInlineTypeName = (stackTrail: StackTrail): string =>
  new RsName(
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
  ).toPascal()
