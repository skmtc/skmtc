import type { StackTrail } from '@skmtc/core/StackTrail'
import { RubyName } from '@/src/RubyName.ts'

/**
 * The keywords of a document that are not a part of a name, and those
 * that have a shorter name.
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

/** The keywords whose next frame is a key of the document, and not a keyword. */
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

type InlineName = { parts: string[]; keyOf: string | undefined }

/** A key with no letter and no digit, as the code points of its characters. */
const toSignPart = (key: string): string =>
  key === '' ? 'Empty' : Array.from(key, character => `U${character.codePointAt(0)}`).join(' ')

/** A key of the document as a part of a name. */
const toKeyPart = (key: string, keyOf: string): string =>
  new RubyName(key).words.length > 0 || (keyOf === 'paths' && key === '/') ? key : toSignPart(key)

/**
 * The place of an inline schema in the document, as the frames that name
 * it. For a schema inside its owner, the frames of the owner are left
 * out: the owner's own name stands in front of the name.
 */
class RubyInlinePointer {
  pointer: string

  constructor(stackTrail: StackTrail, owner: StackTrail | undefined) {
    const pointer = stackTrail.toSchemaPointer()
    const prefix = `${(owner ?? stackTrail).toSchemaPointer()}/`

    // A schema is not inside itself, so with no owner the whole pointer stays.
    this.pointer = pointer.startsWith(prefix) ? pointer.slice(prefix.length) : pointer
  }
}

/**
 * The name of the constant of an inline schema, from its place in the
 * document: the property `shipTo` of the component `Order` gives
 * `OrderShipTo`.
 *
 * Ruby has no class that a member can declare in place, so an inline
 * object gets a declaration of its own. Its place in the document is the
 * one thing that names it, and one schema gives one name from any file
 * that reaches it.
 *
 * With an `owner`, the name is the one inside the owner: the property
 * `shipTo` gives `ShipTo`, for the constant `Order::ShipTo`. A component
 * cannot have that name, so the two never clash.
 */
export const toInlineConstantName = (stackTrail: StackTrail, owner?: StackTrail): string =>
  new RubyName(
    new RubyInlinePointer(stackTrail, owner).pointer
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
  ).toConstant()
