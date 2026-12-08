import { capitalize, type GenerateContextType, List, nothing, type OasOperation } from '@skmtc/core'
import { ZodProjection } from '@skmtc/gen-zod'
import { TsSnippet } from '@skmtc/lang-typescript'
import type { CliRequestBody } from './CliRequestBody.ts'
import type { CliRequestData } from './CliRequestData.ts'
import { API_FILE, LIB_RUN } from './paths.ts'

/** Arguments for {@link CliCheckSchema}. */
type CliCheckSchemaArgs = {
  context: GenerateContextType
  /** What the schema checks. */
  key: 'params' | 'body'
  /** The gen-zod schema's name. */
  name: string
}

/** `params: Params`: one schema of {@link CliCheckSchemas}, under its key. */
class CliCheckSchema extends TsSnippet {
  key: 'params' | 'body'
  name: string

  constructor({ context, key, name }: CliCheckSchemaArgs) {
    super({ context })

    this.key = key
    this.name = name
  }

  override toString(): string {
    return `${this.key}: ${this.name}`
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
  /**
   * The gen-zod params schema of the command, then its body schema. The
   * first is absent when the command has no parameters, the second when it
   * has no body or a raw one.
   */
  schemas: List<CliCheckSchema>

  constructor({ context, destinationPath, operation, requestBody, identifier }: CliCheckSchemasArgs) {
    super({ context })

    const params = operation.toParams(['path', 'query', 'header']).length === 0 ? nothing : new CliCheckSchema({
      context,
      key: 'params',
      name: context.insertNormalizedModel(ZodProjection, {
        schema: operation.toParametersObject(),
        fallbackName: `${capitalize(identifier)}Params`,
        destinationPath,
      }).identifier.name,
    })

    const body = requestBody.schema === undefined ? nothing : new CliCheckSchema({
      context,
      key: 'body',
      name: context.insertNormalizedModel(ZodProjection, {
        schema: requestBody.schema,
        fallbackName: `${capitalize(identifier)}Body`,
        destinationPath,
      }).identifier.name,
    })

    this.schemas = new List([params, body])
  }

  override toString(): string {
    return `{${this.schemas}}`
  }
}

/** Arguments for {@link CliAction}. */
type CliActionArgs = {
  context: GenerateContextType
  /** The command file, which imports `run` and `api`. */
  destinationPath: string
  request: CliRequestData
  schemas: CliCheckSchemas
}

/**
 * `.action(function () { return run(this, api, {...}, {params: Params, body: Body}) })`.
 * The base-file `run` reads the values from the command (`this`), checks
 * them with the gen-zod schemas, then prints or sends the request (spec R23,
 * R26 to R36).
 */
export class CliAction extends TsSnippet {
  /** The request description. It is written as an object literal. */
  request: CliRequestData
  schemas: CliCheckSchemas

  constructor({ context, destinationPath, request, schemas }: CliActionArgs) {
    super({ context })

    this.request = request
    this.schemas = schemas

    this.register({ imports: { [LIB_RUN]: ['run'], [API_FILE]: ['api'] }, destinationPath })
  }

  override toString(): string {
    return `.action(function () { return run(this, api, ${JSON.stringify(this.request)}, ${this.schemas}) })`
  }
}
