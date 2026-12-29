import { useSkmtc } from '@/components/SkmtcContext.tsx'
import { tasksToState, useTask } from '@/components/TaskContext.tsx'
import { useGetGenerators } from '@/components/useGetGenerators.ts'
import { useEffect } from 'react'
import { Project } from '@/lib/project.ts'
import { TaskBox } from '@/components/TaskBox.tsx'
import { Spinner } from '@/components/Spinner.tsx'
import invariant from 'tiny-invariant'
import { isAliasRoot, toAliasMismatchText } from '@/lib/alias-root.ts'
import { isStackError, toCompletedStackLines } from '@/lib/complete-stack.ts'
import { CoreConflictError } from '@/lib/stack-core.ts'
import { toAncestorRootText, toRootLocation } from '@/lib/to-root-path.ts'

export const CreateProjectTask = () => {
  const { state, dispatchMessage } = useSkmtc()
  const { state: taskState, dispatch: taskDispatch, leave } = useTask()
  const availableGenerators = useGetGenerators()

  useEffect(() => {
    if (!availableGenerators) {
      return
    }

    const { skmtcRoot } = state

    const {
      'project-name': projectName,
      generators,
      'base-path': basePath
    } = tasksToState(taskState.tasks)

    invariant(projectName, 'Project name is required')
    invariant(basePath, 'Base path is required')

    Project.create({
      skmtcRoot,
      name: projectName,
      basePath,
      generators,
      availableGenerators
    })
      .then(({ project, added, stillSkipped }) => {
        const aliasRoot = state.view.page === 'create-project' ? state.view.aliasRoot : undefined

        // Generated files import each other through `@/`, so a basePath that
        // is another folder gets the warning that `init --no-input` prints.
        const aliasLines =
          aliasRoot === undefined || isAliasRoot(basePath, aliasRoot)
            ? []
            : [toAliasMismatchText({ aliasRoot, basePath, projectName: project.name })]

        dispatchMessage({
          success: `Project "${project.name}" created at ${project.toPath()}`,
          sub: [
            ...toCompletedStackLines({ added, stillSkipped, projectName: project.name }),
            ...aliasLines,
            toAncestorRootText(toRootLocation())
          ]
            .filter(line => line !== undefined)
            .join('\n  ')
        })

        taskDispatch({
          type: 'set-task-state',
          payload: { taskKey: 'create-project', state: project }
        })

        leave({
          state: tasksToState(
            taskState.tasks.map(task => {
              // Append new project since it will not be in state yet
              // TODO: find a better way to do this
              return task.taskKey === 'create-project' ? { ...task, state: project } : task
            })
          )
        })
      })
      .catch(error => {
        if (isStackError(error) || error instanceof CoreConflictError) {
          dispatchMessage({ error: error.message })
        } else {
          console.error(error)
          dispatchMessage({ error: 'Failed to create project' })
        }

        taskDispatch({
          type: 'set-task-state',
          payload: { taskKey: 'create-project', state: null }
        })
        leave({ state: tasksToState(taskState.tasks) })
      })
  }, [state.view, availableGenerators])

  return (
    <TaskBox active>
      <Spinner label="Creating project..." />
    </TaskBox>
  )
}
