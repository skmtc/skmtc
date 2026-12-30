/**
 * The process `parseBounded` starts: parses the document in its first argument
 * and prints what it parsed to as JSON.
 */

import * as log from '@std/log'
import { ParseContext } from '@/context/ParseContext.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import { OasIntersection } from '@/oas/intersection/Intersection.ts'
import { OasRef } from '@/oas/ref/Ref.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { type JsonNode, toJsonSchema, type ToJsonSchemaOptions } from '@/test/toJsonSchema.ts'

// `toJsonSchema` writes neither a ref's keywords (#338) nor all of an intersection's.
const write = (node: JsonNode, options: ToJsonSchemaOptions) => {
  if (node instanceof OasRef) {
    const { $ref, description, default: defaultValue, siblings } = node
    // As written: the getters give a flag that is not beside the ref as `false`.
    const { nullable, readOnly, writeOnly, required } = siblings

    return { $ref, nullable, readOnly, writeOnly, description, default: defaultValue, required }
  }

  if (node instanceof OasIntersection) {
    return {
      ...toJsonSchema(node, { resolve: options.resolve }),
      allOf: node.members.map(member => ({
        ...toJsonSchema(member, options),
        ...(member.isRef() || member.not.isNothing() ? {} : { not: {} })
      })),
      externalDocs: node.externalDocs.map(({ url }) => url),
      ...node.extensionFields
    }
  }

  return undefined
}

const { document, system, targets } = JSON.parse(Deno.args[0] ?? '{}')

const start = performance.now()
const context = new ParseContext({
  input: { type: 'oas', value: document },
  logger: new log.Logger('test', 'ERROR'),
  silent: true,
  system
})
const parsed = context.parse(new StackTrail(['TEST']))
const milliseconds = performance.now() - start

if (parsed.type !== 'oas') {
  throw new Error('Expected an OpenAPI document')
}

const toShape = (key: string, component: OasSchema | OasRef<'schema'> | undefined) => [
  key,
  component === undefined ? undefined : toJsonSchema(component, { resolve: false, write })
]

const schemas = Object.entries(parsed.value.components.schemas).map(([name, schema]) => toShape(name, schema))
const deep = targets.map((pointer: string) => {
  const target = parsed.value.toRefTarget(pointer)

  return toShape(pointer, target?.oasType === 'schema' ? target : undefined)
})

console.log(
  JSON.stringify({
    milliseconds,
    schemas: Object.fromEntries([...schemas, ...deep]),
    issues: context.issues.map(({ level, type, message }) => ({ level, type, message }))
  })
)
