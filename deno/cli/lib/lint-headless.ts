import { expandGlob } from '@std/fs/expand-glob'
import { resolve } from '@std/path/resolve'
import { fromLinterPath, toLinterPath } from '@/lib/lint-paths.ts'
import { lintDocument, type ReadFile } from '@/lib/lint-wasm.ts'
import type { LintResult, RulesetProblem } from '@/lib/lint-types.ts'

/**
 * `skmtc lint` without its flags and its printing: finds the documents and
 * the ruleset as `spectral lint` does, and lints each document.
 */

/** Why the lint did not run. `skmtc lint` prints the message and exits 2. */
export class LintError extends Error {}

/** The encodings of `spectral lint --encoding`: those of Node's `fs.readFile`. */
export const LINT_ENCODINGS = [
  'utf8',
  'ascii',
  'utf-8',
  'utf16le',
  'ucs2',
  'ucs-2',
  'base64',
  'latin1'
] as const

export type LintEncoding = (typeof LINT_ENCODINGS)[number]

/** The names of a ruleset that `spectral lint` finds in the current folder. */
const DEFAULT_RULESET_FILE = /^\.?spectral\.(ya?ml|json|m?js)$/

/** What `--project` and the reports call the ruleset when there is no file. */
export const BUILT_IN_RULESET = 'spectral:oas'

const isUrl = (text: string): boolean => /^https?:\/\//.test(text)

/**
 * UTF-8 with its byte order mark kept, as Node keeps it. The linter expects
 * the mark: Spectral's line map is made from the text with it, so with the
 * mark removed every position after the first line is a character late.
 */
const decodeUtf8 = (bytes: Uint8Array): string =>
  new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)

/** The bytes of a file as text, as Node's `buffer.toString(encoding)` gives it. */
const decode = (bytes: Uint8Array, encoding: LintEncoding): string => {
  switch (encoding) {
    case 'utf8':
    case 'utf-8':
      return decodeUtf8(bytes)
    case 'utf16le':
    case 'ucs2':
    case 'ucs-2':
      return new TextDecoder('utf-16le', { ignoreBOM: true }).decode(bytes)
    // Not TextDecoder: its 'latin1' is windows-1252, which differs from 0x80 to 0x9F.
    case 'latin1':
      return Array.from(bytes, byte => String.fromCharCode(byte)).join('')
    case 'ascii':
      return Array.from(bytes, byte => String.fromCharCode(byte & 0x7f)).join('')
    case 'base64':
      return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
  }
}

/**
 * A file for the linter, with the message Node has for an error. The linter
 * asks with its own form of the path.
 */
const readFile: ReadFile = async linterPath => {
  const path = fromLinterPath(linterPath)

  try {
    return { text: decodeUtf8(await Deno.readFile(path)) }
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      return { error: `ENOENT: no such file or directory, open '${path}'` }
    }

    if (error instanceof Deno.errors.IsADirectory) {
      return { error: 'EISDIR: illegal operation on a directory, read' }
    }

    return { error: `${error instanceof Error ? error.message : String(error)}, open '${path}'` }
  }
}

const isFile = async (path: string): Promise<boolean> => {
  try {
    return (await Deno.stat(path)).isFile
  } catch {
    return false
  }
}

type FindRulesetArgs = {
  ruleset: string | undefined
  cwd: string
}

/**
 * The ruleset file: `--ruleset`, or the one in the current folder that
 * Spectral finds. `undefined` when there is none. Spectral then stops. Skmtc
 * lints with the recommended rules of `spectral:oas`.
 */
const findRuleset = async ({
  ruleset,
  cwd
}: FindRulesetArgs): Promise<{ path: string; text: string } | undefined> => {
  if (ruleset !== undefined && isUrl(ruleset)) {
    throw new LintError(
      `A ruleset from a URL is not supported: ${ruleset}. Download the file and give its path to --ruleset.`
    )
  }

  const names: string[] = []

  if (ruleset === undefined) {
    for await (const entry of Deno.readDir(cwd)) {
      if (entry.isFile && DEFAULT_RULESET_FILE.test(entry.name)) {
        names.push(entry.name)
      }
    }
  }

  const name = ruleset ?? names.sort()[0]

  if (name === undefined) {
    return undefined
  }

  const path = resolve(cwd, name)

  try {
    return { path, text: decodeUtf8(await Deno.readFile(path)) }
  } catch (error) {
    throw new LintError(
      `Cannot read the ruleset ${path}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

type Target =
  | { kind: 'file'; path: string }
  | { kind: 'url'; url: string }
  | { kind: 'stdin' }

type FindTargetsArgs = {
  documents: string[]
  cwd: string
  failOnUnmatchedGlobs: boolean
  note: (line: string) => void
}

/**
 * The documents to lint, in Spectral's order: URLs and files sorted
 * together, then stdin. A pattern that is the path of a file is that file,
 * so that `( ) [ ] { }` in a file name are not read as a glob.
 */
const findTargets = async ({
  documents,
  cwd,
  failOnUnmatchedGlobs,
  note
}: FindTargetsArgs): Promise<Target[]> => {
  const found = new Map<string, Target>()
  const unmatched: string[] = []

  for (const document of documents.filter(document => document !== '-')) {
    if (isUrl(document)) {
      found.set(document, { kind: 'url', url: document })
      continue
    }

    const pattern = document.replaceAll('\\', '/')
    const paths: string[] = []

    if (await isFile(resolve(cwd, pattern))) {
      paths.push(resolve(cwd, pattern))
    } else {
      for await (const entry of expandGlob(pattern, { root: cwd, includeDirs: false })) {
        paths.push(entry.path)
      }
    }

    if (paths.length === 0) {
      unmatched.push(document)
    }

    for (const path of paths) {
      found.set(path, { kind: 'file', path })
    }
  }

  if (unmatched.length > 0 && failOnUnmatchedGlobs) {
    throw new LintError(`Unmatched glob patterns: \`${unmatched.join(',')}\``)
  }

  for (const pattern of unmatched) {
    note(`Glob pattern \`${pattern}\` did not match any files`)
  }

  const sorted = [...found.keys()].sort((a, b) => a.localeCompare(b)).flatMap(key => found.get(key) ?? [])
  const targets: Target[] = documents.includes('-') ? [...sorted, { kind: 'stdin' }] : sorted

  if (targets.length === 0) {
    throw new LintError(
      'No files found to lint. Please check your file path and extension and try again'
    )
  }

  return targets
}

type LoadedTarget = {
  /** What the results name the document: its absolute path, its URL or `<STDIN>`. */
  source: string
  /** The path that `$ref`s to files are read from. '' when none are followed. */
  path: string
  text: string
}

type LoadTargetArgs = {
  target: Target
  cwd: string
  encoding: LintEncoding
  stdinFilepath: string | undefined
  readStdin: () => Promise<Uint8Array>
}

const loadTarget = async ({
  target,
  cwd,
  encoding,
  stdinFilepath,
  readStdin
}: LoadTargetArgs): Promise<LoadedTarget> => {
  switch (target.kind) {
    case 'file': {
      try {
        return {
          source: target.path,
          path: target.path,
          text: decode(await Deno.readFile(target.path), encoding)
        }
      } catch (error) {
        throw new LintError(
          `Cannot read ${target.path}: ${error instanceof Error ? error.message : String(error)}`
        )
      }
    }
    case 'url': {
      const response = await fetch(target.url).catch((error: unknown) => {
        throw new LintError(
          `Cannot fetch ${target.url}: ${error instanceof Error ? error.message : String(error)}`
        )
      })

      if (!response.ok) {
        await response.body?.cancel()

        throw new LintError(
          `Cannot fetch ${target.url}: ${response.status} ${response.statusText}`.trimEnd()
        )
      }

      // No path: a `$ref` to another URL is not followed.
      return {
        source: target.url,
        path: '',
        text: decode(new Uint8Array(await response.arrayBuffer()), encoding)
      }
    }
    case 'stdin': {
      const path = stdinFilepath === undefined ? '' : resolve(cwd, stdinFilepath)

      return {
        source: stdinFilepath === undefined ? '<STDIN>' : path,
        path,
        text: decode(await readStdin(), encoding)
      }
    }
  }
}

export type LintedDocument = {
  source: string
  /** The files that were read: the document, then those its `$ref`s lead to. */
  files: string[]
  results: LintResult[]
}

export type LintRun = {
  /** The ruleset file, or `spectral:oas` when there is none. */
  ruleset: string
  documents: LintedDocument[]
}

export type LintHeadlessArgs = {
  /** Paths, globs and URLs, and `-` for stdin. */
  documents: string[]
  ruleset: string | undefined
  cwd: string
  encoding: LintEncoding
  stdinFilepath: string | undefined
  failOnUnmatchedGlobs: boolean
  ignoreUnknownFormat: boolean
  verbose: boolean
  readStdin: () => Promise<Uint8Array>
  /** A line for the reader that is not a result. `skmtc lint` writes it to stderr. */
  note: (line: string) => void
}

/**
 * The order of Spectral's results (`compareResults` of
 * `@stoplight/spectral-core`): by file, then position, then rule, then path.
 * The linter gives them rule by rule.
 */
const compareResults = (left: LintResult, right: LintResult): number =>
  left.source.localeCompare(right.source) ||
  left.range.start.line - right.range.start.line ||
  left.range.start.character - right.range.start.character ||
  left.code.localeCompare(right.code, undefined, { numeric: true }) ||
  left.path.join().localeCompare(right.path.join())

const toRulesetProblemLine = ({ source, range, message }: RulesetProblem): string =>
  `${fromLinterPath(source)}:${range.start.line + 1}: ${message}`

export const lintHeadless = async ({
  documents,
  ruleset: rulesetOption,
  cwd,
  encoding,
  stdinFilepath,
  failOnUnmatchedGlobs,
  ignoreUnknownFormat,
  verbose,
  readStdin,
  note
}: LintHeadlessArgs): Promise<LintRun> => {
  const ruleset = await findRuleset({ ruleset: rulesetOption, cwd })

  if (ruleset === undefined) {
    note(`No ruleset file found: linting with the recommended rules of ${BUILT_IN_RULESET}.`)
  }

  const targets = await findTargets({ documents, cwd, failOnUnmatchedGlobs, note })
  const linted: LintedDocument[] = []

  for (const target of targets) {
    const { source, path, text } = await loadTarget({
      target,
      cwd,
      encoding,
      stdinFilepath,
      readStdin
    })

    if (verbose) {
      note(`Linting ${source}`)
    }

    const outcome = await lintDocument({
      path: toLinterPath(path),
      text,
      ruleset: ruleset && { path: toLinterPath(ruleset.path), text: ruleset.text },
      readFile
    })

    if (outcome === undefined) {
      throw new LintError(`Cannot read ${source}: the linter gave up on it.`)
    }

    // A ruleset that is not read in full does not run every rule that its
    // author asked for. A lint that passes must not mean that.
    if (outcome.ruleset.length > 0) {
      throw new LintError(
        [
          'The ruleset has parts that skmtc lint does not read, so nothing was linted:',
          ...outcome.ruleset.map(problem => `  ${toRulesetProblemLine(problem)}`)
        ].join('\n')
      )
    }

    // A document with no path has no name in the linter.
    const named = (file: string) => (file === '' ? source : fromLinterPath(file))

    linted.push({
      source,
      files: outcome.files.map(named),
      results: outcome.results
        .filter(result => !(ignoreUnknownFormat && result.code === 'unrecognized-format'))
        .map(result => ({ ...result, source: named(result.source) }))
        .sort(compareResults)
    })
  }

  return { ruleset: ruleset?.path ?? BUILT_IN_RULESET, documents: linted }
}
