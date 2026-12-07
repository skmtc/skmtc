import { SnippetBase, isEmpty } from '@skmtc/core'
import { TsSnippet, handleKey } from '@skmtc/lang-typescript'
import type { GenerateContextType, OasRef, GeneratorKey, OasSchema, OasObject, CustomValue, TypeSystemObjectProperties, TypeSystemRecord, TypeSystemValue, Modifiers } from '@skmtc/core'
import { applyModifiers } from './applyModifiers.ts'
import { toTsValue } from './Ts.ts'
import { TsUnknown } from './TsUnknown.ts'

type TsObjectProps = {
  context: GenerateContextType
  destinationPath: string
  value: OasObject
  modifiers: Modifiers
  generatorKey: GeneratorKey
}

export class TsObject extends TsSnippet {
  type = 'object' as const
  recordProperties: TypeSystemRecord | null
  objectProperties: TypeSystemObjectProperties | null
  modifiers: Modifiers

  constructor({
    context,
    generatorKey,
    destinationPath,
    value,
    modifiers
  }: TsObjectProps) {
    super({ context, generatorKey, stackTrail: value.stackTrail.clone() })

    this.modifiers = modifiers

    const { properties, required, additionalProperties } = value

    const hasProperties = properties && !isEmpty(properties)

    this.recordProperties = additionalProperties
      ? new TsRecord({
          context,
          generatorKey,
          destinationPath,
          schema: additionalProperties
        })
      : null

    this.objectProperties = hasProperties
      ? new TsObjectProperties({
          context,
          generatorKey,
          destinationPath,
          properties,
          required,
          modifiers
        })
      : null
  }

  override toString(): string {
    const { objectProperties, recordProperties } = this

    if (objectProperties && recordProperties) {
      return applyModifiers(`${objectProperties} | ${recordProperties}`, this.modifiers)
    }

    return applyModifiers(
      recordProperties?.toString() ?? objectProperties?.toString() ?? 'Record<string, never>',
      this.modifiers
    )
  }
}

type TsObjectPropertiesArgs = {
  context: GenerateContextType
  generatorKey: GeneratorKey
  destinationPath: string
  properties: Record<string, OasSchema | OasRef<'schema'> | CustomValue>
  required: OasObject['required']
  modifiers: Modifiers
}

export class TsObjectProperties extends SnippetBase {
  properties: Record<string, TypeSystemValue>
  required: readonly string[]

  constructor({
    context,
    generatorKey,
    destinationPath,
    properties,
    required = []
  }: TsObjectPropertiesArgs) {
    super({ context, generatorKey })

    this.required = required

    this.properties = Object.fromEntries(
      Object.entries(properties)
        // This clone types request values, as the project's gen-zod clone
        // checks them: a `readOnly` property is never sent, so it is left
        // out. gen-zod annotates a recursive schema `z.ZodType<Name>` with
        // this type, and the two must agree on which properties exist.
        .filter(([, property]) => !property.isReadOnly())
        .map(([key, property]) => {
        const value = toTsValue({
          destinationPath,
          schema: property,
          required: required?.includes(key),
          context
        })

        return [handleKey(key), value]
      })
    )
  }

  override toString(): string {
    return `{${Object.entries(this.properties)
      .map(([key, value]) => {
        const optionality = 'modifiers' in value ? (value.modifiers.required ? '' : '?') : ''

        return `${key}${optionality}: ${value}`
      })
      .join(', ')}}`
  }
}

type TsRecordArgs = {
  context: GenerateContextType
  destinationPath: string
  schema: true | OasSchema | OasRef<'schema'>
  generatorKey: GeneratorKey
}

class TsRecord extends SnippetBase {
  value: TypeSystemValue | 'true'

  constructor({ context, generatorKey, destinationPath, schema }: TsRecordArgs) {
    super({ context, generatorKey })

    this.value = schema === true || isEmpty(schema)
      ? new TsUnknown({ context, generatorKey })
      : toTsValue({ destinationPath, schema, required: true, context })
  }

  override toString(): string {
    return `Record<string, ${this.value}>`
  }
}
