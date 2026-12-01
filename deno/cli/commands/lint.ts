import { isAbsolute } from '@std/path/is-absolute'
import { join } from '@std/path/join'
import { formatLintResults } from '@/lib/lint-format.ts'
import {
  LINT_ENCODINGS,
  LintError,
  lintHeadless,
  type LintEncoding,
  type LintRun
} from '@/lib/lint-headless.ts'
import { toLintCounts, toLintDocumentReport } from '@/lib/lint-report.ts'
import {
  FAIL_SEVERITIES,
  LINT_FORMATS,
  toSeverityNumber,
  UNSUPPORTED_LINT_FORMATS,
  type FailSeverity,
  type LintFormat
} from '@/lib/lint-types.ts'
import { ProjectLoadError } from '@/lib/project-load-error.ts'
import { failWithInvalidArg, failWithRecipe } from '@/lib/strict-mode.ts'

const USAGE = 'skmtc lint [documents...]'
const EXAMPLE = 'skmtc lint openapi.yaml'

export type RenderLintArgs = {
  documents: string[]
  projectName?: string
  jsonFlag?: boolean
  formats?: string[]
  output?: string
  ruleset?: string
  failSeverity?: string
  displayOnlyFailures?: boolean
  stdinFilepath?: string
  encoding?: string
  failOnUnmatchedGlobs?: boolean
  ignoreUnknownFormat?: boolean
  resolver?: string
  verbose?: boolean
  quiet?: boolean
}

const isOneOf = <Name extends string>(names: readonly Name[], name: string): name is Name =>
  names.some(candidate => candidate === name)

const invalid = (message: string): never =>
  failWithInvalidArg({ message, usage: USAGE, example: EXAMPLE })

const readStdin = async (): Promise<Uint8Array> =>
  new Uint8Array(await new Response(Deno.stdin.readable).arrayBuffer())

/** All of `text`: one `Deno.stdout.write` can stop before the end. */
const writeStdout = async (text: string): Promise<void> => {
  const writer = Deno.stdout.writable.getWriter()

  await writer.write(new TextEncoder().encode(text))

  writer.releaseLock()
}

/** The schema source that a project stores, as a document for the linter. */
const toProjectDocument = async (projectName: string): Promise<string> => {
  // Only `--project` needs the workspace, so only it loads this code.
  const { SkmtcRoot } = await import('@/lib/skmtc-root.ts')
  const { Manager } = await import('@/lib/manager.ts')
  const { toAbsoluteRootPath } = await import('@/lib/to-root-path.ts')
  const { enableConfigMigrationOffer } = await import('@/lib/config-migration-offer.ts')

  // `lint` is read-only. Opening the workspace in a terminal can ask to
  // migrate the config files of every project, and then rewrites them.
  enableConfigMigrationOffer(false)

  const skmtcRoot = await SkmtcRoot.open(new Manager())
  const project = skmtcRoot.lookupProject(projectName)

  if (project === undefined) {
    return failWithInvalidArg({
      message: `there is no project "${projectName}"`,
      usage: 'skmtc lint --project <project>',
      example: 'skmtc lint --project my-api',
      discover: 'ls .skmtc/  (list existing projects)'
    })
  }

  const source = project.clientJson.contents?.source

  // An empty source is no source, as for `generate`.
  if (source === undefined || source.trim() === '') {
    return failWithInvalidArg({
      message: `project "${projectName}" stores no schema source`,
      usage: 'skmtc lint [documents...]',
      example: `skmtc generate ${projectName} openapi.yaml --save`,
      discover: 'skmtc guide pin-source'
    })
  }

  // A stored relative path is read from the folder that holds `.skmtc/`.
  const isLocalPath = !/^https?:\/\//.test(source) && !isAbsolute(source)

  return isLocalPath ? join(toAbsoluteRootPath(), source) : source
}

type ToJsonResultArgs = {
  run: LintRun
  failSeverity: FailSeverity
  failed: boolean
}

const toJsonResult = ({ run, failSeverity, failed }: ToJsonResultArgs) => ({
  failed,
  failSeverity,
  ruleset: run.ruleset,
  counts: toLintCounts(run.documents.flatMap(({ results }) => results)),
  documents: run.documents.map(toLintDocumentReport)
})

/**
 * `skmtc lint` checks OpenAPI documents with skmtc-lint, a port of Spectral
 * with the rules of `spectral:oas`. It takes the arguments and flags of
 * `spectral lint`, writes the same output for `--format`, and exits with the
 * same codes: 0, 1 when a result has the severity of `--fail-severity` or a
 * higher one, 2 when the lint did not run. Like `status` it has no Ink
 * variant.
 *
 * Where it differs from Spectral:
 * - With no ruleset file it lints with the recommended rules. Spectral stops.
 * - It reads stdin only for the document `-` or with `--stdin-filepath`,
 *   never because stdin is not a terminal: a script that leaves the argument
 *   out gets a recipe error.
 * - A ruleset with parts the linter does not read stops the lint with exit 2.
 * - Notes for the reader go to stderr, so stdout holds only the results.
 * - `--json` prints one object, the report of the Skmtc API for each document.
 */
export const renderLint = async (args: RenderLintArgs): Promise<void> => {
  try {
    await runLint(args)
  } catch (error) {
    // A project that did not load has its own line and exit code in mod.ts.
    if (error instanceof ProjectLoadError) {
      throw error
    }

    // Exit 2, as Spectral: exit 1 means that the lint ran and found results.
    // So nothing here may reach mod.ts, which exits 1 for an error: not a
    // result file that cannot be written, and not a closed stdout.
    console.error(error instanceof LintError ? error.message : `Error running skmtc lint: ${error}`)

    Deno.exit(2)
  }
}

const runLint = async ({
  documents,
  projectName,
  jsonFlag = false,
  formats = [],
  output,
  ruleset,
  failSeverity = 'error',
  displayOnlyFailures = false,
  stdinFilepath,
  encoding = 'utf8',
  failOnUnmatchedGlobs = false,
  ignoreUnknownFormat = false,
  resolver,
  verbose = false,
  quiet = false
}: RenderLintArgs): Promise<void> => {
  if (!isOneOf(FAIL_SEVERITIES, failSeverity)) {
    return invalid(`--fail-severity must be one of ${FAIL_SEVERITIES.join(', ')}`)
  }

  if (!isOneOf<LintEncoding>(LINT_ENCODINGS, encoding)) {
    return invalid(`--encoding must be one of ${LINT_ENCODINGS.join(', ')}`)
  }

  if (resolver !== undefined) {
    return invalid(
      '--resolver is not supported: skmtc lint follows $refs to files itself, and cannot run a resolver written in JavaScript'
    )
  }

  if (jsonFlag && (formats.length > 0 || output !== undefined)) {
    return invalid(
      '--json cannot be used with --format or --output. For every result as JSON, use --format json'
    )
  }

  if (formats.length > 1) {
    return invalid('skmtc lint writes one --format in a run')
  }

  const format = formats[0] ?? 'stylish'

  if (isOneOf(UNSUPPORTED_LINT_FORMATS, format)) {
    return invalid(
      `the format "${format}" is not supported yet. Supported: ${LINT_FORMATS.join(', ')}`
    )
  }

  if (!isOneOf<LintFormat>(LINT_FORMATS, format)) {
    return invalid(`--format must be one of ${LINT_FORMATS.join(', ')}`)
  }

  const named = projectName === undefined ? documents : [...documents, await toProjectDocument(projectName)]

  // `--stdin-filepath` with no document says that the document is on stdin.
  const targets = named.length === 0 && stdinFilepath !== undefined ? ['-'] : named

  if (targets.length === 0) {
    return failWithRecipe({
      command: 'lint',
      arg: '[documents...]',
      usage: USAGE,
      example: EXAMPLE,
      discover: 'skmtc lint -h  (a path, a glob, a URL, - for stdin, or --project <project>)'
    })
  }

  const run = await lintHeadless({
    documents: targets,
    ruleset,
    cwd: Deno.cwd(),
    encoding,
    stdinFilepath,
    failOnUnmatchedGlobs,
    ignoreUnknownFormat,
    verbose,
    readStdin,
    note: line => {
      if (!quiet) {
        console.error(line)
      }
    }
  })

  const threshold = toSeverityNumber(failSeverity)
  const shown: LintRun = {
    ...run,
    documents: run.documents.map(document => ({
      ...document,
      results: document.results.filter(
        result => !displayOnlyFailures || result.severity <= threshold
      )
    }))
  }

  const results = shown.documents.flatMap(document => document.results)
  const failed = results.some(result => result.severity <= threshold)

  if (jsonFlag) {
    // Lazily, like `--project`: this pulls in the config code.
    const { printJsonResult } = await import('@/lib/project-config.ts')

    printJsonResult(toJsonResult({ run: shown, failSeverity, failed }))

    return Deno.exit(failed ? 1 : 0)
  }

  const formatted = formatLintResults(format, {
    results,
    color: Deno.stdout.isTerminal() && Deno.env.get('NO_COLOR') === undefined,
    cwd: Deno.cwd()
  })

  if (output === undefined) {
    await writeStdout(formatted)
  } else {
    await Deno.writeTextFile(output, formatted)
  }

  // Spectral's line for a run with no results, whatever the format.
  if (results.length === 0 && !quiet) {
    const orHigher = failSeverity === 'error' ? '' : 'or higher '

    await writeStdout(`No results with a severity of '${failSeverity}' ${orHigher}found!\n`)
  }

  Deno.exit(failed ? 1 : 0)
}
