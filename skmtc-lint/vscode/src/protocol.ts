import { z } from 'zod'

const positionSchema = z.object({ line: z.number(), character: z.number() })

const rangeSchema = z.object({ start: positionSchema, end: positionSchema })

const severitySchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)])

const resultSchema = z.object({
  code: z.string(),
  message: z.string(),
  severity: severitySchema,
  range: rangeSchema,
  /** The path of the file it is in. */
  source: z.string()
})

/** One problem in a document, as the linter reports it. */
export type LintResult = z.infer<typeof resultSchema>

/** A problem's severity: error, warning, information or hint. */
export type Severity = z.infer<typeof severitySchema>

/** Where a problem is, in lines and UTF-16 characters from 0. */
export type ResultRange = z.infer<typeof rangeSchema>

const rulesetProblemSchema = resultSchema.omit({ code: true })

/** Something in a ruleset that is wrong, or is not supported. */
export type RulesetProblem = z.infer<typeof rulesetProblemSchema>

/** What the wasm module gives. */
export const lintedSchema = z.object({
  /** The paths of the files the document is made of. */
  files: z.array(z.string()),
  results: z.array(resultSchema),
  ruleset: z.array(rulesetProblemSchema)
})

const sourceFileSchema = z.object({ path: z.string(), text: z.string() })

/** A file's absolute path, with `/`s, and its text. */
export type SourceFile = z.infer<typeof sourceFileSchema>

const loadedFileSchema = z.union([sourceFileSchema, z.object({ path: z.string(), error: z.string() })])

/** A file, or why it cannot be read. */
export type LoadedFile = z.infer<typeof loadedFileSchema>

/** What the worker is sent. */
export const requestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('lint'), id: z.number(), document: sourceFileSchema, ruleset: sourceFileSchema.optional() }),
  z.object({ kind: z.literal('files'), id: z.number(), files: z.array(loadedFileSchema) })
])

export type LintRequest = z.infer<typeof requestSchema>

const outcomeSchema = z.discriminatedUnion('kind', [
  lintedSchema.extend({ kind: z.literal('results') }),
  // The document nests too deep, or grows too large through YAML aliases.
  z.object({ kind: z.literal('refused') }),
  z.object({ kind: z.literal('crashed'), reason: z.string() }),
  z.object({ kind: z.literal('stopped'), seconds: z.number() })
])

/** What came of linting a document. */
export type LintOutcome = z.infer<typeof outcomeSchema>

/** What the worker answers. */
export const responseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('wanted'), id: z.number(), paths: z.array(z.string()) }),
  z.object({ kind: z.literal('done'), id: z.number(), outcome: outcomeSchema })
])

export type LintResponse = z.infer<typeof responseSchema>
