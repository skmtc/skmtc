/**
 * The formatters of `skmtc lint --format`. Each one writes what the formatter
 * of the same name in `@stoplight/spectral-formatters` 1.6.0 writes, byte for
 * byte: a CI step that reads the output of `spectral lint` reads this too.
 * `lint-headless.test.ts` compares them with output that Spectral 6.17.1 wrote.
 *
 * In part translated from `@stoplight/spectral-formatters` and
 * `@stoplight/spectral-runtime` (Apache License 2.0, Stoplight) and from
 * `text-table` (MIT License, James Halliday). `stylish` there is ESLint's
 * stylish reporter (MIT License, JS Foundation and other contributors, by
 * Sindre Sorhus). See `lint/THIRD_PARTY_NOTICES.md`.
 */

import { relative } from '@std/path/relative'
import type { LintFormat, LintResult } from '@/lib/lint-types.ts'

type FormatArgs = {
  results: LintResult[]
  /** Whether to write ANSI colors, as chalk does for a terminal. */
  color: boolean
  /** The folder that `github-actions` writes paths from. */
  cwd: string
}

const SEVERITY_NAMES = ['error', 'warning', 'information', 'hint']

const SEVERITY_COLORS = [31, 33, 34, 37]

/** The results that are not rules: the linter has no documentation page for them. */
const NOT_RULES = new Set(['parser', 'invalid-ref', 'unrecognized-format'])

const OAS_DOCUMENTATION_URL =
  'https://meta.stoplight.io/docs/spectral/docs/reference/openapi-rules.md'

// deno-lint-ignore no-control-regex
const ANSI = /\x1b\[\d+m/g

const paint = (text: string, open: number, close: number, color: boolean): string =>
  color ? `\x1b[${open}m${text}\x1b[${close}m` : text

const groupBySource = (results: LintResult[]): Map<string, LintResult[]> => {
  const grouped = new Map<string, LintResult[]>()

  // Pushed, not copied: a document can have hundreds of thousands of results.
  for (const result of results) {
    const group = grouped.get(result.source)

    if (group === undefined) {
      grouped.set(result.source, [result])
    } else {
      group.push(result)
    }
  }

  return grouped
}

const pluralize = (word: string, count: number): string => (count === 1 ? word : `${word}s`)

const toSummary = (results: LintResult[]): string | undefined => {
  const count = (severity: number) => results.filter(result => result.severity === severity).length
  const [errors, warnings, infos, hints] = [count(0), count(1), count(2), count(3)]
  const total = errors + warnings + infos + hints

  if (total === 0) {
    return undefined
  }

  return `${total}${pluralize(' problem', total)} (${errors}${pluralize(' error', errors)}, ${warnings}${pluralize(' warning', warnings)}, ${infos}${pluralize(' info', infos)}, ${hints}${pluralize(' hint', hints)})`
}

const decodePointerFragment = (value: string): string =>
  value.replaceAll('~1', '/').replaceAll('~0', '~')

/** Spectral's `printPath` in its dot style: `paths./a.get.parameters[0]`. */
const toDotPath = (path: string[]): string => {
  const printed = path.reduce((output, segment, index) => {
    if (segment.length === 0) {
      return `${output}['']`
    }

    if (/\s/.test(segment)) {
      return `${output}['${segment}']`
    }

    if (!Number.isNaN(Number(segment))) {
      return `${output}[${segment}]`
    }

    return `${output}${index === 0 ? '' : '.'}${segment}`
  }, '')

  return decodePointerFragment(printed)
}

const visibleLength = (text: string): number => text.replace(ANSI, '').length

/** `text-table` with columns one and two centered and right-aligned, as stylish asks. */
const toTable = (rows: string[][]): string => {
  const sizes = rows.reduce<number[]>((sizes, row) => {
    row.forEach((cell, index) => {
      sizes[index] = Math.max(sizes[index] ?? 0, visibleLength(cell))
    })

    return sizes
  }, [])

  return rows
    .map(row =>
      row
        .map((cell, index) => {
          const space = sizes[index] - visibleLength(cell)

          if (index === 0) {
            return `${' '.repeat(Math.ceil(space / 2))}${cell}${' '.repeat(Math.floor(space / 2))}`
          }

          if (index === 1) {
            return `${' '.repeat(space)}${cell}`
          }

          return `${cell}${' '.repeat(space)}`
        })
        .join('  ')
        .replace(/\s+$/, '')
    )
    .join('\n')
}

/** A message as one line, for a format that has one line for each result. A message can have a line for each item of a list. */
const toOneLine = (message: string): string => message.replace(/\s*\n\s*/gu, ' ')

const stylish = ({ results, color }: FormatArgs): string => {
  const summary = toSummary(results)

  if (summary === undefined) {
    return ''
  }

  const blocks = [...groupBySource(results)].map(([source, sourceResults]) => {
    const rows = sourceResults.map(result => [
      ` ${result.range.start.line + 1}:${result.range.start.character + 1}`,
      paint(SEVERITY_NAMES[result.severity], SEVERITY_COLORS[result.severity], 39, color),
      result.code,
      toOneLine(result.message),
      toDotPath(result.path),
      ''
    ])

    // Spectral joins the first two numbers of a row that have only spaces
    // between them with a colon. The position has its colon already, so this
    // changes a message such as "between 1 2" to "between 1:2". Kept, so that
    // the output is Spectral's.
    const table = toTable(rows)
      .split('\n')
      .map(line =>
        line.replace(/(\d+)\s+(\d+)/u, (_match, first: string, second: string) =>
          paint(`${first}:${second}`, 2, 22, color)
        )
      )
      .join('\n')

    return `${paint(source, 4, 24, color)}\n${table}\n\n`
  })

  // Not Math.min(...): that many arguments are more than a call can take.
  const highest = results.reduce((lowest, result) => Math.min(lowest, result.severity), 3)
  const closing = paint(paint(`✖ ${summary}\n`, 1, 22, color), SEVERITY_COLORS[highest], 39, color)

  return `\n${blocks.join('')}${closing}`
}

const json = ({ results }: FormatArgs): string =>
  JSON.stringify(
    results.map(({ code, path, message, severity, range, source }) => ({
      code,
      path,
      message,
      severity,
      range,
      source
    })),
    null,
    '\t'
  )

const text = ({ results }: FormatArgs): string =>
  [...groupBySource(results).values()]
    .map(sourceResults =>
      sourceResults
        .map(
          ({ source, range, severity, code, message }) =>
            `${source}:${range.start.line + 1}:${range.start.character + 1} ${SEVERITY_NAMES[severity]} ${code} "${toOneLine(message)}"`
        )
        .join('\n')
    )
    .join('\n')

const GITHUB_TYPES = ['error', 'warning', 'notice', 'notice']

const githubActions = ({ results, cwd }: FormatArgs): string =>
  results
    .map(({ code, source, range, message, severity }) => {
      const params = [
        `title=${code}`,
        `file=${relative(cwd, source)}`,
        `col=${range.start.character + 1}`,
        `endColumn=${range.end.character + 1}`,
        `line=${range.start.line + 1}`,
        `endLine=${range.end.line + 1}`
      ].join(',')

      const documentation = NOT_RULES.has(code)
        ? ''
        : `%0ADocumentation: ${OAS_DOCUMENTATION_URL}#${code}`

      // An annotation is one line: GitHub reads %0A as a line break.
      return `::${GITHUB_TYPES[severity]} ${params}::${message.replaceAll('\n', '%0A')}${documentation}`
    })
    .join('\n')

const FORMATTERS: Record<LintFormat, (args: FormatArgs) => string> = {
  stylish,
  json,
  text,
  'github-actions': githubActions
}

export const formatLintResults = (format: LintFormat, args: FormatArgs): string =>
  FORMATTERS[format](args)
