import { capitalize, type GenerateContextType, type OasOperation } from '@skmtc/core'
import { ZodProjection } from '@skmtc/gen-zod'
import { List, TsSnippet } from '@skmtc/lang-typescript'
import type { CliRequestBody } from './CliRequestBody.ts'
import type { CliRequestShape } from './CliRequestData.ts'
import { API_FILE, LIB_RUN } from './paths.ts'

/** Arguments for {@link CliRequestLiteral}. */
type CliRequestLiteralArgs = {
  context: GenerateContextType
  data: CliRequestShape
}

/** The request description, as an object literal. */
class CliRequestLiteral extends TsSnippet {
  data: CliRequestShape

  constructor({ context, data }: CliRequestLiteralArgs) {
    super({ context })

    this.data = data
  }

  override toString(): string {
    return JSON.stringify(this.data)
  }
}

/** Arguments for {@link CliCheckSchemas}. */
type CliCheckSchemasArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  operation: OasOperation
  requestBody: CliRequestBody
  /** The command's identifier: an inline schema has a name made from it. */
  identifier: string
}

/**
 * `{params: Params, body: Body}`: the gen-zod schemas that `run` checks the
 * values with (spec R36). The schemas are gen-zod's: an inline one renders
 * beside the command, a `$ref` body is the peer's named model, and only the
 * names land in this tree. The project's gen-zod clone leaves out
 * `readOnly` properties. `{}` when the command has no parameters and no body
 * to check.
 */
export class CliCheckSchemas extends TsSnippet {
  /** The gen-zod params schema of the command, or `undefined` when it has no parameters. */
  params: string | undefined
  /** The gen-zod body schema of the command, or `undefined` when it has no body or a raw one. */
  body: string | undefined

  constructor({ context, destinationPath, operation, requestBody, identifier }: CliCheckSchemasArgs) {
    super({ context })

    this.params = operation.toParams(['path', 'query', 'header']).length === 0
      ? undefined
      : context.insertNormalizedModel(ZodProjection, {
        schema: operation.toParametersObject(),
        fallbackName: `${capitalize(identifier)}Params`,
        destinationPath,
      }).identifier.name

    this.body = requestBody.schema === undefined ? undefined : context.insertNormalizedModel(ZodProjection, {
      schema: requestBody.schema,
      fallbackName: `${capitalize(identifier)}Body`,
      destinationPath,
    }).identifier.name
  }

  override toString(): string {
    return `${List.toFilteredRecord({ params: this.params, body: this.body })}`
  }
}

/** Arguments for {@link CliAction}. */
type CliActionArgs = {
  context: GenerateContextType
  /** The command file, which imports `run` and `api`. */
  destinationPath: string
  data: CliRequestShape
  schemas: CliCheckSchemas
}

/**
 * `.action(function () { return run(this, api, {...}, {params: Params, body: Body}) })`.
 * The base-file `run` reads the values from the command (`this`), checks
 * them with the gen-zod schemas, then prints or sends the request (spec R23,
 * R26 to R36).
 */
export class CliAction extends TsSnippet {
  request: CliRequestLiteral
  schemas: CliCheckSchemas

  constructor({ context, destinationPath, data, schemas }: CliActionArgs) {
    super({ context })

    this.request = new CliRequestLiteral({ context, data })
    this.schemas = schemas

    this.register({ imports: { [LIB_RUN]: ['run'], [API_FILE]: ['api'] }, destinationPath })
  }

  override toString(): string {
    return `.action(function () { return run(this, api, ${this.request}, ${this.schemas}) })`
  }
}
