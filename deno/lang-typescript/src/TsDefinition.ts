import { DefinitionBase } from '@skmtc/core'
import type { Maybe } from '@skmtc/core/Nothing'
import type { Stringable } from '@skmtc/core/Stringable'
import { TsTypeAnnotation } from './TsTypeAnnotation.ts'
import { withDescription } from './withDescription.ts'
import { toTsKeyword, isBlockType, isMemberType } from './createIdentifier.ts'
import type { GeneratedValue, GenerateContextType } from '@skmtc/core'
import type { TsIdentifier } from './TsIdentifier.ts'

/**
 * Constructor arguments for {@link TsDefinition}.
 */
export type TsDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: TsIdentifier
  value: Value
  /** The text of the JSDoc above the declaration. */
  description: Maybe<Stringable>
  /**
   * A `//` line comment rendered verbatim on its own line directly above the
   * declaration (and above any JSDoc `description`). Each newline starts a
   * fresh `// ` line. Use for terse leading notes that aren't JSDoc.
   */
  leadingComment: Maybe<string>
  noExport?: boolean
}

/** Constructor arguments for {@link LineComment}. */
type LineCommentArgs = {
  text: string
}

/** A `//` comment, one for each line of the text, with the line break after it. */
class LineComment {
  lines: string[]

  constructor({ text }: LineCommentArgs) {
    this.lines = text.split('\n')
  }

  toString(): string {
    return this.lines.map(line => `// ${line}\n`).join('')
  }
}

/**
 * TypeScript's concrete {@link DefinitionBase}: assembles the `export <kw>
 * Name[: Type] = value;` declaration (with an optional leading JSDoc from
 * `description`). Owns the rendering that previously lived on the engine's
 * `Definition`, byte-for-byte.
 */
export class TsDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  /** Narrows the inherited neutral `identifier` to the concrete TS subclass
   *  (the constructor only accepts a {@link TsIdentifier}). */
  declare identifier: TsIdentifier

  description: Maybe<Stringable>
  leadingComment: Maybe<LineComment>
  noExport: boolean

  constructor({
    context,
    identifier,
    value,
    description,
    leadingComment,
    noExport = false
  }: TsDefinitionArgs<Value>) {
    super({ context, identifier, value })

    this.description = description
    this.leadingComment = leadingComment.map(text => new LineComment({ text }))
    this.noExport = noExport
  }

  override toString(): string {
    const { type, name, typeName } = this.identifier
    const exportPrefix = this.noExport ? '' : 'export '
    const keyword = toTsKeyword(type)
    // Read here and not in the constructor: a projection of a recursive model
    // sets the type name of its identifier after the definition is made.
    const annotation = typeName.map(type => new TsTypeAnnotation({ type }))

    // A class member has no keyword and no export: a property is
    // `name: Type = value;`, a method `name` followed by its value. It
    // renders the same wherever it is put; it belongs in a class Index.
    if (isMemberType(type)) {
      const member = type === 'method'
        ? `${name}${this.value}`
        : `${name}${annotation} = ${this.value};`

      return `${this.leadingComment}${withDescription(member, { description: this.description })}`
    }

    // Block-form declarations (class / interface / declare namespace) take no
    // `= value` and no trailing `;` — the value carries the heritage and the
    // braced body.
    if (isBlockType(type)) {
      const block = `${exportPrefix}${keyword} ${name} ${this.value}\n`

      return `${this.leadingComment}${withDescription(block, { description: this.description })}`
    }

    const declaration = `${exportPrefix}${keyword} ${name}${annotation} = ${this.value};\n`

    return `${this.leadingComment}${withDescription(declaration, { description: this.description })}`
  }
}
