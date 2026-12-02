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
 * The name of the constant of an inline schema, from its place in the
 * document: the property `shipTo` of the component `Order` gives
 * `OrderShipTo`.
 *
 * Ruby has no class that a member can declare in place, so an inline
 * object gets a declaration of its own. Its place in the document is the
 * one thing that names it, and one schema gives one name from any file
 * that reaches it.
 */
export const toInlineConstantName = (stackTrail: StackTrail): string =>
  new RubyName(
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
  ).toConstant()
