import * as v from 'valibot'

/** oxfmt, for TypeScript and JavaScript. Each option has its name and default in `.oxfmtrc.json`. */
export type OxfmtConfig = {
  formatter: 'oxfmt'
  /** The columns before a line wraps, up to 320. Default 100. */
  printWidth?: number | undefined
  /** The columns of an indent. Default 2. */
  tabWidth?: number | undefined
  /** Whether an indent is a tab. Default `false`. */
  useTabs?: boolean | undefined
  /** Default `lf`. */
  endOfLine?: 'lf' | 'crlf' | undefined
  /** Whether statements end with a semicolon. Default `true`. */
  semi?: boolean | undefined
  /** Default `false`. */
  singleQuote?: boolean | undefined
  /** Default `false`. */
  jsxSingleQuote?: boolean | undefined
  /** When the names of object properties have quotes. Default `as-needed`. */
  quoteProps?: 'as-needed' | 'consistent' | 'preserve' | undefined
  /** Default `all`. */
  trailingComma?: 'all' | 'es5' | 'none' | undefined
  /** Whether an arrow function with one parameter has parentheses. Default `always`. */
  arrowParens?: 'always' | 'avoid' | undefined
  /** Whether an object on one line has a space inside its braces. Default `true`. */
  bracketSpacing?: boolean | undefined
  /** Whether the `>` of a JSX tag stays on the last line of its attributes. Default `false`. */
  bracketSameLine?: boolean | undefined
  /** Whether an object that starts on a new line stays on more than one. Default `preserve`. */
  objectWrap?: 'preserve' | 'collapse' | undefined
  /** Whether each JSX attribute has a line of its own. Default `false`. */
  singleAttributePerLine?: boolean | undefined
}

/** gofmt, for Go. It has no options. */
export type GofmtConfig = {
  formatter: 'gofmt'
}

/** Ruff, for Python. Each option has its name and default in `ruff.toml`, in camel case. */
export type RuffConfig = {
  formatter: 'ruff'
  /** The columns before a line wraps, up to 320. Default 88. */
  lineLength?: number | undefined
  /** The columns of an indent. Default 4. */
  indentWidth?: number | undefined
  /** Default `space`. */
  indentStyle?: 'space' | 'tab' | undefined
  /** Default `double`. */
  quoteStyle?: 'double' | 'single' | 'preserve' | undefined
  /** Whether a trailing comma can put its list on one line. Default `false`. */
  skipMagicTrailingComma?: boolean | undefined
  /** Default `lf`. */
  lineEnding?: 'lf' | 'cr-lf' | undefined
  /** Whether the code examples in docstrings are formatted. Default `false`. */
  docstringCodeFormat?: boolean | undefined
}

/** A formatter and its options, by the name in `formatter`. */
export type FormatterConfig = OxfmtConfig | GofmtConfig | RuffConfig

const lineWidth = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(320))
const indentWidth = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(16))

// Strict, so that an option with a spelling mistake is an error and not a
// style that silently does not apply.
const oxfmtConfig = v.strictObject({
  formatter: v.literal('oxfmt'),
  printWidth: v.optional(lineWidth),
  tabWidth: v.optional(indentWidth),
  useTabs: v.optional(v.boolean()),
  endOfLine: v.optional(v.picklist(['lf', 'crlf'])),
  semi: v.optional(v.boolean()),
  singleQuote: v.optional(v.boolean()),
  jsxSingleQuote: v.optional(v.boolean()),
  quoteProps: v.optional(v.picklist(['as-needed', 'consistent', 'preserve'])),
  trailingComma: v.optional(v.picklist(['all', 'es5', 'none'])),
  arrowParens: v.optional(v.picklist(['always', 'avoid'])),
  bracketSpacing: v.optional(v.boolean()),
  bracketSameLine: v.optional(v.boolean()),
  objectWrap: v.optional(v.picklist(['preserve', 'collapse'])),
  singleAttributePerLine: v.optional(v.boolean())
})

const gofmtConfig = v.strictObject({ formatter: v.literal('gofmt') })

const ruffConfig = v.strictObject({
  formatter: v.literal('ruff'),
  lineLength: v.optional(lineWidth),
  indentWidth: v.optional(indentWidth),
  indentStyle: v.optional(v.picklist(['space', 'tab'])),
  quoteStyle: v.optional(v.picklist(['double', 'single', 'preserve'])),
  skipMagicTrailingComma: v.optional(v.boolean()),
  lineEnding: v.optional(v.picklist(['lf', 'cr-lf'])),
  docstringCodeFormat: v.optional(v.boolean())
})

/** The formatters of a run: each at most once. */
export const formatterConfigs: v.GenericSchema<FormatterConfig[]> = v.pipe(
  v.array(v.variant('formatter', [oxfmtConfig, gofmtConfig, ruffConfig])),
  v.check(
    configs => new Set(configs.map(({ formatter }) => formatter)).size === configs.length,
    'each formatter can be in the list one time'
  )
)
