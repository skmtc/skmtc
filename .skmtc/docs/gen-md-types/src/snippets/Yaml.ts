import { SnippetBase } from '@skmtc/core/SnippetBase'
import type { GenerateContextType } from '@skmtc/core/generate'

type YamlStringArgs = {
  context: GenerateContextType
  value: string
}

/** A double-quoted YAML scalar, escaped — paths, titles and ids carry `:` `{` `#`. */
export class YamlString extends SnippetBase {
  value: string

  constructor({ context, value }: YamlStringArgs) {
    super({ context })

    this.value = value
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

/** One YAML field: `method: GET`, `path: "/pets/{id}"`. */
export class YamlField extends SnippetBase {
  key: string
  value: string | YamlString

  constructor({ context, key, value }: YamlFieldArgs) {
    super({ context })

    this.key = key
    this.value = value
  }

  override toString(): string {
    return `${this.key}: ${this.value}`
  }
}
