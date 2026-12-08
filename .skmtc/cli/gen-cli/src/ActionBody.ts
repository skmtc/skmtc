import { capitalize, type GenerateContextType, type OasRef, type OasSchema } from '@skmtc/core'
import { ZodProjection } from '@skmtc/gen-zod'
import { handleKey, List, type ListObject, toStringLiteral, TsSnippet } from '@skmtc/lang-typescript'
import { match } from 'ts-pattern'
import { OptionValue, PositionalValue, type ValueSource } from './ActionValues.ts'
import type { CliOption } from './CliOption.ts'
import { isFileSchema } from './CliRequestBody.ts'
import type { CommandInputs } from './CommandInputs.ts'
import { LIB_BODY } from './paths.ts'

/** Arguments for {@link FieldPrompt}. */
type FieldPromptArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  kind: 'text' | 'secret' | 'enum'
  /** The option's description. Empty when it has none. */
  question: string
  /** The values of an enum. */
  choices: string[]
}

/**
 * `askText('The name.')`: how the CLI asks for a required body option that
 * is missing, as cf does: text, masked text for a sensitive one, or one of a
 * list (cf's `promptForRequiredField` and `promptForRequiredEnumField`).
 */
class FieldPrompt extends TsSnippet {
  /** The base-file function that makes the prompt. */
  ask: 'askText' | 'askSecret' | 'askEnum'
  question: string
  choices: string[]

  constructor({ context, destinationPath, kind, question, choices }: FieldPromptArgs) {
    super({ context })

    this.ask = match(kind)
      .returnType<FieldPrompt['ask']>()
      .with('text', () => 'askText')
      .with('secret', () => 'askSecret')
      .with('enum', () => 'askEnum')
      .exhaustive()
    this.question = question
    this.choices = choices

    this.register({ imports: { [LIB_BODY]: [this.ask] }, destinationPath })
  }

  /** The prompt of a body option, or `undefined` when cf does not ask for one of its kind. */
  static from({ context, destinationPath, option }: FieldPromptFromArgs): FieldPrompt | undefined {
    const { field, value } = option
    const at = { context, destinationPath, question: `${field.description}` }

    return match({ required: field.required, kind: value.kind })
      .returnType<FieldPrompt | undefined>()
      .with(
        { required: true, kind: 'string' },
        () => new FieldPrompt({ ...at, kind: field.sensitive ? 'secret' : 'text', choices: [] }),
      )
      .with(
        { required: true, kind: 'enum' },
        () => new FieldPrompt({ ...at, kind: 'enum', choices: value.choices ?? [] }),
      )
      .otherwise(() => undefined)
  }

  override toString(): string {
    return this.ask === 'askEnum'
      ? `askEnum(${toStringLiteral(this.question)}, ${JSON.stringify(this.choices)})`
      : `${this.ask}(${toStringLiteral(this.question)})`
  }
}

/** Arguments for {@link FieldPrompt.from}. */
type FieldPromptFromArgs = {
  context: GenerateContextType
  destinationPath: string
  option: CliOption
}

/** Arguments for {@link BodyFieldOption}. */
type BodyFieldOptionArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  /** The option's long name, or the positional's name. */
  cliName: string
  source: ValueSource
  /** Whether the API requires the value. */
  required: boolean
  prompt: FieldPrompt | undefined
  /** The wire names of the body options that a union member with this one requires as well. */
  implies: string[]
  /** Whether the value is the path of a file to send. */
  file: boolean
}

/**
 * `askedField(requiredField(bodyOption('name', options.name)), askText('The name.'))`:
 * one property of the body that the command line gives (spec R17), with
 * what the body base file needs to know about it.
 */
class BodyFieldOption extends TsSnippet {
  cliName: string
  source: ValueSource
  required: boolean
  prompt: FieldPrompt | undefined
  implies: string[]
  file: boolean

  constructor({ context, destinationPath, cliName, source, required, prompt, implies, file }: BodyFieldOptionArgs) {
    super({ context })

    this.cliName = cliName
    this.source = source
    this.required = required
    this.prompt = prompt
    this.implies = implies
    this.file = file

    const marks = [
      ...(required ? ['requiredField'] : []),
      ...(prompt === undefined ? [] : ['askedField']),
      ...(implies.length === 0 ? [] : ['implyingField']),
      ...(file ? ['fileField'] : []),
    ]

    this.register({ imports: { [LIB_BODY]: ['bodyOption', ...marks] }, destinationPath })
  }

  override toString(): string {
    const option = `bodyOption(${toStringLiteral(this.cliName)}, ${this.source})`
    const required = this.required ? `requiredField(${option})` : option
    const asked = this.prompt === undefined ? required : `askedField(${required}, ${this.prompt})`
    const implying = this.implies.length === 0 ? asked : `implyingField(${asked}, ${JSON.stringify(this.implies)})`

    return this.file ? `fileField(${implying})` : implying
  }
}

/** One body option or body positional, with its path in the body. */
type PlacedOption = {
  path: string[]
  /** The words of the options of the object it is in: `location`. `undefined` at the top of the body. */
  group: string | undefined
  option: BodyFieldOption
}

/** Arguments for {@link BodyFieldGroup}. */
type BodyFieldGroupArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  /** The options inside the object. */
  placed: PlacedOption[]
  /** How many objects deep the object is. */
  depth: number
}

/** `bodyGroup('location', {lat: ..., long: ...})`: an object in the body whose properties have options. */
class BodyFieldGroup extends TsSnippet {
  /** The words that its options share, for cf's message when one is missing: `location`. */
  name: string
  fields: BodyFieldTree

  constructor({ context, destinationPath, placed, depth }: BodyFieldGroupArgs) {
    super({ context })

    // The options directly in the object name it. With none, no message needs the name.
    this.name = placed.find(({ path }) => path.length === depth + 1)?.group ?? ''
    this.fields = new BodyFieldTree({ context, destinationPath, placed, depth })

    this.register({ imports: { [LIB_BODY]: ['bodyGroup'] }, destinationPath })
  }

  override toString(): string {
    return `bodyGroup(${toStringLiteral(this.name)}, ${this.fields})`
  }
}

/** Arguments for {@link BodyFieldEntry}. */
type BodyFieldEntryArgs = {
  context: GenerateContextType
  property: string
  value: BodyFieldOption | BodyFieldGroup
}

/** `name: bodyOption('name', options.name)`: one property of the body, with its option or its object of options. */
class BodyFieldEntry extends TsSnippet {
  property: string
  value: BodyFieldOption | BodyFieldGroup

  constructor({ context, property, value }: BodyFieldEntryArgs) {
    super({ context })

    this.property = property
    this.value = value
  }

  override toString(): string {
    return `${handleKey(this.property)}: ${this.value}`
  }
}

/** Arguments for {@link BodyFieldTree}. */
type BodyFieldTreeArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  placed: PlacedOption[]
  /** How many objects deep the properties are. `0` at the top of the body. */
  depth: number
}

/**
 * `{name: bodyOption(...), location: bodyGroup('location', {...})}`: the
 * options of a body, in the body's own shape (spec R17).
 */
class BodyFieldTree extends TsSnippet {
  entries: ListObject<BodyFieldEntry>

  constructor({ context, destinationPath, placed, depth }: BodyFieldTreeArgs) {
    super({ context })

    const properties = [...new Set(placed.map(({ path }) => path[depth]))]

    this.entries = List.toObject(properties.map((property) => {
      const inside = placed.filter(({ path }) => path[depth] === property)
      const [first] = inside
      // An object with options has no option of its own, so one option at this depth is the property's.
      const value = inside.length === 1 && first.path.length === depth + 1
        ? first.option
        : new BodyFieldGroup({ context, destinationPath, placed: inside, depth: depth + 1 })

      return new BodyFieldEntry({ context, property, value })
    }))
  }

  override toString(): string {
    return `${this.entries}`
  }
}

/** Arguments for {@link SchemaBodyRead}. */
type SchemaBodyReadArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  inputs: CommandInputs
  /** The schema of the body, as the SDK's request function takes it. */
  schema: OasSchema | OasRef<'schema'>
  required: boolean
  /** The command's identifier: an inline schema has a name made from it. */
  identifier: string
}

/**
 * `await readBody({source: options.body, fields: {...}, schema: newDatabase, dryRun: ...})`:
 * a JSON, form or multipart body, from `--body` or the body options, checked
 * with its gen-zod schema (spec R16, R17, R36). The schema is gen-zod's: an
 * inline one renders beside the command, a `$ref` body is the peer's named
 * model, and only the name lands in this tree.
 */
export class SchemaBodyRead extends TsSnippet {
  /** `readOptionalBody` for a body the operation can go without: with no input, none is sent. */
  reader: 'readBody' | 'readOptionalBody'
  fields: BodyFieldTree
  /** The gen-zod schema of the body. */
  schemaName: string

  constructor({ context, destinationPath, inputs, schema, required, identifier }: SchemaBodyReadArgs) {
    super({ context })

    const options = inputs.options.filter(({ field }) => field.location === 'body')
    // An implied property with no option of its own, an object, is left out.
    const wires = new Set(options.map(({ field }) => field.wireName))
    const fromOptions = options.map((option): PlacedOption => ({
      path: option.field.wirePath,
      group: option.field.group,
      option: new BodyFieldOption({
        context,
        destinationPath,
        cliName: option.cliName,
        source: new OptionValue({ context, cliName: option.cliName }),
        required: option.field.required,
        prompt: FieldPrompt.from({ context, destinationPath, option }),
        implies: option.field.implies.filter((wire) => wires.has(wire)),
        // An option that reads the file itself (`fromFile`) gives its content, not a path.
        file: option.field.fromFile === undefined && isFileSchema(option.field.schema),
      }),
    }))
    // Spec R17d: a body positional's value is the argument at its place.
    const fromPositionals = inputs.positionals.flatMap(({ field }, index): PlacedOption[] =>
      field.location !== 'body' ? [] : [{
        path: field.wirePath,
        group: undefined,
        option: new BodyFieldOption({
          context,
          destinationPath,
          cliName: field.name.kebab,
          source: new PositionalValue({ context, index }),
          required: false,
          prompt: undefined,
          implies: [],
          file: false,
        }),
      }]
    )

    this.reader = required ? 'readBody' : 'readOptionalBody'
    this.fields = new BodyFieldTree({
      context,
      destinationPath,
      placed: [...fromOptions, ...fromPositionals],
      depth: 0,
    })
    this.schemaName = context.insertNormalizedModel(ZodProjection, {
      schema,
      fallbackName: `${capitalize(identifier)}Body`,
      destinationPath,
    }).identifier.name

    this.register({ imports: { [LIB_BODY]: [this.reader] }, destinationPath })
  }

  override toString(): string {
    return `await ${this.reader}({source: options.body, fields: ${this.fields}, schema: ${this.schemaName}, dryRun: options.dryRun === true})`
  }
}

/** Arguments for {@link RawBodyRead}. */
type RawBodyReadArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  mediaType: string
  required: boolean
}

/**
 * `await readRawBody({source: options.body, mediaType: 'application/octet-stream'})`:
 * a raw body, from a file or stdin, as bytes (spec R19). There is no schema
 * to check.
 */
export class RawBodyRead extends TsSnippet {
  /** `readOptionalRawBody` for a body the operation can go without. */
  reader: 'readRawBody' | 'readOptionalRawBody'
  mediaType: string

  constructor({ context, destinationPath, mediaType, required }: RawBodyReadArgs) {
    super({ context })

    this.reader = required ? 'readRawBody' : 'readOptionalRawBody'
    this.mediaType = mediaType

    this.register({ imports: { [LIB_BODY]: [this.reader] }, destinationPath })
  }

  override toString(): string {
    return `await ${this.reader}({source: options.body, mediaType: ${toStringLiteral(this.mediaType)}})`
  }
}

/** Arguments for {@link BodyReadChoice}. */
type BodyReadChoiceArgs = {
  context: GenerateContextType
  raw: RawBodyRead
  other: SchemaBodyRead
}

/**
 * `options.contentType === 'text/javascript' ? await readRawBody({...}) : await readBody({...})`:
 * a body with a raw media type next to its default one (spec R20). With the
 * raw type in `--content-type`, `--body` is a file that is sent as it is.
 * The SDK's request function takes either, and sends bytes as the raw type.
 */
export class BodyReadChoice extends TsSnippet {
  raw: RawBodyRead
  other: SchemaBodyRead

  constructor({ context, raw, other }: BodyReadChoiceArgs) {
    super({ context })

    this.raw = raw
    this.other = other
  }

  override toString(): string {
    return `options.contentType === ${toStringLiteral(this.raw.mediaType)} ? ${this.raw} : ${this.other}`
  }
}

/** How a command reads its body. */
export type BodyRead = SchemaBodyRead | RawBodyRead | BodyReadChoice
