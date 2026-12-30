import { isEmpty, List, nothing } from '@skmtc/core'
import type {
  CustomValue,
  GenerateContextType,
  Maybe,
  OasObject,
  OasRef,
  OasSchema,
  OasWebhook
} from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'

/**
 * Map a single object-property schema to a TypeScript type. Refs are
 * resolved first; only scalar leaves get a precise type — everything else
 * (objects, arrays, unions, custom values) falls back to `unknown`. This is
 * a deliberately simple first webhook generator.
 */
const propToTs = (prop: OasSchema | OasRef<'schema'> | CustomValue): string => {
  switch (prop.resolve().type) {
    case 'string':
      return 'string'
    case 'number':
    case 'integer':
      return 'number'
    case 'boolean':
      return 'boolean'
    default:
      return 'unknown'
  }
}

/** Constructor arguments for {@link PayloadObject}. */
type PayloadObjectArgs = {
  context: GenerateContextType
  schema: OasObject
}

/**
 * The payload as a flat object of scalar properties: `{ prop: type; ... }`,
 * optional via `?` when not required.
 */
export class PayloadObject extends TsSnippet {
  fields: List<string>

  constructor({ context, schema }: PayloadObjectArgs) {
    super({ context, stackTrail: schema.stackTrail })

    this.fields = new List(
      Object.entries(schema.properties).map(([name, prop]) => {
        const optional = schema.required.includes(name) ? '' : '?'

        return `${name}${optional}: ${propToTs(prop)}`
      }),
      '; '
    )
  }

  override toString(): string {
    return `{ ${this.fields} }`
  }
}

/** Arguments for {@link toPayloadType}. */
type ToPayloadTypeArgs = {
  context: GenerateContextType
  webhook: OasWebhook
}

/**
 * The type of a webhook's request body, the object delivered to the
 * handler. `nothing` for no body, a non-object schema or no properties.
 */
export const toPayloadType = ({ context, webhook }: ToPayloadTypeArgs): Maybe<PayloadObject> =>
  webhook.toPayloadSchema().map(ref => {
    const schema = ref.resolve()

    return schema.type === 'object' && !isEmpty(schema.properties)
      ? new PayloadObject({ context, schema })
      : nothing
  })
