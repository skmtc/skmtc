import { Command, EnumType } from '@cliffy/command'
import { EnvVariableError } from '@/lib/env.ts'
import { HUB_ENVS } from '@/lib/hub-env.ts'
import { API_VISIBILITIES } from '@/lib/api-publish-headless.ts'
import { FEEDBACK_KINDS } from '@/lib/feedback-headless.ts'
import { assertJsrReachable, JsrRegistryUnreachableError } from '@/lib/jsr-registry.ts'
import { shouldSkipRegistryCheck } from '@/lib/registry-check.ts'
import { DeviceLoginError } from '@/lib/device-login.ts'
import { ProjectLoadError } from '@/lib/project-load-error.ts'
import { enableConfigMigrationOffer, toRunOffersConfigMigration } from '@/lib/config-migration-offer.ts'
import {
  ENV_DESCRIPTION,
  getCommandDescriptor,
  JSON_DESCRIPTION,
  NO_INPUT_DESCRIPTION
} from '@/lib/cli-schema.ts'
import { toInstallCommand } from '@/commands/install-command.ts'
import denoJson from './deno.json' with { type: 'json' }

// Sentry.init({
//   dsn: 'https://9904234a7aabfeff2145622ccb0824e3@o4508018789646336.ingest.de.sentry.io/4509532871262288'
// })

// Strings reused on every agent-mode command. They come from
// `cli-schema.ts`, whose {@link AGENT_MODE_FLAGS} `agent-context` reports.
const NO_INPUT_DESC = NO_INPUT_DESCRIPTION
const JSON_DESC = JSON_DESCRIPTION
const ENV_DESC = ENV_DESCRIPTION
const FORCE_DESC =
  'Replace a generator that is already cloned: delete its folder and its edits, and clone the published version again.'

const run = async () => {
  // In interactive mode, a command that reads a project on a deprecated
  // config name offers to migrate it (`lib/config-migration-offer.ts`).
  enableConfigMigrationOffer(toRunOffersConfigMigration(Deno.args))

  if (!shouldSkipRegistryCheck(Deno.args)) {
    try {
      await assertJsrReachable()
    } catch (error) {
      if (error instanceof JsrRegistryUnreachableError || error instanceof EnvVariableError) {
        console.error(error.message)
        Deno.exit(1)
      }
      throw error
    }
  }

  const generatorType = new EnumType(['operation', 'model'])
  const hubEnv = new EnumType(HUB_ENVS)
  const apiVisibility = new EnumType(API_VISIBILITIES)
  const feedbackKind = new EnumType(FEEDBACK_KINDS)
  const generatorLanguage = new EnumType(['typescript', 'kotlin'])

  // The descriptors in `lib/cli-schema.ts` are the source of truth for
  // each command's `description` and the human-readable args pattern
  // (which `agent-context` also reads). The `.arguments(...)` strings
  // carry Cliffy's type annotations (`:string`, …), which don't belong
  // in the descriptor. Most stay inline below; `install` is built in
  // `commands/install-command.ts` so its parsing can be tested.
  // The `--json` / `--no-input` option pair is repeated on every
  // `full`-agent-mode command because Cliffy's chain types don't
  // round-trip through a generic helper without losing precision.

  const initCommand = new Command()
    .description(getCommandDescriptor('init').description)
    .arguments('[projectName:string] [basePath:string]')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .action(async ({ json, input }, projectName, basePath) => {
      const { renderInit } = await import('@/commands/init.tsx')
      await renderInit({
        projectName,
        basePath,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const createCommand = new Command()
    .description(getCommandDescriptor('create').description)
    .type('generatorType', generatorType)
    .type('generatorLanguage', generatorLanguage)
    .arguments('<project:string> <generator:string> <type:generatorType>')
    .option(
      '-l, --lang <language:generatorLanguage>',
      'Target output language for the scaffolded generator.',
      {
        default: 'typescript' as const
      }
    )
    .action(async (options, projectName, generator, type) => {
      const { renderCreate } = await import('@/commands/create.tsx')
      await renderCreate({
        projectName,
        generator,
        type,
        language: options.lang
      })
    })

  const cloneCommand = new Command()
    .description(getCommandDescriptor('clone').description)
    .arguments('[project:string]')
    .option(
      '-g, --generator <id:string>',
      'Generator id, such as @skmtc/gen-zod or @skmtc/gen-zod@0.6.11. Repeat for multiple.',
      { collect: true }
    )
    .option('--force', FORCE_DESC)
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .action(async ({ json, input, generator, force }, projectName) => {
      const { renderClone } = await import('@/commands/clone.tsx')
      await renderClone({
        projectName,
        generators: generator,
        force,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const installCommand = toInstallCommand()

  const listCommand = new Command()
    .description(getCommandDescriptor('list').description)
    .arguments('[project:string]')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .action(async ({ json, input }, projectName) => {
      // Cliffy negates `--no-input` to `input: boolean`. `input === false`
      // means the user passed `--no-input`; default is `true`.
      const { renderList } = await import('@/commands/list.tsx')
      await renderList({
        projectName,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const removeCommand = new Command()
    .description(getCommandDescriptor('remove').description)
    .arguments('[project:string] [generator:string]')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .action(async ({ json, input }, projectName, generator) => {
      const { renderRemove } = await import('@/commands/remove.tsx')
      await renderRemove({
        projectName,
        generator,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const generateCommand = new Command()
    .description(getCommandDescriptor('generate').description)
    .arguments('<project:string> [schema:string]')
    .option('-w, --watch', 'Watch for changes to schema and generate artifacts')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC + ' Incompatible with --watch.')
    .option(
      '--typecheck',
      'After generating, run `tsc --noEmit` against the consumer tsconfig and surface ' +
        "diagnostics scoped to this run's files. Exit 1 on any type error."
    )
    .option(
      '--tsconfig <path:string>',
      'Override the tsconfig used by --typecheck. Defaults to the nearest tsconfig.json ' +
        'walking up from basePath.'
    )
    .option(
      '--tsc-cmd <cmd:string>',
      'Override the tsc command used by --typecheck. Defaults to `npx tsc`; useful for ' +
        'pnpm/bun setups (e.g. `--tsc-cmd "pnpm exec tsc"`).'
    )
    .option(
      '--anchors',
      'Force gen-maps (attribution) output ON, regardless of ' +
        '`skmtc.config.json#settings.anchors.enabled`. Emits sidecars + a ' +
        'generation map under `.skmtc/<project>/.maps/`.'
    )
    .option('--no-anchors', 'Force gen-maps (attribution) output OFF, regardless of config.')
    .option(
      '--save',
      'Store the [schema] argument as `source` in the project config, so later runs ' +
        'need no schema argument.'
    )
    .option(
      '--count-tokens',
      'Count the GPT tokens of the generated files and report them in the summary line ' +
        'and in `stats.tokens` of the --json result.'
    )
    .option(
      '--overlay <overlay:string>',
      'Apply an OpenAPI Overlay document (a path or a URL) to the schema before ' +
        'generation. A relative path starts at the Skmtc root, as for [schema]. Can be ' +
        'given more than once. Used in place of `overlays` in the project config for this run.',
      { collect: true }
    )
    .option(
      '--debug',
      'Run generation under the V8 inspector in source mode (not the bundle) so a ' +
        'debugger can pause on breakpoints in generator code and inspect the live files ' +
        'map at each stop. Pairs with the SKMTC Debug VS Code extension.'
    )
    .option(
      '--auto',
      'With --debug, run generation immediately instead of waiting for a debugger to attach.'
    )
    .action(
      async (
        { watch, json, input, typecheck, tsconfig, tscCmd, anchors, save, countTokens, overlay, debug, auto },
        projectName,
        schemaSourceString
      ) => {
        // A debug session stores nothing, and a flag that does nothing is a
        // trap: the next run would fail for a missing schema.
        if (debug && save) {
          const { failWithInvalidArg } = await import('@/lib/strict-mode.ts')
          failWithInvalidArg({
            message:
              '--save and --debug do not go together. A debug session does not store the ' +
              'schema source. Run once with --save, then debug with no schema argument.',
            usage: 'skmtc generate <project> <schema> --save',
            example: 'skmtc generate my-api ./schema.json --save'
          })
        }
        if (debug) {
          const { renderDebug } = await import('@/commands/debug.ts')
          await renderDebug({
            projectName,
            schemaSourceString,
            autoFlag: auto,
            overlays: overlay
          })
          return
        }
        const { generateSwitch } = await import('@/commands/generate-switch.ts')
        await generateSwitch({
          projectName,
          schemaSourceString,
          watch,
          jsonFlag: json,
          noInputFlag: input === false,
          typecheck,
          tsconfig,
          tscCmd,
          // Cliffy maps `--anchors` / `--no-anchors` to a `boolean |
          // undefined` field — undefined when neither was passed.
          anchorsFlag: anchors,
          saveFlag: save,
          countTokens,
          overlays: overlay
        })
      }
    )

  const bundleCommand = new Command()
    .description(getCommandDescriptor('bundle').description)
    .arguments('[project:string]')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .action(async ({ json, input }, projectName) => {
      const { renderBundle } = await import('@/commands/bundle.tsx')
      await renderBundle({
        projectName,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const cleanCommand = new Command()
    .description(getCommandDescriptor('clean').description)
    // Optional in Cliffy so a missing project routes to the recipe
    // error (with the `ls .skmtc/` discovery hint) instead of Cliffy's
    // terse "Missing argument(s)" — matches `remove` / `list`.
    .arguments('[project:string]')
    .option('--json', 'Emit structured JSON output.')
    .option(
      '--dry-run',
      'List the files and directories that would be deleted without touching disk.'
    )
    .option('--verbose', 'List every deleted file and pruned directory in text output.')
    .action(async ({ json, dryRun, verbose }, projectName) => {
      const { renderClean } = await import('@/commands/clean.ts')
      await renderClean({
        projectName,
        jsonFlag: json,
        dryRunFlag: dryRun,
        verboseFlag: verbose
      })
    })

  const statusCommand = new Command()
    .description(getCommandDescriptor('status').description)
    // Optional in Cliffy so a missing project routes to the recipe
    // error (with the `ls .skmtc/` discovery hint) instead of Cliffy's
    // terse "Missing argument(s)" — matches `clean` / `list`.
    .arguments('[project:string]')
    .option('--json', 'Emit structured JSON output.')
    .option('--check', 'Exit 1 when any generated file is modified or orphaned (CI gate).')
    .option('--verbose', 'List every file with its status, not just modified ones.')
    .action(async ({ json, check, verbose }, projectName) => {
      const { renderStatus } = await import('@/commands/status.ts')
      await renderStatus({
        projectName,
        jsonFlag: json,
        checkFlag: check,
        verboseFlag: verbose
      })
    })

  // The arguments and flags of `spectral lint`, with their short names, so
  // that a call of Spectral runs with `skmtc` in its place. `--json` and
  // `--project` are Skmtc's own.
  const lintCommand = new Command()
    .description(getCommandDescriptor('lint').description)
    .arguments('[documents...:string]')
    .option('--json', 'Print one JSON object: for each document the counts and, for each rule, its first 5 problems. Cannot be used with --format or --output.')
    .option('--project <project:string>', 'Lint the schema source that the project stores.')
    .option('-r, --ruleset <path:string>', 'A Spectral ruleset file. Defaults to .spectral.yaml, .spectral.yml or .spectral.json in the current folder, then to the recommended rules of spectral:oas.')
    .option('-f, --format <format:string>', 'How to write the results: stylish (the default), json, text or github-actions.', { collect: true })
    .option('-o, --output <path:string>', 'Write the results to a file, not to stdout.')
    .option('-F, --fail-severity <severity:string>', 'Exit 1 for a result of this severity or a higher one: error (the default), warn, info or hint.')
    .option('-D, --display-only-failures', 'Write only the results of the severity of --fail-severity or a higher one.')
    .option('--stdin-filepath <path:string>', 'The path to give the document from stdin. Its $refs are read from there.')
    .option('-e, --encoding <encoding:string>', 'The text encoding of the documents. utf8 by default.')
    .option('--fail-on-unmatched-globs', 'Exit 2 when a glob matches no file.')
    .option('--ignore-unknown-format', 'Leave out the warning for a document that is not OpenAPI.')
    .option('--show-documentation-url', 'Accepted for Spectral. The rules of spectral:oas have no page of their own.')
    .option('--resolver <path:string>', 'Not supported: exits 2. $refs to files are followed without one.')
    .option('-v, --verbose', 'Name each document on stderr before it is linted.')
    .option('-q, --quiet', 'Write the results and nothing else.')
    .action(async (flags, ...documents) => {
      const { renderLint } = await import('@/commands/lint.ts')
      await renderLint({
        documents: documents.flat().filter(document => document !== undefined),
        projectName: flags.project,
        jsonFlag: flags.json,
        formats: flags.format,
        output: flags.output,
        ruleset: flags.ruleset,
        failSeverity: flags.failSeverity,
        displayOnlyFailures: flags.displayOnlyFailures,
        stdinFilepath: flags.stdinFilepath,
        encoding: flags.encoding,
        failOnUnmatchedGlobs: flags.failOnUnmatchedGlobs,
        ignoreUnknownFormat: flags.ignoreUnknownFormat,
        resolver: flags.resolver,
        verbose: flags.verbose,
        quiet: flags.quiet
      })
    })

  // `--openapi` and `--overlay` are the flags of openapi-overlays-js, so that
  // a call of that tool runs with `skmtc overlay` in its place. The document
  // as an argument, `--project`, `--format`, `--output` and `--json` follow
  // `skmtc lint`.
  const overlayCommand = new Command()
    .description(getCommandDescriptor('overlay').description)
    .arguments('[document:string]')
    .option('--json', 'Print one JSON object: the report of each overlay, and the document after the overlays. Cannot be used with --format or --output.')
    .option('--openapi <document:string>', 'The OpenAPI document, in place of the [document] argument.')
    .option('--overlay <overlay:string>', 'An OpenAPI Overlay document: a path or a URL. A relative path starts at the current folder, as for [document]. Can be given more than once. The overlays apply in order.', { collect: true })
    .option('--project <project:string>', 'Use the schema source that the project stores. With no --overlay, apply the `overlays` of the project config.')
    .option('-f, --format <format:string>', 'How to write the document: yaml or json. Defaults to the format of the document.')
    .option('-o, --output <path:string>', 'Write the document to a file, not to stdout.')
    .option('--strict', 'Exit 1, and write no document, when an overlay or an action fails. With --json, `document` is then null.')
    .option('-q, --quiet', 'Write the document and nothing else.')
    .action(async (flags, document) => {
      const { renderOverlay } = await import('@/commands/overlay.ts')
      await renderOverlay({
        document,
        openapi: flags.openapi,
        overlays: flags.overlay,
        projectName: flags.project,
        format: flags.format,
        output: flags.output,
        strict: flags.strict,
        jsonFlag: flags.json,
        quiet: flags.quiet
      })
    })

  // The flags follow `skmtc overlay`: the document as an argument or from
  // `--project`, and `--format`, `--output`, `--strict`, `--json`, `--quiet`.
  const convertCommand = new Command()
    .description(getCommandDescriptor('convert').description)
    .arguments('[document:string]')
    .option('--json', 'Print one JSON object: the two versions, the notes of the conversion, and the document. Cannot be used with --format or --output.')
    .option('--to <version:string>', 'The version of OpenAPI to convert to: 2.0, 3.0, 3.1 or 3.2. Required.')
    .option('--project <project:string>', 'Use the schema source that the project stores, in place of the [document] argument.')
    .option('-f, --format <format:string>', 'How to write the document: yaml or json. Defaults to the format of the document.')
    .option('-o, --output <path:string>', 'Write the document to a file, not to stdout.')
    .option('--strict', 'Exit 1, and write no document, when the conversion has a warning: something of the document was lost. With --json, `document` is then null.')
    .option('-q, --quiet', 'Write the document and nothing else.')
    .action(async (flags, document) => {
      const { renderConvert } = await import('@/commands/convert.ts')
      await renderConvert({
        document,
        to: flags.to,
        projectName: flags.project,
        format: flags.format,
        output: flags.output,
        strict: flags.strict,
        jsonFlag: flags.json,
        quiet: flags.quiet
      })
    })

  const ejectCommand = new Command()
    .description(getCommandDescriptor('eject').description)
    // Optional in Cliffy so missing args route to the recipe error
    // (with discovery hints) — matches `clean` / `status`.
    .arguments('[project:string] [file:string]')
    .option('--json', 'Emit structured JSON output.')
    .action(async ({ json }, projectName, file) => {
      const { renderEject } = await import('@/commands/eject.ts')
      await renderEject({ projectName, file, jsonFlag: json })
    })

  const adoptCommand = new Command()
    .description(getCommandDescriptor('adopt').description)
    .arguments('[project:string] [file:string]')
    .option('--json', 'Emit structured JSON output.')
    .action(async ({ json }, projectName, file) => {
      const { renderAdopt } = await import('@/commands/eject.ts')
      await renderAdopt({ projectName, file, jsonFlag: json })
    })

  const describeCommand = new Command()
    .description(getCommandDescriptor('describe').description)
    // Optional project arg routes a missing value to the recipe error
    // (with the `ls .skmtc/` discovery hint), matching `clean` / `list`.
    .arguments('[project:string] [schema:string]')
    .option('--json', 'Emit structured JSON output.')
    .action(async ({ json }, projectName, schemaSourceString) => {
      const { renderDescribe } = await import('@/commands/describe.ts')
      await renderDescribe({
        projectName,
        schemaSourceString,
        jsonFlag: json
      })
    })

  const devCommand = new Command()
    .description(getCommandDescriptor('dev').description)
    .arguments('<project:string> [schema:string]')
    .action(async (_options, projectName, schemaSourceString) => {
      const { dev } = await import('@/commands/dev.ts')
      await dev({ projectName, schemaSourceString })
    })

  // `publish` is the old name of `deploy`: the same options and the same
  // code, after a one-line notice on stderr.
  const toDeployCommand = (name: 'deploy' | 'publish') =>
    new Command()
      .description(getCommandDescriptor(name).description)
      .arguments('<project:string>')
      .option('--no-input', NO_INPUT_DESC)
      .option('--json', JSON_DESC)
      .option('--token <token:string>', 'Personal access token. Defaults to $SKMTC_HUB_TOKEN.')
      .type('hubEnv', hubEnv)
      .option('--env <env:hubEnv>', ENV_DESC)
      .option(
        '--version <version:string>',
        "Version to store and deploy, exactly; refused when already stored. Defaults to the project root deno.json's `version`, or the next patch when that is stored."
      )
      .option('--existing', 'Deploy the version already stored on the hub, without uploading.')
      .action(async ({ json, input, token, env, version, existing }, projectName) => {
        const { renderDeploy, renderPublishAlias } = await import('@/commands/deploy.tsx')
        await (name === 'publish' ? renderPublishAlias : renderDeploy)({
          projectName,
          token,
          env,
          version,
          existing,
          jsonFlag: json,
          noInputFlag: input === false
        })
      })

  const deployCommand = toDeployCommand('deploy')
  const publishCommand = toDeployCommand('publish')

  const promoteCommand = new Command()
    .description(getCommandDescriptor('promote').description)
    .arguments('<project:string>')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .option(
      '--token <token:string>',
      'Personal access token with the read:catalog (or write:catalog) and write:releases scopes. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    // Not `required`: a missing version reaches the recipe.
    .option(
      '--version <version:string>',
      'Version to promote. Required: there is no default. Its stack server must be active.'
    )
    .action(async ({ json, input, token, env, version }, projectName) => {
      const { renderPromote } = await import('@/commands/promote.tsx')
      await renderPromote({
        projectName,
        token,
        env,
        version,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const pushCommand = new Command()
    .description(getCommandDescriptor('push').description)
    .arguments('<project:string>')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .option(
      '--token <token:string>',
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    .option(
      '--project <ref:string>',
      'Hub destination as @account/slug. Defaults to the `project` field in skmtc.config.json.'
    )
    .option('--force', 'Overwrite existing config without the confirmation prompt.')
    .option(
      '--base-files',
      "Also push the app's base files (the hand-authored tree the generated code imports) alongside the config."
    )
    .option(
      '--base-files-only',
      "Push ONLY the app's base files; leave the hub project's skmtc.config.json config untouched. Mutually exclusive with overwriting config."
    )
    .action(
      async (
        { json, input, token, env, project, force, baseFiles, baseFilesOnly },
        projectName
      ) => {
        const { renderPush } = await import('@/commands/push.ts')
        await renderPush({
          projectName,
          token,
          env,
          project,
          force,
          baseFiles,
          baseFilesOnly,
          jsonFlag: json,
          noInputFlag: input === false
        })
      }
    )

  const pullCommand = new Command()
    .description(getCommandDescriptor('pull').description)
    .arguments('<project:string>')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .option(
      '--token <token:string>',
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    .option(
      '--project <ref:string>',
      'Hub destination as @account/slug. Defaults to the `project` field in skmtc.config.json.'
    )
    .option('--force', 'Overwrite the local config without the confirmation prompt.')
    .action(async ({ json, input, token, env, project, force }, projectName) => {
      const { renderPull } = await import('@/commands/pull.ts')
      await renderPull({
        projectName,
        token,
        env,
        project,
        force,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const loginCommand = new Command()
    .description(getCommandDescriptor('login').description)
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .option(
      '--with-token',
      'Read a personal access token from stdin instead of signing in in the browser.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    .action(async ({ json, withToken, env }) => {
      const { renderLogin } = await import('@/commands/login.tsx')
      await renderLogin({
        env,
        withToken,
        jsonFlag: json
      })
    })

  const logoutCommand = new Command()
    .description(getCommandDescriptor('logout').description)
    .option('--json', 'Emit structured JSON output.')
    .action(async ({ json }) => {
      const { renderLogout } = await import('@/commands/logout.ts')
      await renderLogout({ jsonFlag: json })
    })

  const whoamiCommand = new Command()
    .description(getCommandDescriptor('whoami').description)
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .option(
      '--token <token:string>',
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    .action(async ({ json, input, token, env }) => {
      const { renderWhoami } = await import('@/commands/whoami.ts')
      await renderWhoami({ token, env, jsonFlag: json, noInputFlag: input === false })
    })

  const feedbackCommand = new Command()
    .description(getCommandDescriptor('feedback').description)
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .type('feedbackKind', feedbackKind)
    .option('--kind <kind:feedbackKind>', 'problem or feature_request. Required.')
    .option('--summary <text:string>', 'One line, at most 200 characters. Required.')
    .option('--details <text:string>', 'At most 8000 characters. Required.')
    .option('--operation <name:string>', 'The command or operation the feedback is about.')
    .option('--resource <ref:string>', 'The resource it is about, such as @acme/pets.')
    .option('--request-id <id:string>', 'The request id from a failed hub command.')
    .option(
      '--token <token:string>',
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    .action(
      async ({
        json,
        input,
        kind,
        summary,
        details,
        operation,
        resource,
        requestId,
        token,
        env
      }) => {
        const { renderFeedback } = await import('@/commands/feedback.ts')
        await renderFeedback({
          kind,
          summary,
          details,
          operation,
          resource,
          requestId,
          token,
          env,
          jsonFlag: json,
          noInputFlag: input === false
        })
      }
    )

  const doctorCommand = new Command()
    .description(getCommandDescriptor('doctor').description)
    .option('--json', 'Emit structured JSON output.')
    .option(
      '--offline',
      'Skip the registry lookup behind `cli-version-current`, which reports `skipped` instead.'
    )
    .action(async ({ json, offline }) => {
      const { renderDoctor } = await import('@/commands/doctor.ts')
      await renderDoctor({ jsonFlag: json, offlineFlag: offline })
    })

  const agentContextCommand = new Command()
    .description(getCommandDescriptor('agent-context').description)
    .option('--json', 'Emit structured JSON output.')
    .action(async ({ json }) => {
      const { renderAgentContext } = await import('@/commands/agent-context.ts')
      renderAgentContext({ jsonFlag: json })
    })

  const guideCommand = new Command()
    .description(getCommandDescriptor('guide').description)
    .arguments('[topic:string]')
    .option('--json', 'Emit structured JSON output.')
    .action(async ({ json }, topic) => {
      const { renderGuide } = await import('@/commands/guide.ts')
      renderGuide({ topicId: topic, jsonFlag: json })
    })

  const projectCreateCommand = new Command()
    .description(
      'Create a new hub project named <name> from the local setup: stack from deno.json#name, API from skmtc.config.json#api (or register skmtc.config.json#source), config from skmtc.config.json. Create-only — a name clash fails (use `push` to update an existing project).'
    )
    .arguments('<name:string>')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .option(
      '--token <token:string>',
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    .option(
      '--from <project:string>',
      'Local project (.skmtc/<project>) to build from. Defaults to the only project when there is one.'
    )
    .option(
      '--stack-version <version:string>',
      'Pin the stack to an exact stored version. Defaults to `latest`.'
    )
    .option('--visibility <vis:string>', 'Project visibility: public or private (default private).')
    .option(
      '--base-files',
      "Also seed the app's base files (needed for the live preview container)."
    )
    .action(
      async ({ json, input, token, env, from, stackVersion, visibility, baseFiles }, name) => {
        const { renderProjectCreate } = await import('@/commands/project.ts')
        await renderProjectCreate({
          name,
          from,
          token,
          env,
          stackVersion,
          visibility,
          baseFiles,
          jsonFlag: json,
          noInputFlag: input === false
        })
      }
    )

  const projectRmCommand = new Command()
    .description('Delete a hub project named <name>. Deleting needs the admin:resource scope.')
    .arguments('<name:string>')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .option(
      '--token <token:string>',
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    .option(
      '--from <project:string>',
      'Local project whose account scopes a bare <name>. Defaults to the only project.'
    )
    .action(async ({ json, input, token, env, from }, name) => {
      const { renderProjectRm } = await import('@/commands/project.ts')
      await renderProjectRm({
        name,
        from,
        token,
        env,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const projectCommand = new Command()
    .description('Manage a hub project built from the local setup (create / rm).')
    .action(() => {
      console.error('Usage: skmtc project <subcommand>')
      console.error('Subcommands:')
      console.error('  create <name>   Create a new hub project from the local setup.')
      console.error('  rm <name>       Delete a hub project.')
      Deno.exit(2)
    })
    .command('create', projectCreateCommand)
    .command('rm', projectRmCommand)

  const apiPublishCommand = new Command()
    .description(getCommandDescriptor('api publish').description)
    .arguments('[file:string]')
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .option('--api <ref:string>', 'The hub API as @account/slug. Required.')
    .type('visibility', apiVisibility)
    .option(
      '--visibility <visibility:visibility>',
      'public or private. Creates the API when it is missing; without it the API must exist.'
    )
    .option(
      '--origin-url <url:string>',
      'Where these bytes can be fetched. The revisions route records it as the revision source; the create route (--visibility) records it once the hub accepts it.'
    )
    .option(
      '--token <token:string>',
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`, then, in GitHub Actions with `id-token: write`, a linked repository token for the API.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    .action(async ({ json, input, api, visibility, originUrl, token, env }, file) => {
      const { renderApiPublish } = await import('@/commands/api.ts')
      await renderApiPublish({
        file,
        api,
        visibility,
        originUrl,
        token,
        env,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const apiLinkCommand = new Command()
    .description(getCommandDescriptor('api link').description)
    .option('--no-input', NO_INPUT_DESC)
    .option('--json', JSON_DESC)
    .option('--api <ref:string>', 'The hub API as @account/slug. Required.')
    .option(
      '--repo <repo:string>',
      'The GitHub repository as <owner>/<repo>. Defaults to the origin remote.'
    )
    .option(
      '--workflow <path:string>',
      'The workflow file, e.g. .github/workflows/publish.yml. Defaults to the only workflow that publishes.'
    )
    .option(
      '--environment <name:string>',
      'The GitHub environment the workflow job runs in. Unset: any environment.'
    )
    .option(
      '--no-open',
      'Print the page and do not open the browser. --json alone still opens it; an agent passes --no-open.'
    )
    .option(
      '--token <token:string>',
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESC)
    .action(async ({ json, input, api, repo, workflow, environment, open, token, env }) => {
      const { renderApiLink } = await import('@/commands/api.ts')
      await renderApiLink({
        api,
        repo,
        workflow,
        environment,
        open,
        token,
        env,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const apiCommand = new Command()
    .description('Manage hub APIs (publish, link).')
    .action(() => {
      console.error('Usage: skmtc api <subcommand>')
      console.error('Subcommands:')
      console.error('  publish <file> --api @account/slug   Add a document as an API revision.')
      console.error(
        '  link --api @account/slug             Make a link request for a GitHub repository.'
      )
      Deno.exit(2)
    })
    .command('publish', apiPublishCommand)
    .command('link', apiLinkCommand)

  const migrateVariantsCommand = new Command()
    .description(
      "Migrate a project's skmtc.config.json to the variant-aware shape introduced in @skmtc/core@0.5.0. " +
        'Idempotent — safe to re-run.'
    )
    .arguments('<project:string>')
    .option('--json', 'Emit structured JSON output.')
    .action(async ({ json }, projectName) => {
      const { renderMigrateVariants } = await import('@/commands/migrate-variants.ts')
      await renderMigrateVariants({ projectName, jsonFlag: json })
    })

  const migrateConfigCommand = new Command()
    .description(getCommandDescriptor('migrate config').description)
    .arguments('[project:string]')
    .option('--dry-run', 'Report what would change, and write nothing.')
    .option('--force', 'Apply the changes without asking, also in interactive mode.')
    .option('--json', JSON_DESC)
    .option('--no-input', NO_INPUT_DESC)
    .action(async ({ dryRun, force, json, input }, projectName) => {
      const { renderMigrateConfig } = await import('@/commands/migrate-config.ts')
      const result = await renderMigrateConfig({
        projectName,
        dryRun,
        force,
        jsonFlag: json,
        noInputFlag: input === false
      })
      Deno.exit(result.exitCode)
    })

  const migrateCommand = new Command()
    .description(
      'Apply one-shot migrations to a project: `config` (move to skmtc.config.json and ' +
        'settings.parse) and `variants` (wrap operation enrichments + reshape skip/include ' +
        'for the variant axis).'
    )
    .action(() => {
      console.error('Usage: skmtc migrate <subcommand>')
      console.error('Subcommands:')
      console.error('  config [project]     Move to skmtc.config.json and settings.parse.')
      console.error('  variants <project>   Migrate to the variant-aware shape.')
      Deno.exit(2)
    })
    .command('config', migrateConfigCommand)
    .command('variants', migrateVariantsCommand)

  await new Command()
    .description('Generate code from an OpenAPI schema')
    // Root-local (not global) so it never clashes with `deploy
    // --version <v>`. `standalone` means it can't be combined with a
    // subcommand; the action prints the version and exits.
    .option('-v, --version', 'Show the SKMTC CLI version and exit.', {
      standalone: true,
      action: () => {
        console.log(denoJson.version)
        Deno.exit(0)
      }
    })
    .action(async _flags => {
      const { runPrompt } = await import('@/prompt/run-prompt.tsx')
      await runPrompt()
    })
    .command('init', initCommand)
    .command('create', createCommand)
    .command('clone', cloneCommand)
    .command('install', installCommand)
    .command('list', listCommand)
    .command('remove', removeCommand)
    .command('generate', generateCommand)
    .command('bundle', bundleCommand)
    .command('clean', cleanCommand)
    .command('status', statusCommand)
    .command('lint', lintCommand)
    .command('overlay', overlayCommand)
    .command('convert', convertCommand)
    .command('eject', ejectCommand)
    .command('adopt', adoptCommand)
    .command('describe', describeCommand)
    .command('deploy', deployCommand)
    .command('promote', promoteCommand)
    .command('publish', publishCommand)
    .command('push', pushCommand)
    .command('pull', pullCommand)
    .command('project', projectCommand)
    .command('api', apiCommand)
    .command('login', loginCommand)
    .command('logout', logoutCommand)
    .command('whoami', whoamiCommand)
    .command('feedback', feedbackCommand)
    .command('dev', devCommand)
    .command('doctor', doctorCommand)
    .command('agent-context', agentContextCommand)
    .command('guide', guideCommand)
    .command('migrate', migrateCommand)
    .parse(Deno.args)
}

// A malformed environment variable, or a stored sign-in that cannot be
// refreshed, surfaces in whichever command needs it; report it once here, as
// one line, for every entry point.
run().catch(error => {
  if (error instanceof EnvVariableError || error instanceof DeviceLoginError) {
    console.error(error.message)
    Deno.exit(1)
  }
  // Exit 2, as a recipe error: exit 1 already means something else for
  // some commands, such as "dirty" for `status --check`.
  if (error instanceof ProjectLoadError) {
    console.error(error.message)
    Deno.exit(2)
  }
  throw error
})
