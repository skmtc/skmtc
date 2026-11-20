import {
  fromUndefined,
  List,
  Nothing,
  nothing,
  SnippetBase,
  type GenerateContextType,
  type Maybe,
  type OasOperation
} from '@skmtc/core'

type FrontmatterArgs = {
  context: GenerateContextType
  operation: OasOperation
  servers: string[]
}

/**
 * Renders the document's YAML frontmatter — a queryable metadata block an agent
 * or retrieval layer can read from the opening lines without parsing the body.
 * Absent fields are left out, so every line carries meaning; `type`, `method`
 * and `path` are always present.
 */
export class Frontmatter extends SnippetBase {
  fields: List<YamlField | YamlList>

  constructor({ context, operation, servers }: FrontmatterArgs) {
    super({ context, stackTrail: operation.stackTrail.clone() })

    this.fields = new List<YamlField | YamlList>(
      [
        new YamlField({ context, key: 'type', value: 'operation' }),
        YamlField.from({ context, key: 'title', value: YamlString.from({ context, value: operation.summary }) }),
        YamlField.from({
          context,
          key: 'operationId',
          value: YamlString.from({ context, value: fromUndefined(operation.operationId) })
        }),
        new YamlField({ context, key: 'method', value: operation.method.toUpperCase() }),
        new YamlField({ context, key: 'path', value: new YamlString({ context, value: operation.path }) }),
        YamlList.from({ context, key: 'servers', values: servers }),
        YamlList.from({ context, key: 'tags', values: operation.tags }),
        operation.deprecated === true ? new YamlField({ context, key: 'deprecated', value: 'true' }) : nothing
      ],
      '\n'
    )
  }

  override toString(): string {
    return `---\n${this.fields}\n---`
  }
}

type YamlStringArgs = {
  context: GenerateContextType
  value: string
}

type YamlStringFromArgs = {
  context: GenerateContextType
  /** `nothing` when there is no value. */
  value: Maybe<string>
}

/** A double-quoted YAML scalar, escaped — paths, titles and ids carry `:` `{` `#`. */
export class YamlString extends SnippetBase {
  value: string

  constructor({ context, value }: YamlStringArgs) {
    super({ context })

    this.value = value
  }

  /** `nothing` when there is no value. */
  static from({ context, value }: YamlStringFromArgs): YamlString | Nothing {
    return Nothing.is(value) ? nothing : new YamlString({ context, value })
  }

  override toString(): string {
    const escaped = this.value
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\t/g, '\\t')

    return `"${escaped}"`
  }
}

type YamlFieldArgs = {
  context: GenerateContextType
  key: string
  /** A plain value such as `operation` or `GET`, or a quoted string. */
  value: string | YamlString
}

type YamlFieldFromArgs = Omit<YamlFieldArgs, 'value'> & {
  /** `nothing` when the field has no value. */
  value: Maybe<string | YamlString>
}

/** One YAML field: `method: GET`, `path: "/pets/{id}"`. */
export class YamlField extends SnippetBase {
  key: string
  value: string | YamlString

  constructor({ context, key, value }: YamlFieldArgs) {
    super({ context })

    this.key = key
    this.value = value
  }

  /** `nothing` when the field has no value: the line is left out. */
  static from({ context, key, value }: YamlFieldFromArgs): YamlField | Nothing {
    return Nothing.is(value) ? nothing : new YamlField({ context, key, value })
  }

  override toString(): string {
    return `${this.key}: ${this.value}`
  }
}

type YamlListArgs = {
  context: GenerateContextType
  key: string
  /** At least one item. */
  items: List<YamlListItem>
}

type YamlListFromArgs = {
  context: GenerateContextType
  key: string
  values: readonly string[]
}

/** A YAML block list of quoted strings: `tags:`, then `  - "pets"` per value. */
class YamlList extends SnippetBase {
  key: string
  items: List<YamlListItem>

  constructor({ context, key, items }: YamlListArgs) {
    super({ context })

    this.key = key
    this.items = items
  }

  /** `nothing` when there are no values: the field is left out. */
  static from({ context, key, values }: YamlListFromArgs): YamlList | Nothing {
    const items = new List(
      values.map(value => new YamlListItem({ context, value: new YamlString({ context, value }) })),
      '\n'
    )

    return items.isNothing() ? nothing : new YamlList({ context, key, items })
  }

  override toString(): string {
    return `${this.key}:\n${this.items}`
  }
}

type YamlListItemArgs = {
  context: GenerateContextType
  value: YamlString
}

/** One item of a YAML block list: `  - "pets"`. */
class YamlListItem extends SnippetBase {
  value: YamlString

  constructor({ context, value }: YamlListItemArgs) {
    super({ context })

    this.value = value
  }

  override toString(): string {
    return `  - ${this.value}`
  }
}
