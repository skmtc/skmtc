import process from 'node:process'
import { useEffect, useRef, useState } from 'react'
import { Box, Text } from 'ink'
import { Spinner } from '@/components/Spinner.tsx'
import { TaskBox } from '@/components/TaskBox.tsx'
import type { ViewStatePromote } from '@/components/SkmtcContext.tsx'
import { useSkmtc } from '@/components/SkmtcContext.tsx'
import {
  promoteHeadless,
  type PromoteHeadlessResult,
  toPromotedLines,
  toPromoteExitCode,
  toPromoteResultLines
} from '@/lib/promote-headless.ts'
import { errorMessage } from '@/lib/api-publish-headless.ts'
import { resolveHubAuth } from '@/lib/hub-token.ts'
import { toMissingTokenHint } from '@/lib/hub-env.ts'

type PromoteViewProps = {
  view: ViewStatePromote
  /** Runs the promotion; a seam for tests. */
  runPromote?: typeof promoteHeadless
}

type FinalStage =
  | { type: 'done'; result: PromoteHeadlessResult }
  | { type: 'error'; message: string }

type Stage = { type: 'running' } | FinalStage

/**
 * Interactive Ink path for `skmtc promote`: the same run and the same lines
 * as the text output. Only the command opens it, so it always exits.
 */
export const PromoteView = ({ view, runPromote = promoteHeadless }: PromoteViewProps) => {
  const { state, exit } = useSkmtc()
  const [stage, setStage] = useState<Stage>({ type: 'running' })
  // The final stage, until it is rendered or printed.
  const unshown = useRef<FinalStage | null>(null)

  useEffect(() => {
    const cancel = new AbortController()

    // After Ctrl-C, Ink is unmounted and shows nothing more.
    const printUnshown = () => {
      const finalStage = unshown.current
      unshown.current = null
      if (finalStage === null) return
      const lines =
        finalStage.type === 'done'
          ? toPromoteResultLines(finalStage.result, view.env)
          : [finalStage.message]
      for (const line of lines) console.error(line)
    }

    const finish = (finalStage: FinalStage, exitCode: number) => {
      // Ink's `signal-exit` resets a code that `Deno.exitCode` sets.
      process.exitCode = exitCode
      unshown.current = finalStage
      if (cancel.signal.aborted) printUnshown()
      else setStage(finalStage)
    }

    const run = async () => {
      const { token, origin, env } = await resolveHubAuth({
        tokenFlag: view.token,
        envFlag: view.env
      })

      if (!token) {
        finish({ type: 'error', message: toMissingTokenHint(env) }, 2)
        return
      }

      const result = await runPromote({
        skmtcRoot: state.skmtcRoot,
        projectName: view.projectName,
        token,
        origin,
        version: view.version,
        envFlag: view.env,
        cancelSignal: cancel.signal
      })
      finish({ type: 'done', result }, toPromoteExitCode(result))
    }

    // Thrown inside an effect, an error would stop the Ink app rather than
    // reach the handler in `mod.ts`, so every failure is shown here.
    run().catch((error: unknown) => {
      finish({ type: 'error', message: errorMessage(error) }, 1)
    })

    // Ctrl-C unmounts the view, also between `setStage` and its render.
    return () => {
      cancel.abort()
      printUnshown()
    }
  }, [])

  // `exit` unmounts at once, so it waits until the final stage is rendered.
  useEffect(() => {
    if (stage.type === 'running') return
    unshown.current = null
    exit()
  }, [stage])

  switch (stage.type) {
    case 'running':
      return (
        <TaskBox active>
          <Spinner label={`Promoting ${view.projectName}@${view.version}...`} />
        </TaskBox>
      )
    case 'error':
      return <Text color="red">{stage.message}</Text>
    case 'done': {
      const { result } = stage
      if (result.type === 'failed') {
        return (
          <Box flexDirection="column">
            <Text color="red">
              ✗ Promote failed for {result.projectName} at {result.stage}
            </Text>
            <Text>{result.reason}</Text>
          </Box>
        )
      }
      const leadColor = result.type === 'promoted' ? 'green' : 'red'
      return (
        <Box flexDirection="column">
          {toPromotedLines(result, view.env).map((line, index) => (
            <Text key={index} color={index === 0 ? leadColor : undefined}>
              {line}
            </Text>
          ))}
        </Box>
      )
    }
  }
}
