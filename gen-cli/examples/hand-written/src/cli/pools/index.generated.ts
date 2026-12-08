import { exitOnCommanderError } from '@/cli/lib/exit.ts'
import { Command } from 'commander'
import { poolsPreviewCommand } from '@/cli/pools/preview.generated.ts'

export const poolsGroup = new Command('pools')
  .configureHelp({ sortSubcommands: true })
  .exitOverride(exitOnCommanderError)
  .addCommand(poolsPreviewCommand)
