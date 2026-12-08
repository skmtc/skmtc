import { OasObject, type OasOperation, type OasParameter } from '@skmtc/core'
import { BODY_ARG, HEADER_ARGS, PATH_ARGS, QUERY_ARGS } from './base.ts'
import { OperationBody } from './OperationBody.ts'

/**
 * OpenAPI: the definition of a header parameter with one of these names is
 * ignored. The security requirements give `Authorization`, and the body and
 * the response give the other two.
 */
const ignoredHeaders = ['accept', 'content-type', 'authorization']

const isIgnored = ({ name }: OasParameter): boolean => ignoredHeaders.includes(name.toLowerCase())

/** Arguments for {@link OperationArgs}. */
type OperationArgsArgs = {
  operation: OasOperation
}

/**
 * What the document says a caller gives an operation: its path parameters,
 * its query parameters, its header parameters and its body. Each is a
 * property of one object, and a kind that the operation does not have is
 * left out.
 */
export class OperationArgs {
  path: OasParameter[]
  query: OasParameter[]
  headers: OasParameter[]
  /** The body in `args`. Its `media` is `undefined` when `args` has no body. */
  body: OperationBody
  schema: OasObject
  /** Whether the operation takes nothing: no parameter and no body. */
  isEmpty: boolean

  constructor({ operation }: OperationArgsArgs) {
    this.path = operation.toParams(['path'])
    this.query = operation.toParams(['query'])
    this.headers = operation.toParams(['header']).filter((header) => !isIgnored(header))

    // Core's parameters object: a parameter is always sent, so no property of it is `readOnly`.
    const headers = operation.toParams(['header']).filter(isIgnored).reduce<OasObject>(
      (group, { name }) => group.removeProperty(name),
      operation.toParametersObject(['header']),
    )
    const groups = [
      { name: PATH_ARGS, parameters: this.path, schema: operation.toParametersObject(['path']) },
      { name: QUERY_ARGS, parameters: this.query, schema: operation.toParametersObject(['query']) },
      { name: HEADER_ARGS, parameters: this.headers, schema: headers },
    ].filter(({ parameters }) => parameters.length > 0)
    const parameters = groups.reduce<OasObject>(
      (schema, group) => schema.addProperty({ name: group.name, schema: group.schema, required: true }),
      OasObject.empty(),
    )
    this.body = new OperationBody({ operation })
    this.schema = parameters.addProperty({
      name: BODY_ARG,
      schema: this.body.accepted,
      required: this.body.required,
    })
    this.isEmpty = this.body.media === undefined && groups.length === 0
  }
}
