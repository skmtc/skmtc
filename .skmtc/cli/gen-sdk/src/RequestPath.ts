import type { GenerateContextType, OasParameter } from '@skmtc/core'
import { handlePropertyName, toPathTemplate, TsSnippet } from '@skmtc/lang-typescript'
import { ARGS, PATH_ARGS } from './base.ts'
import { RequestValue } from './RequestValue.ts'

/** Arguments for {@link RequestPath}. */
type RequestPathArgs = {
  context: GenerateContextType
  destinationPath: string
  /** The operation's path, as the document writes it: `/accounts/{account_id}/d1/database`. */
  path: string
  /** The operation's path parameters. */
  parameters: OasParameter[]
}

/** `` `/accounts/${segment('account_id', args.path.account_id)}/d1/database` ``: the path, with each value encoded. */
export class RequestPath extends TsSnippet {
  path: string
  values: RequestValue[]

  constructor({ context, destinationPath, path, parameters }: RequestPathArgs) {
    super({ context })

    this.path = path
    this.values = parameters.map((parameter) => new RequestValue({ context, destinationPath, parameter }))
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
