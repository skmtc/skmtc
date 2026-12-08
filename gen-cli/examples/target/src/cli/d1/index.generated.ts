import { exitOnCommanderError } from '@/cli/lib/exit.ts'
import { Command } from 'commander'
import { d1ListCommand } from '@/cli/d1/list.generated.ts'
import { d1CreateCommand } from '@/cli/d1/create.generated.ts'

export const d1Group = new Command('d1')
  .description('D1 databases.')
  .configureHelp({ sortSubcommands: true })
  .exitOverride(exitOnCommanderError)
  .addCommand(d1ListCommand)
  .addCommand(d1CreateCommand)
