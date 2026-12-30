/**
 * Single source of truth for the SKMTC CLI's command surface.
 *
 * Used by:
 *   - `mod.ts`               — for each command that has an entry here,
 *                              takes the description from the schema
 *                              (`install` and the `api` commands are built
 *                              in `commands/install-command.ts` and
 *                              `commands/api-command.ts`). It
 *                              declares the args and options by hand;
 *                              `cli-schema.test.ts` checks that the long
 *                              option names of each command with an entry
 *                              match its entry's flags. `project create`,
 *                              `project rm` and the command groups have
 *                              no entry and are not checked.
 *   - `agent-context-headless.ts` — re-exports {@link COMMAND_DESCRIPTORS}
 *                              so agents can introspect the surface.
 *   - `commands/agent-context.ts` — prints the descriptors as text/JSON.
 *   - `.scripts/build-cli-reference.ts` — writes them to
 *                              `cli/cli-reference.json`. After you change a
 *                              descriptor, run `deno task build-cli-reference`.
 *
 * The handler functions themselves still live in `mod.ts` because
 * each one's `action` signature is typed by the specific arg/flag set
 * Cliffy generated from `.arguments(...)` + `.option(...)`. The schema
 * here covers the *surface* (name, description, args pattern, flags,
 * agent-mode classification); the wiring layer in `mod.ts` does the
 * typed action mapping.
 *
 * Add a new command by appending an entry here AND wiring its action
 * in `mod.ts`. If you forget the latter, the command will appear in
 * `agent-context` but won't actually run — the type system can't catch
 * that today. (Future: declarative handler binding via schema-driven
 * codegen, which would close the gap.)
 */

export type FlagDescriptor = {
  /** Flag name as the user types it, including dashes (e.g. `--json`). */
  flag: string
  description: string
}

export type CommandDescriptor = {
  name: string
  description: string
  /**
   * Positional arg patterns in Cliffy form: `<x>` is required,
   * `[x]` is optional, `[x...]` is a variadic optional.
   *
   * NOTE: this is the raw Cliffy syntax — agents reading
   * `agent-context` interpret these strings as a usage hint, not as
   * a strict schema.
   */
  args: string[]
  flags: FlagDescriptor[]
  /**
   * Whether the command honors agent-mode (TTY-detect + `--json` +
   * `--no-input` + recipe errors):
   *   - `full`      : every facet supported
   *   - `json-only` : structured output without an Ink variant
   *   - `none`      : no `--json` (callable, but its output is not
   *                   structured for agents)
   */
  agentMode: 'full' | 'json-only' | 'none'
}

/**
 * Standard agent-mode flag pair. Reused on every `full`-agentMode
 * command. Exposed in case mod.ts wants to apply it via a shared
 * helper.
 */
export const JSON_DESCRIPTION = 'Emit structured JSON output (implies --no-input).'
export const NO_INPUT_DESCRIPTION = 'Disable interactive prompts; fail on missing args.'
/** The `--env` help of every hub command. */
export const ENV_DESCRIPTION =
  'Hub environment: production, staging or local. Defaults to $SKMTC_ENV, then the environment of the stored login, then production.'

export const AGENT_MODE_FLAGS: FlagDescriptor[] = [
  {
    flag: '--json',
    description: JSON_DESCRIPTION
  },
  {
    flag: '--no-input',
    description: NO_INPUT_DESCRIPTION
  }
]

/**
 * The `--api` help of the `api` commands. The option is hidden: the API
 * comes after `api` instead, and the option stays for scripts that use it.
 */
export const API_OPTION_DESCRIPTION =
  'The hub API as @account/slug, for scripts that pass it as an option. Give it after `api` instead: `skmtc api @account/slug <command>`.'

/** The `--origin-url` help of `api publish`. */
export const ORIGIN_URL_DESCRIPTION =
  'Where the bytes of <file> can be fetched. The revisions route records it as the revision source; the create route, for a new API, records it once the hub accepts it. Not with a URL, which is its own origin.'

/** The `--public` help of `api publish`. */
export const PUBLIC_DESCRIPTION =
  'Create a missing API public, or make an existing API public before the publish.'

/**
 * The `--visibility` help of `api publish`. The option is hidden, and stays
 * for skmtc/publish-action and scripts that use it.
 */
export const VISIBILITY_DESCRIPTION =
  'public or private: the same as --public or --private, for scripts that pass it. Use --public or --private instead.'

/** The `--private` help of `api publish`. */
export const PRIVATE_DESCRIPTION =
  'Create a missing API private, or make an existing API private before the publish. A missing API is private without it too.'

/** The `--no-refetch` help of `api publish`. */
export const NO_REFETCH_DESCRIPTION =
  'With a URL: download it and upload what it holds now, with the URL as its origin. The URL is recorded on the API, and the hub does not refetch it; an API that already follows the URL stops following it. A file is never refetched, so a file with --no-refetch is a usage error.'

/** The flags of `deploy`, and of `publish`, its old name. */
const DEPLOY_FLAGS: FlagDescriptor[] = [
  ...AGENT_MODE_FLAGS,
  {
    flag: '--token <pat>',
    description:
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
  },
  {
    flag: '--env <env>',
    description: ENV_DESCRIPTION
  },
  {
    flag: '--version <semver>',
    description:
      "Version to store and deploy, exactly; refused when already stored. Defaults to the project root deno.json's `version`, or the next patch when that is stored."
  },
  {
    flag: '--existing',
    description:
      'Deploy the version already stored on the hub, without uploading. Use it after a deploy that was not confirmed, or after a fix on the hub.'
  }
]

const PROMOTE_FLAGS: FlagDescriptor[] = [
  ...AGENT_MODE_FLAGS,
  {
    flag: '--token <pat>',
    description:
      'Personal access token with the read:catalog (or write:catalog) and write:releases scopes. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
  },
  {
    flag: '--env <env>',
    description: ENV_DESCRIPTION
  },
  {
    flag: '--version <semver>',
    description:
      'Version to promote. Required: there is no default. Its stack server must be active.'
  }
]

export const COMMAND_DESCRIPTORS: CommandDescriptor[] = [
  {
    name: 'init',
    description: 'Initialize a new project in current directory',
    args: ['[projectName]', '[basePath]'],
    flags: AGENT_MODE_FLAGS,
    agentMode: 'full'
  },
  {
    name: 'install',
    description: 'Install generator',
    args: ['[generators...]', '[project]'],
    flags: AGENT_MODE_FLAGS,
    agentMode: 'full'
  },
  {
    name: 'list',
    description: 'List generators in a project',
    args: ['[project]'],
    flags: AGENT_MODE_FLAGS,
    agentMode: 'full'
  },
  {
    name: 'clone',
    description: 'Copy the source of published generator(s) into a project, to edit it',
    args: ['[project]'],
    flags: [
      ...AGENT_MODE_FLAGS,
      {
        flag: '-g, --generator <id>',
        description: 'Generator id to clone. Repeat for multiple.'
      },
      {
        flag: '--force',
        description:
          'Replace a generator that is already cloned: delete its folder and its edits, and clone the published version again.'
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'remove',
    description: 'Remove generator from a project',
    args: ['[project]', '[generator]'],
    flags: AGENT_MODE_FLAGS,
    agentMode: 'full'
  },
  {
    name: 'bundle',
    description: "Compile a project's local generators into bundle.js",
    args: ['[project]'],
    flags: AGENT_MODE_FLAGS,
    agentMode: 'full'
  },
  {
    name: 'clean',
    description:
      "Delete a project's generated files (and manifest) recorded in the manifest, pruning emptied directories",
    args: ['<project>'],
    flags: [
      { flag: '--json', description: 'Emit structured JSON output.' },
      {
        flag: '--dry-run',
        description: 'List the files and directories that would be deleted without touching disk.'
      },
      {
        flag: '--verbose',
        description: 'List every deleted file and pruned directory in text output.'
      }
    ],
    agentMode: 'json-only'
  },
  {
    name: 'lint',
    description:
      'Check OpenAPI documents (2.0 to 3.2, JSON or YAML) with the rules of Spectral\'s `spectral:oas` ruleset. Takes the arguments and flags of `spectral lint`: files, globs and URLs, and `-` for stdin. With no ruleset file it uses the recommended rules. Exit 1 when a result has the severity of --fail-severity or a higher one, 2 when the lint did not run. Read-only.',
    args: ['[documents...]'],
    flags: [
      {
        flag: '--json',
        description:
          'Print one JSON object: for each document the counts and, for each rule, its first 5 problems. Cannot be used with --format or --output.'
      },
      {
        flag: '--project <project>',
        description: 'Lint the schema source that the project stores.'
      },
      {
        flag: '--ruleset <path>',
        description:
          'A Spectral ruleset file. Defaults to .spectral.yaml, .spectral.yml or .spectral.json in the current folder, then to the recommended rules of spectral:oas.'
      },
      {
        flag: '--format <format>',
        description: 'How to write the results: stylish (the default), json, text or github-actions.'
      },
      { flag: '--output <path>', description: 'Write the results to a file, not to stdout.' },
      {
        flag: '--fail-severity <severity>',
        description:
          'Exit 1 for a result of this severity or a higher one: error (the default), warn, info or hint.'
      },
      {
        flag: '--display-only-failures',
        description: 'Write only the results of the severity of --fail-severity or a higher one.'
      },
      {
        flag: '--stdin-filepath <path>',
        description: 'The path to give the document from stdin. Its $refs are read from there.'
      },
      {
        flag: '--encoding <encoding>',
        description: 'The text encoding of the documents. utf8 by default.'
      },
      {
        flag: '--fail-on-unmatched-globs',
        description: 'Exit 2 when a glob matches no file.'
      },
      {
        flag: '--ignore-unknown-format',
        description: 'Leave out the warning for a document that is not OpenAPI.'
      },
      {
        flag: '--show-documentation-url',
        description: 'Accepted for Spectral. The rules of spectral:oas have no page of their own.'
      },
      {
        flag: '--resolver <path>',
        description: 'Not supported: exits 2. $refs to files are followed without one.'
      },
      { flag: '--verbose', description: 'Name each document on stderr before it is linted.' },
      { flag: '--quiet', description: 'Write the results and nothing else.' }
    ],
    agentMode: 'json-only'
  },
  {
    name: 'overlay',
    description:
      'Apply OpenAPI Overlay documents (1.0, 1.1 or 1.2) to an OpenAPI document (JSON or YAML, a path or a URL) and print the result. Takes --openapi and --overlay as openapi-overlays-js does. With --project and no --overlay it applies the `overlays` of the project config, which gives the document that `generate` reads. Exit 1 with --strict when an overlay or an action fails, 2 for every other failure. Read-only.',
    args: ['[document]'],
    flags: [
      {
        flag: '--json',
        description:
          'Print one JSON object: the report of each overlay, and the document after the overlays. Cannot be used with --format or --output.'
      },
      {
        flag: '--openapi <document>',
        description: 'The OpenAPI document, in place of the [document] argument.'
      },
      {
        flag: '--overlay <overlay>',
        description:
          'An OpenAPI Overlay document: a path or a URL. A relative path starts at the current folder, as for [document]. Can be given more than once. The overlays apply in order.'
      },
      {
        flag: '--project <project>',
        description:
          'Use the schema source that the project stores. With no --overlay, apply the `overlays` of the project config.'
      },
      {
        flag: '--format <format>',
        description: 'How to write the document: yaml or json. Defaults to the format of the document.'
      },
      { flag: '--output <path>', description: 'Write the document to a file, not to stdout.' },
      {
        flag: '--strict',
        description:
          'Exit 1, and write no document, when an overlay or an action fails. With --json, `document` is then null.'
      },
      { flag: '--quiet', description: 'Write the document and nothing else.' }
    ],
    agentMode: 'json-only'
  },
  {
    name: 'convert',
    description:
      'Convert an OpenAPI document (JSON or YAML, a path or a URL) to another version of OpenAPI: 2.0, 3.0, 3.1 or 3.2, up or down. Prints the document, and on stderr a note for each thing that the target version cannot say. Exit 1 with --strict when something was lost, 2 for every other failure. Read-only.',
    args: ['[document]'],
    flags: [
      {
        flag: '--json',
        description:
          'Print one JSON object: the two versions, the notes of the conversion, and the document. Cannot be used with --format or --output.'
      },
      {
        flag: '--to <version>',
        description: 'The version of OpenAPI to convert to: 2.0, 3.0, 3.1 or 3.2. Required.'
      },
      {
        flag: '--project <project>',
        description: 'Use the schema source that the project stores, in place of the [document] argument.'
      },
      {
        flag: '--format <format>',
        description: 'How to write the document: yaml or json. Defaults to the format of the document.'
      },
      { flag: '--output <path>', description: 'Write the document to a file, not to stdout.' },
      {
        flag: '--strict',
        description:
          'Exit 1, and write no document, when the conversion has a warning: something of the document was lost. With --json, `document` is then null.'
      },
      { flag: '--quiet', description: 'Write the document and nothing else.' }
    ],
    agentMode: 'json-only'
  },
  {
    name: 'describe',
    description:
      "Report a project's preview metadata by building and running its bundle without writing to the project: supported subjects (operations / models) per generator, the form-renderable enrichment descriptors, the enrichments of each generator as JSON Schemas, and the schema-derived enrichment defaults.",
    args: ['<project>', '[schema]'],
    flags: [{ flag: '--json', description: 'Emit structured JSON output.' }],
    agentMode: 'json-only'
  },
  {
    name: 'config-schema',
    description:
      "Write the JSON Schema of a project's config to `.settings/config.schema.json`, beside `skmtc.config.json`, and point the config's `$schema` at it. The schema is made from the project's bundle and its API document: it names the generators of the stack, the operations and models of the document, and the enrichments that each generator takes, so an editor completes and checks `settings.enrichments`, `settings.include` and `settings.skip`. The file is written only when it changed. `generate` does the same before each run on the config's own document; use this command after a change to a generator or to the API document, or in CI with --check. Exits 1 when the schema cannot be made.",
    args: ['<project>', '[schema]'],
    flags: [
      {
        flag: '--check',
        description: 'Write nothing. Exit 1 when the schema file is missing or out of date.'
      },
      { flag: '--json', description: 'Emit structured JSON output.' }
    ],
    agentMode: 'json-only'
  },
  {
    name: 'deploy',
    description:
      'Store a new immutable version of this project on skmtc-hub, then deploy it as a stack server and report its status. The stack is the project deno.json#name (@account/slug, the package name; the scope may be an org); versions are addressed by semver. When the deno.json version is already on the hub, the next patch after the newest stored version is deployed; a --version already on the hub stops before any upload (exit 2) unless --existing deploys it as it is. Deploying never moves the production alias. To move it, run `skmtc promote`. Exits 1 when the deploy fails, is refused or is not confirmed; the version stays stored.',
    args: ['<project>'],
    flags: DEPLOY_FLAGS,
    agentMode: 'full'
  },
  {
    name: 'promote',
    description:
      "Point a stack's production alias at the stack server of one deployed version. The stack is the project deno.json#name (@account/slug). --version is required. The command reads the stack server first and promotes it only when its status is active. Every caller of the stack's production server then gets that version; to go back, promote the earlier version. The token needs the read:catalog scope (write:catalog includes it) to read the server and write:releases to promote it, so a token that can deploy cannot always promote; a browser sign-in with `skmtc login` has both. Exits 1 when nothing was promoted, when the promotion is not confirmed, or when the promoted server is no longer active; exits 2 without --version or a token.",
    args: ['<project>'],
    flags: PROMOTE_FLAGS,
    agentMode: 'full'
  },
  {
    name: 'push',
    description:
      'Push this project\'s skmtc.config.json (config + enrichments) to its skmtc-hub project — the destination is the `project: "@account/slug"` field in skmtc.config.json (or --project). Overwrites the hub project\'s config; the project must already exist on the hub.',
    args: ['<project>'],
    flags: [
      ...AGENT_MODE_FLAGS,
      {
        flag: '--token <pat>',
        description:
          'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
      },
      {
        flag: '--env <env>',
        description: ENV_DESCRIPTION
      },
      {
        flag: '--project <ref>',
        description:
          'Hub destination as @account/slug. Defaults to the `project` field in skmtc.config.json.'
      },
      {
        flag: '--force',
        description: 'Overwrite existing config without the confirmation prompt.'
      },
      {
        flag: '--base-files',
        description:
          "Also push the app's base files (the hand-authored tree the generated code imports) to the preview."
      },
      {
        flag: '--base-files-only',
        description:
          "Push ONLY the app's base files to the preview; leave the hub project's skmtc.config.json config untouched (skips the config PUT)."
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'pull',
    description:
      'Pull this project\'s config (enrichments, filters, parse and format settings) from its skmtc-hub project into the local skmtc.config.json — the hub→local counterpart to push. The destination is the `project: "@account/slug"` field in skmtc.config.json (or --project). Replaces the local enrichments/include/skip/parse/format (parse under `system` in a project not yet migrated; parse and format kept when the hub sends none); preserves local basePath/packages/source. The project must already exist on the hub.',
    args: ['<project>'],
    flags: [
      ...AGENT_MODE_FLAGS,
      {
        flag: '--token <pat>',
        description:
          'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
      },
      {
        flag: '--env <env>',
        description: ENV_DESCRIPTION
      },
      {
        flag: '--project <ref>',
        description:
          'Hub destination as @account/slug. Defaults to the `project` field in skmtc.config.json.'
      },
      {
        flag: '--force',
        description: 'Overwrite the local config without the confirmation prompt.'
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'api publish',
    description:
      'Publish an OpenAPI document to skmtc-hub for the API @account/slug, which comes after `api`: `skmtc api @account/slug publish <file|url>`. Needs no Skmtc workspace. A <file>, relative to the current directory, is uploaded as a revision; the hub never fetches it again. An http(s) <url> becomes the live source of the API: the hub fetches it now and checks it again for changes, and it replaces any earlier live source, which keeps its revisions. A failed first fetch of the URL exits 0, because the source is set, and prints the error. A URL needs `skmtc login` or a token with the write:catalog scope. With --no-refetch the CLI downloads the URL and uploads what it holds now, as for a file; the URL is recorded on the API, and the hub does not refetch it. A missing API is created, from the upload or from the URL, private unless --public is passed; the output names it and its visibility. Without a flag an existing API keeps its visibility; --public or --private changes it first (PATCH /v1/apis/{account}/{api}, owner-only), and a refused change stops the command before the publish. `skmtc api @account/slug source` shows the URL the API follows.',
    args: ['[file-or-url]'],
    flags: [
      ...AGENT_MODE_FLAGS,
      {
        flag: '--api <ref>',
        description: API_OPTION_DESCRIPTION
      },
      {
        flag: '--public',
        description: PUBLIC_DESCRIPTION
      },
      {
        flag: '--private',
        description: PRIVATE_DESCRIPTION
      },
      {
        flag: '--visibility <visibility>',
        description: VISIBILITY_DESCRIPTION
      },
      {
        flag: '--origin-url <url>',
        description: ORIGIN_URL_DESCRIPTION
      },
      {
        flag: '--no-refetch',
        description: NO_REFETCH_DESCRIPTION
      },
      {
        flag: '--token <pat>',
        description:
          'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`, then, in GitHub Actions with `id-token: write`, a linked repository token for the API.'
      },
      {
        flag: '--env <env>',
        description: ENV_DESCRIPTION
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'api link',
    description:
      'Make a link request on skmtc-hub for a GitHub repository to publish to the API @account/slug, which comes after `api`: `skmtc api @account/slug link`. Then open the page where an admin checks it and selects Link repository. The repository comes from the origin remote and the workflow from the only file in .github/workflows/ that publishes, unless --repo or --workflow names them. Needs `skmtc login` or a PAT; does not open the browser with --no-open or in CI.',
    args: [],
    flags: [
      ...AGENT_MODE_FLAGS,
      {
        flag: '--api <ref>',
        description: API_OPTION_DESCRIPTION
      },
      {
        flag: '--repo <owner/repo>',
        description: 'The GitHub repository as <owner>/<repo>. Defaults to the origin remote.'
      },
      {
        flag: '--workflow <path>',
        description:
          'The workflow file, e.g. .github/workflows/publish.yml. Defaults to the only workflow that publishes.'
      },
      {
        flag: '--environment <name>',
        description: 'The GitHub environment the workflow job runs in. Unset: any environment.'
      },
      {
        flag: '--no-open',
        description:
          'Print the page and do not open the browser. --json alone still opens it; an agent passes --no-open.'
      },
      {
        flag: '--token <pat>',
        description:
          'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
      },
      {
        flag: '--env <env>',
        description: ENV_DESCRIPTION
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'api source',
    description:
      'Show the live source of the API @account/slug on skmtc-hub, which comes after `api`: `skmtc api @account/slug source`. It shows the URL the hub fetches, when it last checked it and the result. It is read only and needs `skmtc login` or a token with the read:catalog scope, on a public API too; an API with no live source exits 0 and prints the command that sets one, `skmtc api @account/slug publish <url>`.',
    args: [],
    flags: [
      ...AGENT_MODE_FLAGS,
      {
        flag: '--api <ref>',
        description: API_OPTION_DESCRIPTION
      },
      {
        flag: '--token <pat>',
        description:
          'Personal access token with the read:catalog scope. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
      },
      {
        flag: '--env <env>',
        description: ENV_DESCRIPTION
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'login',
    description:
      'Sign in to skmtc-hub in the browser: prints a link and a code to approve, then stores the token. --with-token stores a personal access token from stdin instead. When a token for the environment is already stored, reports the logged-in handle.',
    args: [],
    flags: [
      ...AGENT_MODE_FLAGS,
      {
        flag: '--with-token',
        description: 'Read a personal access token from stdin instead of signing in in the browser.'
      },
      {
        flag: '--operator',
        description:
          'Sign in for operator access (admin:control) alone, for a platform admin. The token is stored next to the login, which stays, and ends after one hour.'
      },
      {
        flag: '--env <env>',
        description: ENV_DESCRIPTION
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'logout',
    description:
      'Sign out of skmtc-hub: revoke a browser sign-in at identity and delete the stored token (~/.skmtc/auth.json). Idempotent.',
    args: [],
    flags: [{ flag: '--json', description: 'Emit structured JSON output.' }],
    agentMode: 'json-only'
  },
  {
    name: 'feedback',
    description:
      'Send a problem or a feature request to the Skmtc team. skmtc-hub files it as a GitHub issue and the command prints its id and URL. Sends the CLI name and version with it. Do not put tokens or personal data in the text.',
    args: [],
    flags: [
      ...AGENT_MODE_FLAGS,
      { flag: '--kind <kind>', description: 'problem or feature_request. Required.' },
      { flag: '--summary <text>', description: 'One line, at most 200 characters. Required.' },
      { flag: '--details <text>', description: 'At most 8000 characters. Required.' },
      {
        flag: '--operation <name>',
        description: 'The command or operation the feedback is about.'
      },
      { flag: '--resource <ref>', description: 'The resource it is about, such as @acme/pets.' },
      { flag: '--request-id <id>', description: 'The request id from a failed hub command.' },
      {
        flag: '--token <pat>',
        description:
          'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
      },
      {
        flag: '--env <env>',
        description: ENV_DESCRIPTION
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'whoami',
    description:
      'Show the skmtc-hub account, environment and API origin that hub commands such as `api publish` would use, and where the token comes from (--token, $SKMTC_HUB_TOKEN or the stored login).',
    args: [],
    flags: [
      ...AGENT_MODE_FLAGS,
      {
        flag: '--token <pat>',
        description:
          'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
      },
      {
        flag: '--env <env>',
        description: ENV_DESCRIPTION
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'generate',
    description: 'Generate artifacts from a schema',
    args: ['<project>', '[schema]'],
    flags: [
      ...AGENT_MODE_FLAGS,
      {
        flag: '-w, --watch',
        description:
          'Generate, then generate again after each change to the project folder, the schema file or an overlay file. Builds the bundle for each run. Cannot be used with --json, --save or --typecheck.'
      },
      {
        flag: '--typecheck',
        description:
          "After generating, run `tsc --noEmit` against the consumer tsconfig and report the diagnostics in this run's files. Exits 1 when there is one."
      },
      {
        flag: '--tsconfig <path>',
        description:
          'The tsconfig for --typecheck. Defaults to the nearest tsconfig.json up from basePath.'
      },
      {
        flag: '--tsc-cmd <cmd>',
        description: 'The tsc command for --typecheck. Defaults to `npx tsc`.'
      },
      {
        flag: '--anchors',
        description:
          'Turn gen-maps (attribution) output on, whatever `settings.anchors.enabled` says.'
      },
      {
        flag: '--no-anchors',
        description:
          'Turn gen-maps (attribution) output off, whatever `settings.anchors.enabled` says.'
      },
      {
        flag: '--save',
        description:
          'Store the [schema] argument as `source` in the project config, so later runs need no schema argument. Stored after a run with no error. Not with --debug.'
      },
      {
        flag: '--count-tokens',
        description:
          'Count the GPT tokens of the generated files: the summary line names them and --json gains stats.tokens.'
      },
      {
        flag: '--overlay <overlay>',
        description:
          'Apply an OpenAPI Overlay document (a path or a URL) to the schema before generation. A relative path starts at the Skmtc root, as for [schema]. Can be given more than once. Used in place of `overlays` in the project config for this run.'
      },
      {
        flag: '--debug',
        description:
          'Run under the V8 inspector in source mode so a debugger can pause on breakpoints in generator code and inspect the live files map at each stop.'
      },
      {
        flag: '--auto',
        description: 'With --debug, run immediately instead of waiting for a debugger to attach.'
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'doctor',
    description: 'Diagnose common SKMTC misconfigurations',
    args: [],
    flags: [
      { flag: '--json', description: 'Emit structured JSON output.' },
      {
        flag: '--offline',
        description:
          'Skip the registry lookup behind `cli-version-current`, which reports `skipped`. Every other check is filesystem-only.'
      }
    ],
    agentMode: 'json-only'
  },
  {
    name: 'agent-context',
    description: 'Print the CLI surface + current SKMTC state for agents',
    args: [],
    flags: [{ flag: '--json', description: 'Emit structured JSON output.' }],
    agentMode: 'json-only'
  },
  {
    name: 'guide',
    description:
      'Print a topic of the guide this CLI carries: the workspace model, the agent contract, the config reference and task recipes. Lists the topics when none is named. Works offline.',
    args: ['[topic]'],
    flags: [{ flag: '--json', description: 'Emit structured JSON output.' }],
    agentMode: 'json-only'
  },
  {
    name: 'migrate config',
    description:
      "Move a project's config to the current names: .settings/client.json becomes .settings/skmtc.config.json, and settings.system becomes settings.parse. Every project under .skmtc/ when no project is named. Idempotent. Exits 1, changing nothing, for a project that has both files.",
    args: ['[project]'],
    flags: [
      ...AGENT_MODE_FLAGS,
      { flag: '--dry-run', description: 'Report what would change, and write nothing.' },
      {
        flag: '--force',
        description: 'Apply the changes without asking, also in interactive mode.'
      }
    ],
    agentMode: 'full'
  },
  {
    name: 'create',
    description: 'Create new generator',
    args: ['<project>', '<generator>', '<type>'],
    flags: [
      {
        flag: '-l, --lang <language>',
        description: 'Target output language for the scaffolded generator. Defaults to typescript.'
      }
    ],
    agentMode: 'none'
  }
]

/**
 * Look up a command's descriptor by name. Used by the Cliffy wiring
 * in `mod.ts` to take the `description` of each command that has an
 * entry here from the schema.
 *
 * Throws when the name isn't in the schema — that's a developer
 * error (typo in `mod.ts`'s `getCommandDescriptor('foo')` call), not
 * a runtime failure mode we should silently degrade through.
 */
export const getCommandDescriptor = (name: string): CommandDescriptor => {
  const found = COMMAND_DESCRIPTORS.find(c => c.name === name)
  if (!found) {
    throw new Error(
      `Unknown command name "${name}" — not in COMMAND_DESCRIPTORS. ` +
        `Add it to cli-schema.ts or check for typos.`
    )
  }
  return found
}

/**
 * Returns the Cliffy-formatted arguments string for a command. Cliffy
 * accepts `'<a> [b]'` etc., so we join the `args` array with spaces.
 */
export const toArgsString = (descriptor: CommandDescriptor): string => descriptor.args.join(' ')
