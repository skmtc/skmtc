import { camelCase } from '@skmtc/core'
import type { StackTrail } from '@skmtc/core'
import { sanitizeIdentifier } from '@/src/sanitizeIdentifier.ts'

/**
 * What a keyword of the document adds to the name of an inline schema. A
 * keyword that only says where a schema sits adds nothing.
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

/** The keywords whose next frame is a key of the document, not a keyword. */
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

type InlineName = { parts: string[]; isKey: boolean }

const toPascalCase = (name: string): string => camelCase(name, { upperFirst: true })

const toCodePoints = (key: string): string =>
  Array.from(key, character => `U${character.codePointAt(0)?.toString(16).toUpperCase()}`).join('')

/**
 * What a key of the document adds to the name. A key with letters that
 * `camelCase` drops (`名前`) adds its code points, so that it does not add
 * nothing and take the name of its parent. A key with no letter and no
 * digit (`/`, `_`) adds nothing.
 */
const toKeyName = (key: string): string => {
  const name = toPascalCase(key)

  return name === '' && /[\p{L}\p{N}]/u.test(key) ? toCodePoints(key) : name
}

/**
 * The class name of an inline schema, from where it is in the document.
 *
 * In Python an object with properties is a class, and a type position can
 * only name a class. An inline object has no name in the document, so its
 * class takes one from its place:
 *
 * - `#/components/schemas/Order/properties/shipTo` gives `OrderShipTo`
 * - the request body of `POST /pets` gives `PetsPostBody`
 * - the `200` response of `GET /store/inventory` gives
 *   `StoreInventoryGetResponse200`
 *
 * A frame is read by its position: the frame after `properties`,
 * `schemas`, `paths`, `responses`, `requestBodies`, `parameters`,
 * `headers` or `webhooks` is a key of the document, so a property or a
 * component named `content` or `schema` keeps its name.
 *
 * One schema gives one name on each walk, so each generator that names the
 * same inline schema gets the same name. A generator that needs its own
 * name for it adds a suffix.
 *
 * Two schemas can give one name: the keys `ship_to` and `shipTo` both give
 * `ShipTo`, and a component can have the name of an inline class. A caller
 * that registers a class under the name looks for it with
 * `findInlineClass`. That function fails the run, which then writes no
 * file, when the name is the class of another schema.
 */
export const toInlineClassName = (stackTrail: StackTrail): string =>
  sanitizeIdentifier(
    stackTrail
      .toSchemaPointer()
      .split('/')
      .map(frame => frame.replaceAll('~1', '/').replaceAll('~0', '~'))
      .reduce<InlineName>(
        ({ parts, isKey }, frame) => ({
          parts: [...parts, isKey ? toKeyName(frame) : keywordNames.get(frame) ?? toKeyName(frame)],
          isKey: !isKey && keyedKeywords.has(frame)
        }),
        { parts: [], isKey: false }
      )
      .parts.join('')
  )
