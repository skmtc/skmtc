import { useSkmtc } from '@/components/SkmtcContext.tsx'
import type { Project } from '@/lib/project.ts'
import { useEffect, useState } from 'react'
import { toGenerateMessage } from '@/commands/generate.tsx'
import { generate } from '@/lib/generate.ts'
import chokidar, { type FSWatcher } from 'chokidar'
import { SchemaFile, toSchemaSource } from '@/lib/schema-file.ts'
import { useMemo } from 'react'
import invariant from 'tiny-invariant'
import { TaskProvider, tasksToState, useTask } from './TaskContext.tsx'
import { TaskListView } from './TaskListView.tsx'
import { WatchModeTask } from '@/tasks/WatchModeTask.tsx'
import { Spinner } from '@/components/Spinner.tsx'
import { useShortcut } from './useShortcut.tsx'
import { TaskBox } from './TaskBox.tsx'
import { BasePathTask } from '@/tasks/BasePathTask.tsx'
import { isHttp } from '@/lib/is-http.ts'
import { existsSync } from '@std/fs/exists'
import { GenerateBundleTask } from '@/tasks/GenerateBundleTask.tsx'
import { SchemaLocationTask } from '@/tasks/SchemaLocationTask.tsx'
import {
  toOverlayWatchPaths,
  toRunOverlays,
  toSchemaContents,
  withOverlays
} from '@/lib/to-schema-contents.ts'
import { join } from '@std/path/join'
import { GenerateWorkerTask } from '../tasks/GenerateWorkerTask.tsx'

type GenerateProps = {
  project: Project
  schemaSourceString: string | undefined
  watchMode: boolean | undefined
  countTokens?: boolean
  /** `--overlay`: the overlays for this run, in place of `overlays` in the project config. */
  overlays?: string[]
}

export const GenerateView = ({
  project,
  schemaSourceString,
  watchMode,
  countTokens,
  overlays: overlayFlags
}: GenerateProps) => {
  const overlays = useMemo(
    () => toRunOverlays({ flags: overlayFlags, config: project.clientJson?.overlays }),
    [overlayFlags, project]
  )

  const { dispatch, state } = useSkmtc()

  const basePath = useMemo(() => {
    return project.clientJson?.contents?.settings.basePath
  }, [])

  const includeSchemaTask = useMemo(() => {
    return typeof schemaSourceString !== 'string' && !project.clientJson?.contents?.source
  }, [])

  // The on-disk path, the same value `project.createWorker()` returns.
  const workerPath = useMemo(() => join(project.toPath(), 'worker.ts'), [])

  const includeGenerateWorkerTask = useMemo(() => !existsSync(workerPath), [])

  const includeWatchTask = useMemo(() => {
    if (isHttp(schemaSourceString)) {
      return false
    }

    return typeof watchMode !== 'boolean'
  }, [])

  const watchModeState = useMemo(() => {
    return isHttp(schemaSourceString) ? false : watchMode
  }, [])

  return (
    <TaskProvider
      tasks={[
        {
          taskKey: 'base-path',
          include: typeof basePath !== 'string',
          state: basePath,
          render: () => <BasePathTask />
        },
        {
          taskKey: 'schema-location-task',
          include: includeSchemaTask,
          state: schemaSourceString ?? project.clientJson?.contents?.source,
          render: () => <SchemaLocationTask project={project} />
        },
        {
          taskKey: 'generate-worker-task',
          include: includeGenerateWorkerTask,
          state: includeGenerateWorkerTask ? undefined : workerPath,
          render: () => <GenerateWorkerTask project={project} />
        },
        {
          taskKey: 'generate-bundle-task',
          include: true,
          state: undefined,
          render: () => <GenerateBundleTask project={project} />
        },
        {
          taskKey: 'watch-mode-task',
          include: includeWatchTask,
          state: watchModeState,
          render: () => <WatchModeTask />
        },
        {
          taskKey: 'generate-view-content-task',
          include: true,
          state: undefined,
          render: () => (
            <GenerateTask project={project} countTokens={countTokens} overlays={overlays} />
          )
        }
      ]}
      leave={() => {
        if (state.interactive) {
          dispatch({ type: 'set-view', payload: { page: 'project', projectName: project.name } })
        } else {
          dispatch({ type: 'set-view', payload: { page: 'exit' } })
        }
      }}
    >
      <TaskListView />
    </TaskProvider>
  )
}

type GenerateTaskProps = {
  project: Project
  countTokens?: boolean
  /** The overlays of the run: see `toRunOverlays`. */
  overlays: string[]
}

const GenerateTask = ({ project, countTokens, overlays }: GenerateTaskProps) => {
  const { state: taskState } = useTask()

  const {
    'base-path': basePath,
    'schema-location-task': schemaLocation,
    'watch-mode-task': watchMode,
    'generate-bundle-task': bundlePath
  } = tasksToState(taskState.tasks)

  invariant(basePath, 'Base path is required')
  invariant(schemaLocation, 'Schema location is required')
  invariant(typeof watchMode === 'boolean', 'Watch mode is required')
  invariant(bundlePath, 'Bundle path is required')

  return watchMode ? (
    <WatchGenerateTask
      project={project}
      bundlePath={bundlePath}
      schemaSourceString={schemaLocation}
      countTokens={countTokens}
      overlays={overlays}
    />
  ) : (
    <RunGenerateTask
      project={project}
      bundlePath={bundlePath}
      schemaSourceString={schemaLocation}
      countTokens={countTokens}
      overlays={overlays}
    />
  )
}

type RunGenerateProps = {
  project: Project
  bundlePath: string
  schemaSourceString: string
  countTokens?: boolean
  /** The overlays of the run: see `toRunOverlays`. */
  overlays: string[]
}

const RunGenerateTask = ({
  project,
  bundlePath,
  schemaSourceString,
  countTokens,
  overlays
}: RunGenerateProps) => {
  const { state, dispatchMessage } = useSkmtc()
  const { state: taskState, leave } = useTask()

  useShortcut({
    key: 'esc',
    name: project.name,
    action: (input, key) => {
      if (key.escape) {
        leave({ state: tasksToState(taskState.tasks) })
      }
    }
  })

  useEffect(() => {
    toSchemaContents(schemaSourceString, { overlays }).then(
      schemaContents =>
        generate({
          project,
          bundlePath,
          skmtcRoot: state.skmtcRoot,
          schemaContents: schemaContents.contents,
          fileType: schemaContents.fileType,
          clientSettings: project.clientJson?.contents?.settings,
          countTokens
        })
          .then(stats => {
            dispatchMessage(toGenerateMessage(stats))

            leave({ state: tasksToState(taskState.tasks) })
          })
          .catch(error => {
            console.error(error)

            leave({ state: tasksToState(taskState.tasks) })
          }),
      error => {
        // A schema that cannot be read is reported by its message, without a stack.
        console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)

        leave({ state: tasksToState(taskState.tasks) })
      }
    )
  }, [])

  return (
    <TaskBox active>
      <Spinner label="Generating..." />
    </TaskBox>
  )
}

type Activity = 'watching' | 'generating'

type WatchGenerateProps = {
  project: Project
  bundlePath: string
  schemaSourceString: string
  countTokens?: boolean
  /** The overlays of the run: see `toRunOverlays`. */
  overlays: string[]
}

const WatchGenerateTask = ({
  project,
  bundlePath,
  schemaSourceString,
  countTokens,
  overlays
}: WatchGenerateProps) => {
  const { state, dispatchMessage } = useSkmtc()
  const { state: taskState, leave } = useTask()
  const [watcher, setWatcher] = useState<FSWatcher>()
  const [activity, setActivity] = useState<Activity>('watching')

  useShortcut({
    key: 'esc',
    name: project.name,
    action: async (input, key) => {
      if (key.escape) {
        await watcher?.close()

        leave({ state: tasksToState(taskState.tasks) })
      }
    }
  })

  useEffect(() => {
    // A change to an overlay file also starts a run.
    setWatcher(chokidar.watch([schemaSourceString, ...toOverlayWatchPaths(overlays)]))

    return () => {
      setWatcher(undefined)
    }
  }, [schemaSourceString, overlays])

  useEffect(() => {
    if (activity === 'watching') {
      return
    }

    const fail = () => {
      dispatchMessage({ error: 'Failed to generate' })

      leave({ state: tasksToState(taskState.tasks) })
    }

    SchemaFile.getFromSource(toSchemaSource(schemaSourceString))
      .then(schema => withOverlays(schema, overlays))
      .then(
      ({ contents, fileType }) =>
        generate({
          project,
          bundlePath,
          skmtcRoot: state.skmtcRoot,
          schemaContents: contents,
          fileType,
          clientSettings: project.clientJson?.contents?.settings,
          countTokens
        })
          .then(stats => {
            dispatchMessage(toGenerateMessage(stats))

            setActivity('watching')
          })
          .catch(error => {
            console.error(error)

            fail()
          }),
      error => {
        // A schema that cannot be read is reported by its message, without a stack.
        console.error(`Error: ${error instanceof Error ? error.message : String(error)}`)

        fail()
      }
    )
  }, [watcher, activity])

  useEffect(() => {
    watcher?.on('change', () => {
      if (activity !== 'generating') {
        setActivity('generating')
      }
    })
  }, [watcher, activity])

  return (
    <TaskBox active>
      <Spinner label={activity === 'generating' ? 'Generating...' : 'Watching...'} />
    </TaskBox>
  )
}
