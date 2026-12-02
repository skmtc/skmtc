import type { StackTrail } from '@skmtc/core/StackTrail'
import { PhpName } from '@/src/PhpName.ts'

/**
 * What a keyword of the document adds to a class name. A keyword that is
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

/** What each frame is: a keyword, or the key of the keyword before it. */
type InlineName = { parts: string[]; keyOf: string | undefined }

/**
 * A key as a part of a name. A key with no letter and no digit adds the
 * words that {@link PhpName} gives it, or its schema gets the name of its
 * parent. The root path adds nothing, as in core's `toEndpointName`.
 */
const toKeyPart = (key: string, keyOf: string): string =>
  keyOf === 'paths' && key === '/' ? '' : new PhpName(key).words.join(' ')

/**
 * The class name of an inline object schema, from where it is in the
 * document.
 *
 * PHP has no class that a property can declare in place: an object with
 * properties is a class with a name. A model generator declares that
 * class beside the definition that uses it, and writes its name.
 *
 * - `components/schemas/Order/properties/shipTo` → `OrderShipTo`
 * - `components/schemas/Order/properties/lines/items` → `OrderLinesItem`
 * - `paths/~1pets/post/requestBody/content/application~1json/schema` →
 *   `PetsPostBody`
 *
 * The name depends on the schema's place only, so a second walk of one
 * schema gives the same name, and a generator that names a schema gets
 * the name that another generator gave it.
 *
 * Two schemas can give one name: the keys `ship_to` and `shipTo` both
 * give `ShipTo`. Look for the class with
 * {@link import('@/src/findInlineType.ts').findInlineType}, which fails
 * the run for a name that is the class of another schema.
 */
export const toInlineTypeName = (stackTrail: StackTrail): string =>
  new PhpName(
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
  ).toClassName()
