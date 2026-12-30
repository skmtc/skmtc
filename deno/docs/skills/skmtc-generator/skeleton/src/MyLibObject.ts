import { isEmpty, nothing, Present, SnippetBase } from '@skmtc/core'
import { handleKey, TsSnippet } from '@skmtc/lang-typescript'
import type {
  CustomValue,
  GenerateContextType,
  GeneratorKey,
  Maybe,
  Modifiers,
  OasObject,
  OasRef,
  OasSchema,
  TypeSystemObjectProperties,
  TypeSystemRecord,
  TypeSystemValue,
  WorkspacePath,
} from '@skmtc/core'
import { toMyLibValue } from './MyLib.ts'
import { applyModifiers } from './modifiers.ts'
import { MyLibUnknown } from './MyLibScalars.ts'
import { LIB, LIB_MODULE } from './lib.ts'

type MyLibObjectArgs = {
  context: GenerateContextType
  destinationPath: WorkspacePath
  objectSchema: OasObject
  modifiers: Modifiers
  generatorKey: GeneratorKey
}

export class MyLibObject extends TsSnippet {
  type = 'object' as const
  // Part of the TypeSystemObject contract peers rely on: `nothing` for a
  // form that the schema does not have.
  objectProperties: Maybe<TypeSystemObjectProperties>
  recordProperties: Maybe<TypeSystemRecord>
  /** The form that renders: the properties, the record, or the two together. */
  content: MyLibObjectProperties | MyLibRecord | MyLibObjectWithRecord
  modifiers: Modifiers

  constructor(
    {
      context,
      generatorKey,
      destinationPath,
      objectSchema,
      modifiers,
    }: MyLibObjectArgs,
  ) {
    super({
      context,
      generatorKey,
      stackTrail: objectSchema.stackTrail,
    })

    this.modifiers = modifiers

    const { properties, required, additionalProperties } = objectSchema

    const hasProperties = !isEmpty(properties)

    const record: Maybe<MyLibRecord> = additionalProperties
      ? new MyLibRecord({
        context,
        generatorKey,
        destinationPath,
        schema: additionalProperties,
      })
      : nothing

    const object = new MyLibObjectProperties({
      context,
      generatorKey,
      destinationPath,
      properties,
      // 'required' lists which PROPERTIES are required — it is not
      // about the object itself. Each property's optionality renders
      // at that property's own leaf via its modifiers.
      required,
    })

    this.recordProperties = record
    this.objectProperties = hasProperties ? new Present(object) : nothing

    // The form is chosen here, so `toString()` tests nothing.
    this.content = record
      .map((record) =>
        hasProperties
          ? new MyLibObjectWithRecord({ context, object, record })
          : record
      )
      .valueOr(object)

    this.register({ imports: { [LIB_MODULE]: [LIB] }, destinationPath })
  }

  override toString(): string {
    return applyModifiers(`${this.content}`, this.modifiers)
  }
}

type MyLibObjectWithRecordArgs = {
  context: GenerateContextType
  object: MyLibObjectProperties
  record: MyLibRecord
}

/** Named keys and others in one schema: `m.object({…}).and(m.record(…))`. */
class MyLibObjectWithRecord extends SnippetBase {
  object: MyLibObjectProperties
  record: MyLibRecord

  constructor({ context, object, record }: MyLibObjectWithRecordArgs) {
    super({ context })

    this.object = object
    this.record = record
  }

  override toString(): string {
    // SLOT(object-intersection): properties + additionalProperties in
    // one schema — the target's intersection syntax.
    return `${this.object}.and(${this.record})`
  }
}

type Visibility = {
  readOnly: boolean
  writeOnly: boolean
}

type MyLibObjectPropertiesArgs = {
  context: GenerateContextType
  destinationPath: WorkspacePath
  properties: Record<string, OasSchema | OasRef<'schema'> | CustomValue>
  required: OasObject['required']
  generatorKey: GeneratorKey
}

class MyLibObjectProperties extends TsSnippet {
  properties: Record<string, TypeSystemValue>
  required: readonly string[]
  /** Per-property readOnly/writeOnly — see SLOT(visibility). */
  visibility: Record<string, Visibility>

  constructor(
    {
      context,
      generatorKey,
      destinationPath,
      properties,
      required,
    }: MyLibObjectPropertiesArgs,
  ) {
    super({ context, generatorKey })

    this.required = required

    // The property loop: every value comes from the router — a snippet,
    // never rendered text. Optionality flows into each leaf's modifiers.
    this.properties = Object.fromEntries(
      Object.entries(properties).map(([key, property]) => [
        key,
        toMyLibValue({
          destinationPath,
          schema: property,
          required: required.includes(key),
          context,
        }),
      ]),
    )

    this.visibility = Object.fromEntries(
      Object.entries(properties).map(([key, property]) => [
        key,
        {
          // On a reference too: on the reference or on what it points to.
          readOnly: property.isReadOnly(),
          writeOnly: property.isWriteOnly(),
        },
      ]),
    )
  }

  override toString(): string {
    // SLOT(object-properties): handleKey quotes keys that aren't valid
    // identifiers ('first-name' → quoted).
    //
    // SLOT(visibility): this.visibility[key] carries readOnly/writeOnly.
    // Default is to ignore them (single-variant output). Strategies if
    // the target needs them: annotate the value (e.g. `.readonly()`),
    // or emit request/response variants via the entry's `variant`
    // threading and drop writeOnly/readOnly fields respectively.
    //
    // SLOT(object-empty): with no property and no record, `fields` is
    // empty and this renders a fully unconstrained object.
    const fields = Object.entries(this.properties)
      .map(([key, value]) => `${handleKey(key)}: ${value}`)
      .join(', ')

    return `${LIB}.object({${fields}})`
  }
}

type MyLibRecordArgs = {
  context: GenerateContextType
  destinationPath: WorkspacePath
  schema: true | OasSchema | OasRef<'schema'>
  generatorKey: GeneratorKey
}

class MyLibRecord extends TsSnippet {
  value: TypeSystemValue

  constructor(
    { context, generatorKey, destinationPath, schema }:
      MyLibRecordArgs,
  ) {
    super({ context, generatorKey })

    // additionalProperties: true (or an empty schema) means untyped
    // values — route to the unknown fallback, never throw.
    this.value = schema === true || isEmpty(schema)
      ? new MyLibUnknown({ context, destinationPath, generatorKey })
      : toMyLibValue({
        destinationPath,
        schema,
        required: true,
        context,
      })
  }

  override toString(): string {
    // SLOT(record): string-keyed map of this.value.
    return `${LIB}.record(${LIB}.string(), ${this.value})`
  }
}
