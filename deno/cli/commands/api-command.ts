import { Command, EnumType } from '@cliffy/command'
import { HUB_ENVS, type HubEnv } from '@/lib/hub-env.ts'
import { API_VISIBILITIES, type ApiVisibility, isPublishUrl } from '@/lib/api-publish-headless.ts'
import { failWithInvalidArg } from '@/lib/strict-mode.ts'
import { API_REF_PLACEHOLDER } from '@/lib/api-ref-arguments.ts'
import {
  API_OPTION_DESCRIPTION,
  ENV_DESCRIPTION,
  getCommandDescriptor,
  JSON_DESCRIPTION,
  NO_INPUT_DESCRIPTION,
  NO_REFETCH_DESCRIPTION,
  ORIGIN_URL_DESCRIPTION,
  PRIVATE_DESCRIPTION,
  PUBLIC_DESCRIPTION,
  VISIBILITY_DESCRIPTION
} from '@/lib/cli-schema.ts'

type AgentFlags = { jsonFlag?: boolean; noInputFlag?: boolean }

type HubFlags = AgentFlags & {
  api: string | undefined
  token: string | undefined
  env: HubEnv | undefined
}

export type ApiActions = {
  publish: (
    args: HubFlags & {
      /** A file, or an `http:` or `https:` URL. */
      input: string | undefined
      visibility: ApiVisibility | undefined
      originUrl: string | undefined
      /** `false` with `--no-refetch`. */
      refetch: boolean
    }
  ) => Promise<void>
  link: (
    args: HubFlags & {
      repo: string | undefined
      workflow: string | undefined
      environment: string | undefined
      /** `false` with `--no-open`. */
      open: boolean
    }
  ) => Promise<void>
  source: (args: HubFlags) => Promise<void>
}

const renderApiActions: ApiActions = {
  publish: async args => {
    const { renderApiPublish } = await import('@/commands/api.ts')
    await renderApiPublish(args)
  },
  link: async args => {
    const { renderApiLink } = await import('@/commands/api.ts')
    await renderApiLink(args)
  },
  source: async args => {
    const { renderApiSource } = await import('@/commands/api.ts')
    await renderApiSource(args)
  }
}

/**
 * `source <url>` and `source set <url>`: `publish <url>`, which follows the
 * URL. An argument that is not a URL fails: these forms never upload a file.
 */
const publishUrl = async (
  publish: ApiActions['publish'],
  { url, ...flags }: HubFlags & { url: string | undefined }
): Promise<void> => {
  if (url !== undefined && !isPublishUrl(url)) {
    return failWithInvalidArg({
      message: `"${url}" is not an http(s) URL. To upload a file, use publish <file>`,
      usage: `skmtc api ${API_REF_PLACEHOLDER} publish <url>`,
      example: 'skmtc api @acme/pets publish https://petstore.example.com/openapi.json'
    })
  }
  await publish({
    ...flags,
    input: url,
    visibility: undefined,
    originUrl: undefined,
    refetch: true
  })
}

/**
 * A subcommand of `api`. Its help shows the API ref before the command
 * name, `skmtc api <@account/slug> publish`, where `toApiRefArguments`
 * reads it.
 */
class ApiRefCommand extends Command {
  override getPath(name?: string): string {
    const path = super.getPath(name)
    const end = path.lastIndexOf(' ')

    return `${path.slice(0, end)} ${API_REF_PLACEHOLDER}${path.slice(end)}`
  }
}

/**
 * The `skmtc api` Cliffy command. `mod.ts` moves a ref given after `api` to
 * `--api` before it parses. Tests pass their own `actions`.
 */
export const toApiCommand = (actions: ApiActions = renderApiActions) => {
  const hubEnv = new EnumType(HUB_ENVS)
  const apiVisibility = new EnumType(API_VISIBILITIES)

  const apiPublishCommand = new ApiRefCommand()
    .description(getCommandDescriptor('api publish').description)
    .arguments('[file-or-url:string]')
    .option('--no-input', NO_INPUT_DESCRIPTION)
    .option('--json', JSON_DESCRIPTION)
    .option('--api <ref:string>', API_OPTION_DESCRIPTION, { hidden: true })
    .option('--public', PUBLIC_DESCRIPTION)
    .option('--private', PRIVATE_DESCRIPTION)
    .type('visibility', apiVisibility)
    // An older form, hidden and kept for skmtc/publish-action and existing
    // CI: `--visibility public` is `--public`.
    .option('--visibility <visibility:visibility>', VISIBILITY_DESCRIPTION, { hidden: true })
    .option('--origin-url <url:string>', ORIGIN_URL_DESCRIPTION)
    .option('--no-refetch', NO_REFETCH_DESCRIPTION)
    .option(
      '--token <token:string>',
      'Personal access token. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`, then, in GitHub Actions with `id-token: write`, a linked repository token for the API.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESCRIPTION)
    .action(async (options, fileOrUrl) => {
      const { json, input, api, visibility, originUrl, refetch, token, env } = options
      // `--visibility` is the hidden older form of the two flags.
      const flagged = { public: options.public === true, private: options.private === true }
      const chosen = API_VISIBILITIES.filter(each => flagged[each] || each === visibility)
      if (chosen.length > 1) {
        const passed = [
          ...(flagged.public ? ['--public'] : []),
          ...(flagged.private ? ['--private'] : []),
          ...(visibility ? [`--visibility ${visibility}`] : [])
        ]
        return failWithInvalidArg({
          message: `${passed.join(' and ')} name different visibilities: pass --public or --private, not both`,
          usage: `skmtc api ${API_REF_PLACEHOLDER} publish <file|url> [--public|--private]`,
          example: 'skmtc api @acme/pets publish openapi.yaml --public'
        })
      }
      await actions.publish({
        input: fileOrUrl,
        api,
        visibility: chosen[0],
        originUrl,
        refetch,
        token,
        env,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  const apiLinkCommand = new ApiRefCommand()
    .description(getCommandDescriptor('api link').description)
    .option('--no-input', NO_INPUT_DESCRIPTION)
    .option('--json', JSON_DESCRIPTION)
    .option('--api <ref:string>', API_OPTION_DESCRIPTION, { hidden: true })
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
    .option('--env <env:hubEnv>', ENV_DESCRIPTION)
    .action(async ({ json, input, api, repo, workflow, environment, open, token, env }) => {
      await actions.link({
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

  // An older form, hidden and kept for scripts that run
  // `skmtc api source set <url> --api @account/slug`.
  const apiSourceSetCommand = new Command()
    .description(`The same as \`skmtc api ${API_REF_PLACEHOLDER} publish <url>\`.`)
    .hidden()
    .arguments('[url:string]')
    .option('--no-input', NO_INPUT_DESCRIPTION)
    .option('--json', JSON_DESCRIPTION)
    .option('--api <ref:string>', API_OPTION_DESCRIPTION, { hidden: true })
    .option(
      '--token <token:string>',
      'Personal access token with the write:catalog scope. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESCRIPTION)
    .action(async ({ json, input, api, token, env }, url) => {
      await publishUrl(actions.publish, {
        url,
        api,
        token,
        env,
        jsonFlag: json,
        noInputFlag: input === false
      })
    })

  // `source <url>` is a hidden form of `publish <url>`: the usage line
  // names no <url>, and the help no longer describes it.
  const apiSourceCommand = new ApiRefCommand()
    .description(getCommandDescriptor('api source').description)
    .arguments('[url:string]')
    .usage('[options]')
    .option('--no-input', NO_INPUT_DESCRIPTION)
    .option('--json', JSON_DESCRIPTION)
    .option('--api <ref:string>', API_OPTION_DESCRIPTION, { hidden: true })
    .option(
      '--token <token:string>',
      'Personal access token with the read:catalog scope. Defaults to $SKMTC_HUB_TOKEN, then the token stored by `skmtc login`.'
    )
    .type('hubEnv', hubEnv)
    .option('--env <env:hubEnv>', ENV_DESCRIPTION)
    .action(async ({ json, input, api, token, env }, url) => {
      const flags = { api, token, env, jsonFlag: json, noInputFlag: input === false }
      await (url === undefined
        ? actions.source(flags)
        : publishUrl(actions.publish, { ...flags, url }))
    })
    .command('set', apiSourceSetCommand)

  return new Command()
    .description('Manage hub APIs (publish, link, source).')
    .usage(`${API_REF_PLACEHOLDER} <command>`)
    .action(() => {
      console.error(`Usage: skmtc api ${API_REF_PLACEHOLDER} <command>`)
      console.error('Commands:')
      console.error('  publish <file>   Add a document as an API revision.')
      console.error('  publish <url>    Make <url> the URL the API follows.')
      console.error('  link             Make a link request for a GitHub repository.')
      console.error('  source           Show the URL the API follows.')
      console.error('Example: skmtc api @acme/pets publish openapi.yaml')
      Deno.exit(2)
    })
    .command('publish', apiPublishCommand)
    .command('link', apiLinkCommand)
    .command('source', apiSourceCommand)
}
