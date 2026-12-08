import type { GenerateContextType, OasParameter } from '@skmtc/core'
import { handlePropertyName, List, type ListArray, toStringLiteral, TsSnippet } from '@skmtc/lang-typescript'
import { ARGS, BODY_ARG, HEADER_ARGS, LIB_REQUEST, QUERY_ARGS } from './base.ts'

/** Arguments for {@link QueryValue}. */
type QueryValueArgs = {
  context: GenerateContextType
  destinationPath: string
  parameter: OasParameter
}

/** `exploded('page', args.page)`: one query parameter with its value. `joined` when the document sets `explode: false`. */
export class QueryValue extends TsSnippet {
  name: string
  /** The base-file function for the parameter's style: `a=1&a=2` (`exploded`), or `a=1,2` (`joined`). */
  style: 'exploded' | 'joined'

  constructor({ context, destinationPath, parameter }: QueryValueArgs) {
    super({ context })

    this.name = parameter.name
    // OpenAPI: a query parameter has the `form` style, which explodes unless the document says otherwise.
    this.style = parameter.explode === false ? 'joined' : 'exploded'

    this.register({ imports: { [LIB_REQUEST]: [this.style] }, destinationPath })
  }

  override toString(): string {
    return `${this.style}(${toStringLiteral(this.name)}, ${handlePropertyName(this.name, `${ARGS}.${QUERY_ARGS}`)})`
  }
}

/** Arguments for {@link QueryValues} and {@link HeaderValues}. */
type RequestValuesArgs = {
  context: GenerateContextType
  destinationPath: string
  parameters: OasParameter[]
}

/** `query: [exploded('name', args.name), exploded('page', args.page)],`: the query parameters, in the document's order. */
export class QueryValues extends TsSnippet {
  values: ListArray<QueryValue>

  constructor({ context, destinationPath, parameters }: RequestValuesArgs) {
    super({ context })

    this.values = List.toArray(parameters.map((parameter) => new QueryValue({ context, destinationPath, parameter })))
  }

  override toString(): string {
    return `query: ${this.values},`
  }
}

/** Arguments for {@link HeaderValue}. */
type HeaderValueArgs = {
  context: GenerateContextType
  destinationPath: string
  name: string
}

/** `header('If-Match', args['If-Match'])`: one header parameter with its value. */
export class HeaderValue extends TsSnippet {
  name: string

  constructor({ context, destinationPath, name }: HeaderValueArgs) {
    super({ context })

    this.name = name

    this.register({ imports: { [LIB_REQUEST]: ['header'] }, destinationPath })
  }

  override toString(): string {
    return `header(${toStringLiteral(this.name)}, ${handlePropertyName(this.name, `${ARGS}.${HEADER_ARGS}`)})`
  }
}

/** `headers: [header('If-Match', args['If-Match'])],`: the header parameters. */
export class HeaderValues extends TsSnippet {
  values: ListArray<HeaderValue>

  constructor({ context, destinationPath, parameters }: RequestValuesArgs) {
    super({ context })

    this.values = List.toArray(parameters.map(({ name }) => new HeaderValue({ context, destinationPath, name })))
  }

  override toString(): string {
    return `headers: ${this.values},`
  }
}

/** Arguments for {@link JsonBody}. */
type JsonBodyArgs = {
  context: GenerateContextType
  destinationPath: string
}

/** `body: jsonBody(args.body),`: the JSON body. */
export class JsonBody extends TsSnippet {
  constructor({ context, destinationPath }: JsonBodyArgs) {
    super({ context })

    this.register({ imports: { [LIB_REQUEST]: ['jsonBody'] }, destinationPath })
  }

  override toString(): string {
    return `body: jsonBody(${ARGS}.${BODY_ARG}),`
  }
}
