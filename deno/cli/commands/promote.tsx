import { printJsonResult } from '@/lib/project-config.ts'
import { SkmtcRoot } from '@/lib/skmtc-root.ts'
import { Manager } from '@/lib/manager.ts'
import { render } from 'ink'
import { App } from '@/components/App.tsx'
import type { SkmtcState } from '@/components/SkmtcContext.tsx'
import type { InkRenderFn } from '@/commands/types.ts'
import {
  failWithRecipe,
  type OutputFormat,
  resolveInputMode,
  resolveOutputFormat
} from '@/lib/strict-mode.ts'
import {
  promoteHeadless,
  type PromoteHeadlessResult,
  toPromotedLines,
  toPromoteExitCode
} from '@/lib/promote-headless.ts'
import { resolveHubAuth } from '@/lib/hub-token.ts'
import { type HubEnv, toMissingTokenHint } from '@/lib/hub-env.ts'
import { renderApp } from '@/commands/render-app.tsx'

type RenderPromoteArgs = {
  skmtcRoot?: SkmtcRoot
  projectName: string
  token: string | undefined
  env: HubEnv | undefined
  version: string | undefined
  jsonFlag?: boolean
  noInputFlag?: boolean
  renderFn?: InkRenderFn
  AppComponent?: typeof App
}

const USAGE = 'skmtc promote <project> --version <semver> [--token <pat>] [--env <env>]'
const EXAMPLE = 'skmtc promote my-api --version 3.0.1'

export const renderPromote = async ({
  skmtcRoot: providedSkmtcRoot,
  projectName,
  token,
  env,
  version,
  jsonFlag,
  noInputFlag,
  renderFn = render,
  AppComponent = App
}: RenderPromoteArgs) => {
  const mode = resolveInputMode({ noInputFlag, jsonFlag })

  // Before the token: to resolve it can refresh a stored login, a request.
  if (!version?.trim()) {
    return failWithRecipe({
      command: 'promote',
      arg: '--version',
      usage: USAGE,
      example: EXAMPLE
    })
  }

  if (mode === 'strict') {
    const {
      token: resolvedToken,
      origin,
      env: resolvedEnv
    } = await resolveHubAuth({ tokenFlag: token, envFlag: env })

    if (!resolvedToken) {
      return failWithRecipe({
        command: 'promote',
        arg: '--token',
        usage: USAGE,
        example: EXAMPLE,
        discover: toMissingTokenHint(resolvedEnv)
      })
    }

    const skmtcRoot = providedSkmtcRoot ?? (await SkmtcRoot.open(new Manager()))
    const result = await promoteHeadless({
      skmtcRoot,
      projectName,
      token: resolvedToken,
      origin,
      version,
      envFlag: env
    })
    printPromoteResult(result, { format: resolveOutputFormat({ jsonFlag }), envFlag: env })
    Deno.exit(toPromoteExitCode(result))
  }

  const skmtcRoot = providedSkmtcRoot ?? (await SkmtcRoot.open(new Manager()))

  const initialState: SkmtcState = {
    view: { page: 'promote', projectName, token, env, version },
    skmtcRoot,
    message: null,
    interactive: false,
    shortcuts: [],
    generators: []
  }

  renderApp({ renderFn, AppComponent, initialState })
}

type PrintPromoteResultOptions = {
  format: OutputFormat
  /** The `--env` flag, for the command that the text output suggests. */
  envFlag?: HubEnv
}

export const printPromoteResult = (
  result: PromoteHeadlessResult,
  { format, envFlag }: PrintPromoteResultOptions
): void => {
  if (format === 'json') {
    printJsonResult(result)
    return
  }
  if (result.type === 'failed') {
    console.error(`Promote failed for "${result.projectName}" at ${result.stage}:`)
    console.error(`  ${result.reason}`)
    return
  }
  for (const line of toPromotedLines(result, envFlag)) console.log(line)
}
