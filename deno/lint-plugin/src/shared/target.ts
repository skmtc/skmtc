/**
 * Which files the rules apply to.
 *
 * The gen-eval fact pass scopes itself to the code the worker bundle
 * executes — root entry files plus `src/**`, excluding tests, `demo/`,
 * `scripts/` and `examples/` — because those excluded trees legitimately
 * do the things the rules forbid: a demo runner awaits and reads files, a
 * test builds a `{ toString }` double and casts with `as`.
 *
 * A lint rule sees one absolute filename and is not told the package root,
 * so the scope is approximated by path shape instead. Only the part below
 * the lint root, the folder `deno lint` was started in, is judged: a
 * checkout under `~/.orbital/worktrees/` is linted like any other. A file
 * that is not below the lint root, as in an editor whose working folder is
 * elsewhere, is judged by its absolute path. So is every file when the
 * working folder no longer exists.
 *
 * Both separators are split on: `deno lint` hands rules a backslash path on
 * Windows, and splitting on `/` alone there would match no directory segment
 * at all — every excluded tree would come INTO scope, which is the wrong
 * failure direction for a one-directional precision policy. The
 * approximation is deliberately loose in one direction: it may skip a file
 * the harness would have read (a generator that happens to live under a
 * directory named `tests`). The reverse happens only when `deno lint` is
 * started inside an excluded directory, which then is the lint root.
 * Consumers narrow further with `lint.exclude` in `deno.json`.
 */

const EXCLUDED_SEGMENTS = new Set([
  'node_modules',
  'coverage',
  'dist',
  'demo',
  'demos',
  'example',
  'examples',
  'scripts',
  'test',
  'tests',
  '__tests__',
  'fixtures'
])

const TEST_FILE = /\.(test|spec|bench)\.[cm]?[jt]sx?$/

const PATH_SEPARATOR = /[/\\]/

// Dot-directories inside a generator hold its own tooling (`.scripts`
// build scripts, `.github` workflows) and are out of scope like `scripts/`.
// `.skmtc` is the exception: it is the project workspace root, so every
// generator in a real project lives BELOW a dot-segment.
const IN_SCOPE_DOT_SEGMENT = '.skmtc'

const isExcludedSegment = (segment: string): boolean =>
  EXCLUDED_SEGMENTS.has(segment) || (segment.startsWith('.') && segment !== IN_SCOPE_DOT_SEGMENT)

// `Deno.cwd()` throws when the working folder was deleted, which happens to a
// language server that outlives the worktree it was started in.
const toLintRoot = (): string | undefined => {
  try {
    return Deno.cwd()
  } catch {
    return undefined
  }
}

/** The segments of a file below the root, or all of them when it is not below a known root. */
const toJudgedSegments = (filename: string, root: string | undefined): string[] => {
  const segments = filename.split(PATH_SEPARATOR)
  if (root === undefined) return segments
  const rootSegments = root.split(PATH_SEPARATOR)
  const isBelowRoot = rootSegments.every((segment, index) => segment === segments[index])
  return isBelowRoot ? segments.slice(rootSegments.length) : segments
}

/**
 * True when a rule should run against this file. Applied uniformly by
 * every rule, so a rule body never repeats the scope question. `root` is
 * the lint root: a rule leaves it out, and a test passes one.
 */
export const isGeneratorSource = (
  filename: string,
  root: string | undefined = toLintRoot()
): boolean => {
  const segments = toJudgedSegments(filename, root)
  const basename = segments.at(-1) ?? ''
  return !TEST_FILE.test(basename) && !segments.slice(0, -1).some(isExcludedSegment)
}
