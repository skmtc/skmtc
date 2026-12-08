import { Command } from '@cliffy/command'
import { type ApiActions, toApiCommand } from '@/commands/api-command.ts'
import { toApiRefArguments } from '@/lib/api-ref-arguments.ts'

/** The `skmtc` root with only its `api` command, as `mod.ts` builds it. */
export const toApiCli = (actions?: ApiActions) =>
  new Command().name('skmtc').command('api', toApiCommand(actions)).throwErrors()

/**
 * Parse `args` as `mod.ts` does: move an API ref given after `api` to
 * `--api`, then parse. Throws on a conflict, which `mod.ts` reports.
 */
export const parseApiCli = async (args: string[], actions?: ApiActions): Promise<void> => {
  const moved = toApiRefArguments(args)
  if (moved.type === 'conflict') throw new Error(moved.message)
  await toApiCli(actions).parse(moved.args)
}
