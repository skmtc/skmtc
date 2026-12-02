import type { StackTrail } from '@skmtc/core/StackTrail'
import { SwiftName } from '@/src/SwiftName.ts'

/**
 * The words that a generator chooses for the parts of a type name. A
 * generator keeps them in its `base.ts`, beside its other names.
 */
export type SwiftInlineWords = {
  /** For the items of an array: `Item` gives `OrderLinesItem`. */
  item: string
  /** For the values of a dictionary: `Value` gives `OrderLabelsValue`. */
  value: string
  /** For the body of a request: `Body` gives `PetsPostBody`. */
  body: string
  /** For a response: `Response` gives `PetsGetResponse200`. */
  response: string
}

/**
 * The keywords of the document that add nothing to a type name. A `oneOf`
 * and an `anyOf` are here: the union has the name of its place, and a
 * member has that name and its number. A keyword that is not here, and
 * has no word of the generator, adds itself (`get`, `allOf`).
 */
const silentKeywords: readonly string[] = [
  'components',
  'schemas',
  'properties',
  'paths',
  'content',
  'schema',
  'application/json',
  'oneOf',
  'anyOf'
]

/** What each keyword of the document adds to a type name, with the words of the generator. */
const toKeywordNames = ({ item, value, body, response }: SwiftInlineWords): Map<string, string> =>
  new Map([
    ...silentKeywords.map((keyword): [string, string] => [keyword, '']),
    ['requestBody', body],
    ['responses', response],
    ['items', item],
    ['additionalProperties', value]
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
  new SwiftName(key).words.length > 0 || (keyOf === 'paths' && key === '/') ? key : toSignPart(key)

/**
 * The type name of an inline schema, from where it is in the document.
 *
 * Swift has no struct and no enum that a property can write in place of
 * its type: each has a name. A model generator declares the type beside
 * the definition that uses it, and writes its name.
 *
 * - `components/schemas/Order/properties/shipTo` → `OrderShipTo`
 * - `components/schemas/Order/properties/lines/items` → `OrderLinesItem`
 * - `paths/~1pets/post/requestBody/content/application~1json/schema` →
 *   `PetsPostBody`
 * - `components/schemas/Order/properties/payment/oneOf` → `OrderPayment`,
 *   and its member `…/oneOf/2` → `OrderPayment2`
 * - `components/schemas/Order/properties/_` → `OrderU95`: a property with
 *   no letter and no digit adds its code points, and the empty property
 *   adds `Empty`
 *
 * The name depends on the schema's place only, so a second walk of one
 * schema gives the same name, and a generator that names a schema gets
 * the name that another generator gave it.
 *
 * Two schemas can give one name: the keys `ship_to` and `shipTo` both
 * give `ShipTo`. The Swift compiler reports a type that a module declares
 * twice.
 *
 * A type that is declared inside its parent needs no name of this kind:
 * see {@link import('@/src/SwiftTypeScope.ts').SwiftNestedTypes}.
 *
 * The words `Item`, `Value`, `Body` and `Response` in these examples are
 * the `words` of the generator: this package chooses none.
 */
export const toInlineTypeName = (stackTrail: StackTrail, words: SwiftInlineWords): string => {
  const keywordNames = toKeywordNames(words)

  return new SwiftName(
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
  ).toType()
}
