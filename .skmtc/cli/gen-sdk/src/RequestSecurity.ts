import type { GenerateContextType, OasOperation } from '@skmtc/core'
import {
  createVariable,
  defineAndRegister,
  handlePropertyName,
  List,
  type ListArray,
  TsSnippet,
} from '@skmtc/lang-typescript'
import { API_FILE, API_NAME } from './base.ts'
import { ApiDocument, SdkApi } from './SdkApi.ts'

/** Arguments for {@link RequestSecurity}. */
type RequestSecurityArgs = {
  context: GenerateContextType
  destinationPath: string
  operation: OasOperation
}

/**
 * `security: [[api.auth.bearerAuth]],`: the `security` setting, else the
 * operation's security requirements, else the document's. Each is one
 * alternative: the schemes sent together. An empty alternative, and `[]` as
 * a whole, send no credentials. A scheme is read from `api`, so one that the
 * API does not have is a type error.
 */
export class RequestSecurity extends TsSnippet {
  alternatives: ListArray<ListArray<string>>

  constructor({ context, destinationPath, operation }: RequestSecurityArgs) {
    super({ context })

    const document = new ApiDocument({ context })

    const alternatives = document.securitySetting ??
      operation.toEffectiveSecurity().map(({ requirement }) => Object.keys(requirement))

    // An alternative with a scheme that `api` does not have cannot be met, so it is left out.
    const met = alternatives.filter((names) => names.every((name) => document.auth[name] !== undefined))

    this.alternatives = List.toArray(
      met.map((names) => List.toArray(names.map((name) => handlePropertyName(name, `${API_NAME}.auth`)))),
    )

    // An empty list would write an import of nothing.
    this.register({ imports: met.flat().length === 0 ? {} : { [API_FILE]: [API_NAME] }, destinationPath })

    // `api` is one definition for the document. The first request that is built writes it.
    if (context.findDefinition({ name: API_NAME, exportPath: API_FILE }) === undefined) {
      defineAndRegister(context, {
        identifier: createVariable(API_NAME),
        value: new SdkApi({ context, document }),
        destinationPath: API_FILE,
      })
    }
  }

  override toString(): string {
    return `security: ${this.alternatives},`
  }
}
