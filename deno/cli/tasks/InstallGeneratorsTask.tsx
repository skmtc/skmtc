import { useSkmtc } from '@/components/SkmtcContext.tsx'
import { tasksToState, useTask } from '@/components/TaskContext.tsx'
import { Spinner } from '@/components/Spinner.tsx'
import invariant from 'tiny-invariant'
import { useEffect } from 'react'
import { isStackError, toCompletedStackLines } from '@/lib/complete-stack.ts'
import { toJsrModuleName } from '@/lib/install-headless.ts'
import { CoreConflictError } from '@/lib/stack-core.ts'

export const InstallGeneratorsTask = () => {
  const { state, dispatchMessage } = useSkmtc()

  const { state: taskState, dispatch: taskDispatch, leave } = useTask()

  const { 'select-project-task': project, generators } = tasksToState(taskState.tasks)

  invariant(project, 'Project is required')
  invariant(generators, 'Generators are required')

  useEffect(() => {
    const run = async () => {
      // One call, so a generator in the list is not added as one that
      // another needs.
      await project
        .installGenerators({
          moduleNames: generators.map(toJsrModuleName),
          build: () => Promise.resolve()
        })
        .then(({ added, stillSkipped }) => {
          dispatchMessage({
            success: `Installed ${generators.join(', ')} in "${project.name}"`,
            sub: toCompletedStackLines({ added, stillSkipped, projectName: project.name }).join(
              '\n  '
            )
          })

          taskDispatch({
            type: 'set-task-state',
            payload: { taskKey: 'install-generators-task', state: true }
          })

          leave({ state: tasksToState(taskState.tasks) })
        })
        .catch(error => {
          if (isStackError(error) || error instanceof CoreConflictError) {
            dispatchMessage({ error: error.message })
          } else {
            console.error(error)
            dispatchMessage({ error: `Failed to install generator(s)` })
          }

          taskDispatch({
            type: 'set-task-state',
            payload: { taskKey: 'install-generators-task', state: false }
          })

          leave({ state: tasksToState(taskState.tasks) })
        })
    }

    run()
  }, [state.view])

  return <Spinner label="Installing generators..." />
}
