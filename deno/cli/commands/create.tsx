import { syncConfigSchemaAfterScaffold, toConfigSchemaLines } from '@/lib/config-schema.ts'
import { SkmtcRoot } from '@/lib/skmtc-root.ts'
import { Manager } from '@/lib/manager.ts'
import { render } from 'ink'
import { App } from '@/components/App.tsx'
import type { SkmtcState } from '../components/SkmtcContext.tsx'
import type { InkRenderFn } from '@/commands/types.ts'
import { resolveInputMode } from '@/lib/strict-mode.ts'
import { renderApp } from '@/commands/render-app.tsx'
import { toScaffoldCoreRange } from '@/lib/generator.ts'
import { CoreConflictError } from '@/lib/stack-core.ts'

export const description = 'Create new generator'

type RenderCreateArgs = {
  skmtcRoot?: SkmtcRoot
  projectName: string
  generator: string
  type: 'operation' | 'model'
  language?: 'typescript' | 'kotlin'
  // Optional dependencies for testing
  syncConfigSchemaFn?: typeof syncConfigSchemaAfterScaffold
  renderFn?: InkRenderFn
  AppComponent?: typeof App
}

export const renderCreate = async ({
  skmtcRoot: providedSkmtcRoot,
  projectName,
  generator,
  type,
  language,
  renderFn = render,
  AppComponent = App,
  syncConfigSchemaFn = syncConfigSchemaAfterScaffold
}: RenderCreateArgs) => {
  // Instantiate Manager and SkmtcRoot if not provided (for testing)
  const skmtcRoot = providedSkmtcRoot ?? (await SkmtcRoot.open(new Manager()))

  // Every argument is already on the command line, so a non-TTY caller
  // (agents, CI) gets a headless scaffold instead of the Ink prompts.
  if (resolveInputMode() === 'strict') {
    const project = skmtcRoot.findProject(projectName)

    try {
      await project.addGenerator({ moduleName: generator, type, language })
    } catch (error) {
      if (error instanceof CoreConflictError) {
        console.error(
          `Error: @skmtc/core conflict\n\n${error.message}\n\n` +
            `skmtc create writes a generator for @skmtc/core ${toScaffoldCoreRange()}, the core of this CLI. ` +
            `No file was written.\n`
        )
        Deno.exit(2)
      }
      throw error
    }

    console.log(`"${generator}" (${type}, ${language ?? 'typescript'}) generator added to ${projectName}`)

    const configSchema = await syncConfigSchemaFn({ project })
    toConfigSchemaLines(configSchema).forEach(line => console.log(line))

    Deno.exit(0)
  }

  const initialState: SkmtcState = {
    view: {
      page: 'create-generator',
      projectName,
      generatorName: generator,
      generatorType: type,
      language
    },
    skmtcRoot,
    message: null,
    interactive: false,
    shortcuts: [],
    generators: []
  }

  renderApp({ renderFn, AppComponent, initialState })
}
