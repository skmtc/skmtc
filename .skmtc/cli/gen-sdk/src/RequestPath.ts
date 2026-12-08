import type { GenerateContextType } from '@skmtc/core'
import { handlePropertyName, toPathTemplate, toStringLiteral, TsSnippet } from '@skmtc/lang-typescript'
import { ARGS, LIB_REQUEST, PATH_ARGS } from './base.ts'

/** Arguments for {@link PathValue}. */
type PathValueArgs = {
  context: GenerateContextType
  destinationPath: string
  /** The path parameter's name. */
  name: string
}

/** `segment('account_id', args.account_id)`: one path value, encoded. */
export class PathValue extends TsSnippet {
  name: string

  constructor({ context, destinationPath, name }: PathValueArgs) {
    super({ context })

    this.name = name

    this.register({ imports: { [LIB_REQUEST]: ['segment'] }, destinationPath })
  }

  override toString(): string {
    return `segment(${toStringLiteral(this.name)}, ${handlePropertyName(this.name, `${ARGS}.${PATH_ARGS}`)})`
  }
}

/** Arguments for {@link RequestPath}. */
type RequestPathArgs = {
  context: GenerateContextType
  destinationPath: string
  /** The operation's path, as the document writes it: `/accounts/{account_id}/d1/database`. */
  path: string
  /** The names of the operation's path parameters. */
  names: string[]
}

/** `` `/accounts/${segment('account_id', args.account_id)}/d1/database` ``: the path, with each value encoded. */
export class RequestPath extends TsSnippet {
  path: string
  values: PathValue[]

  constructor({ context, destinationPath, path, names }: RequestPathArgs) {
    super({ context })

    this.path = path
    this.values = names.map((name) => new PathValue({ context, destinationPath, name }))
  }

  override toString(): string {
    // `toPathTemplate` writes each value as `${args.path.<name>}`. It has no way to wrap a value, so each one is replaced.
    const template = this.values.reduce(
      (text, value) => text.replaceAll(`\${${handlePropertyName(value.name, `${ARGS}.${PATH_ARGS}`)}}`, `\${${value}}`),
      toPathTemplate(this.path, `${ARGS}.${PATH_ARGS}`),
    )

    return `\`${template}\``
  }
}
