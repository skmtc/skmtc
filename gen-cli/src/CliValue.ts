import { type GenerateContextType, type Nothing, nothing, type OasSchema, type OasUnion } from '@skmtc/core'
import { TsSnippet } from '@skmtc/lang-typescript'
import { match, P } from 'ts-pattern'
import type { CliField } from './CliField.ts'
import { CliUnionMembers } from './CliRequestBody.ts'
import type { FromFile, Scalar } from './enrichments.ts'
import { LIB_PARSE } from './paths.ts'

/** The kinds of value an option or positional takes (spec R11). `--schema` prints them. */
export type CliValueKind = 'string' | 'enum' | 'number' | 'integer' | 'boolean' | 'list' | 'json' | 'file'

/** Arguments for {@link CliChoices}. */
type CliChoicesArgs = {
  context: GenerateContextType
  choices: string[]
}

/** `.choices([...])`: commander takes one of a fixed set. */
class CliChoices extends TsSnippet {
  choices: string[]

  constructor({ context, choices }: CliChoicesArgs) {
    super({ context })

    this.choices = choices
  }

  override toString(): string {
    return `.choices(${JSON.stringify(this.choices)})`
  }
}

/** Arguments for {@link CliArgParser}. */
type CliArgParserArgs = {
  context: GenerateContextType
  /** The command file, which imports the parser. */
  destinationPath: string
  /** The parser's name in the base file `parse.ts`. */
  parser: string
}

/**
 * `.argParser(parseInteger)`: a base-file parser reads the value. A value
 * that does not parse is a usage error (exit code 2).
 */
class CliArgParser extends TsSnippet {
  parser: string

  constructor({ context, destinationPath, parser }: CliArgParserArgs) {
    super({ context })

    this.parser = parser

    this.register({ imports: { [LIB_PARSE]: [parser] }, destinationPath })
  }

  override toString(): string {
    return `.argParser(${this.parser})`
  }
}

/** Arguments for {@link CliValue}. */
type CliValueArgs = {
  kind: CliValueKind
  /** Whether the option takes a value. A boolean flag does not. */
  takesValue: boolean
  /** The allowed values of an enum, as commander checks them; `undefined` for any other kind. */
  choices: string[] | undefined
  /** The call that reads or limits the value, or `nothing` when commander needs none. */
  call: CliChoices | CliArgParser | Nothing
}

/**
 * How an option or positional takes its value: its kind, and the call on the
 * option that reads or limits the value. A plain string and a flag have no
 * call.
 */
export class CliValue {
  kind: CliValueKind
  takesValue: boolean
  choices: string[] | undefined
  call: CliChoices | CliArgParser | Nothing

  constructor({ kind, takesValue, choices, call }: CliValueArgs) {
    this.kind = kind
    this.takesValue = takesValue
    this.choices = choices
    this.call = call
  }
}

/** A string, as given. */
const STRING_VALUE = new CliValue({ kind: 'string', takesValue: true, choices: undefined, call: nothing })

/** A flag with no value. */
const BOOLEAN_VALUE = new CliValue({ kind: 'boolean', takesValue: false, choices: undefined, call: nothing })

/** Arguments for {@link CliEnumValue}. */
type CliEnumValueArgs = {
  context: GenerateContextType
  /** The values of the enum. `null` is not a choice on the command line. */
  values: (Scalar | null)[]
}

/** One of a fixed set. */
class CliEnumValue extends CliValue {
  constructor({ context, values }: CliEnumValueArgs) {
    const choices = values.filter((value) => value !== null).map((value) => `${value}`)

    super({ kind: 'enum', takesValue: true, choices, call: new CliChoices({ context, choices }) })
  }
}

/** Arguments for {@link CliParsedValue}. */
type CliParsedValueArgs = CliArgParserArgs & {
  kind: CliValueKind
}

/** A number, a repeatable list, JSON or a file. */
class CliParsedValue extends CliValue {
  constructor({ context, destinationPath, kind, parser }: CliParsedValueArgs) {
    super({
      kind,
      takesValue: true,
      choices: undefined,
      call: new CliArgParser({ context, destinationPath, parser }),
    })
  }
}

/** Arguments for {@link CliListParser}. */
type CliListParserArgs = {
  /** The array's `items` schema, resolved. */
  items: OasSchema
}

/**
 * The parser that collects a repeatable option, by the type of the array's
 * items, or `undefined` when the items are not scalars (spec R11).
 */
class CliListParser {
  parser: string | undefined

  constructor({ items }: CliListParserArgs) {
    this.parser = match(items)
      .returnType<string | undefined>()
      .with({ type: 'integer' }, () => 'collectIntegers')
      .with({ type: 'number' }, () => 'collectNumbers')
      .with({ type: P.union('string', 'boolean') }, () => 'collectStrings')
      .otherwise(() => undefined)
  }
}

/** The kind of a parsed value, and its parser's name in the base file `parse.ts`. */
type ParsedKind = {
  kind: CliValueKind
  parser: string
}

/** The `fromFile` override (spec R11): the kind and the parser of each form of file. */
const FROM_FILE: Readonly<Record<FromFile, ParsedKind>> = {
  json: { kind: 'json', parser: 'parseJson' },
  base64: { kind: 'file', parser: 'readFileBase64' },
  binary: { kind: 'file', parser: 'readFileText' },
}

/** The kind and the parser of each number type. */
const NUMBERS: Readonly<Record<'integer' | 'number', ParsedKind>> = {
  integer: { kind: 'integer', parser: 'parseInteger' },
  number: { kind: 'number', parser: 'parseNumber' },
}

/** Arguments for {@link CliValueChoice}. */
type CliValueChoiceArgs = {
  context: GenerateContextType
  /** The command file. */
  destinationPath: string
  field: CliField
}

/**
 * Selects the value kind of one field, once (spec R11). The overrides
 * `fromFile`, `choices` and `array` come first, then the resolved schema.
 */
export class CliValueChoice {
  value: CliValue

  constructor({ context, destinationPath, field }: CliValueChoiceArgs) {
    const at = { context, destinationPath }

    this.value = match(field)
      .returnType<CliValue>()
      .with({ fromFile: P.nonNullable }, ({ fromFile }) => new CliParsedValue({ ...at, ...FROM_FILE[fromFile] }))
      .with({ choices: P.array() }, ({ choices }) => new CliEnumValue({ context, values: choices }))
      .with({ array: true }, () => new CliParsedValue({ ...at, kind: 'list', parser: 'collectStrings' }))
      .with(
        { schema: { type: 'string', enums: { value: P.array() } } },
        ({ schema }) => new CliEnumValue({ context, values: schema.enums.value }),
      )
      // Spec R19: a `format: binary` body property takes `@path`. The body base
      // file reads it, so `--dry-run` can show the path without reading.
      .with(
        { location: 'body', schema: { type: 'string', format: { value: 'binary' } } },
        () => new CliParsedValue({ ...at, kind: 'file', parser: 'parseFilePath' }),
      )
      .with({ schema: { type: 'string' } }, () => STRING_VALUE)
      .with(
        { schema: { type: P.union('integer', 'number') } },
        ({ schema }) => new CliParsedValue({ ...at, ...NUMBERS[schema.type] }),
      )
      .with({ schema: { type: 'boolean' } }, () => BOOLEAN_VALUE)
      .with({ schema: { type: 'array' } }, ({ schema }) => {
        const parser = new CliListParser({ items: schema.items.resolve() }).parser

        // Spec R11: an array of objects, of arrays or of unions takes JSON text, as an object does.
        return parser === undefined
          ? new CliParsedValue({ ...at, kind: 'json', parser: 'parseJson' })
          : new CliParsedValue({ ...at, kind: 'list', parser })
      })
      // Spec R11: a value with no type can be a string, so text that is not JSON is the string.
      .with(
        { schema: { type: 'unknown' } },
        () => new CliParsedValue({ ...at, kind: 'json', parser: 'parseJsonOrText' }),
      )
      .with({ schema: { type: 'union' } }, ({ schema }) => new CliUnionValue({ ...at, union: schema }).value)
      .otherwise(() => new CliParsedValue({ ...at, kind: 'json', parser: 'parseJson' }))
  }
}

/** Arguments for {@link CliUnionValue}. */
type CliUnionValueArgs = {
  context: GenerateContextType
  destinationPath: string
  union: OasUnion
}

/**
 * How a union takes its value (spec R11). When every member has one type, the
 * union takes that type, as cf reads it: `--parent-id null` sends the string
 * `null`. All string enums take all their values as choices. A union of
 * other types takes JSON; with a string member, text that is not JSON is the
 * string, so `--mode auto` works without quotes.
 */
class CliUnionValue {
  value: CliValue

  constructor({ context, destinationPath, union }: CliUnionValueArgs) {
    const at = { context, destinationPath }
    const members = new CliUnionMembers({ union, depth: 0 }).members
    const every = (types: readonly string[]): boolean =>
      members.length > 0 && members.every(({ type }) => types.includes(type))
    const enums = members.map((member) =>
      match(member)
        .with({ type: 'string', enums: { value: P.array() } }, ({ enums }) => enums.value)
        .otherwise(() => undefined)
    )

    this.value = match(members)
      .returnType<CliValue>()
      .when(
        () => every(['string']),
        () =>
          enums.every((values) => values !== undefined)
            ? new CliEnumValue({ context, values: [...new Set(enums.flatMap((values) => values ?? []))] })
            : STRING_VALUE,
      )
      .when(() => every(['integer']), () => new CliParsedValue({ ...at, kind: 'integer', parser: 'parseInteger' }))
      .when(
        () => every(['number', 'integer']),
        () => new CliParsedValue({ ...at, kind: 'number', parser: 'parseNumber' }),
      )
      .when(() => every(['boolean']), () => BOOLEAN_VALUE)
      .when(
        () => members.some(({ type }) => type === 'string'),
        () => new CliParsedValue({ ...at, kind: 'json', parser: 'parseJsonOrText' }),
      )
      .otherwise(() => new CliParsedValue({ ...at, kind: 'json', parser: 'parseJson' }))
  }
}
