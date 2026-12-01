import { useEffect, useState } from 'react'
import { Box, Text } from 'ink'
import { Spinner } from '@/components/Spinner.tsx'
import { TaskBox } from '@/components/TaskBox.tsx'
import type { ViewStatePromote } from '@/components/SkmtcContext.tsx'
import { useSkmtc } from '@/components/SkmtcContext.tsx'
import {
  promoteHeadless,
  type PromoteHeadlessResult,
  toPromotedLines,
  toPromoteExitCode
} from '@/lib/promote-headless.ts'
import { resolveHubAuth } from '@/lib/hub-token.ts'
import { toMissingTokenHint } from '@/lib/hub-env.ts'

type PromoteViewProps = {
  view: ViewStatePromote
  /** Runs the promotion; a seam for tests. */
  runPromote?: typeof promoteHeadless
}

type Stage =
  | { type: 'running' }
  | { type: 'done'; result: PromoteHeadlessResult }
  | { type: 'error'; message: string }

/**
 * Interactive Ink path for `skmtc promote`: the same run and the same lines
 * as the text output. Only the command opens it, so it always exits.
 */
export const PromoteView = ({ view, runPromote = promoteHeadless }: PromoteViewProps) => {
  const { state, exit } = useSkmtc()
  const [stage, setStage] = useState<Stage>({ type: 'running' })

  useEffect(() => {
    const run = async () => {
      const { token, origin, env } = await resolveHubAuth({
        tokenFlag: view.token,
        envFlag: view.env
      })

      if (!token) {
        setStage({ type: 'error', message: toMissingTokenHint(env) })
        Deno.exitCode = 2
        return
      }

      const result = await runPromote({
        skmtcRoot: state.skmtcRoot,
        projectName: view.projectName,
        token,
        origin,
        version: view.version,
        envFlag: view.env
      })
      setStage({ type: 'done', result })
      Deno.exitCode = toPromoteExitCode(result)
    }

    // Thrown inside an effect, an error would stop the Ink app rather than
    // reach the handler in `mod.ts`, so every failure is shown here.
    run()
      .catch((error: unknown) => {
        setStage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
        Deno.exitCode = 1
      })
      .finally(exit)
  }, [])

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
