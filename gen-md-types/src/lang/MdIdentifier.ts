import { IdentifierBase, type IdentifierBaseArgs } from '@skmtc/core/IdentifierBase'

/**
 * What a Markdown definition is in its file: the operation's `document`, a
 * `section` of it, such as a referenced type or a tag group, or an `entry`,
 * one operation's line in a contents page. An entry's key never renders:
 * the line is all of it.
 */
export type MdEntityType = 'document' | 'section' | 'entry'

/** Constructor arguments for {@link MdIdentifier}: the neutral fields plus the {@link MdEntityType}. */
export type MdIdentifierArgs = IdentifierBaseArgs & {
  type: MdEntityType
}

/** Markdown's {@link IdentifierBase}: the neutral name, plus whether it names the document or a section. */
export class MdIdentifier extends IdentifierBase {
  type: MdEntityType

  constructor({ name, typeName, exported, type }: MdIdentifierArgs) {
    super({ name, typeName, exported })

    this.type = type
  }
}

/** Narrows the engine's opaque identifier `type` to an {@link MdEntityType}. */
export const isMdEntityType = (type: string): type is MdEntityType =>
  type === 'document' || type === 'section' || type === 'entry'
