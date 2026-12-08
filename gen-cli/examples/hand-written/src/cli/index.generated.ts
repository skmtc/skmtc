import { exitOnCommanderError } from '@/cli/lib/exit.ts'
import { LazyProgram } from '@/cli/lib/lazy.ts'

export const cli = new LazyProgram('fixture-api')
  .version('1.2.3')
  .addHelpText('after', 'To see the request a command sends, without sending it, run the command with --schema.')
  .configureHelp({ sortSubcommands: true })
  .exitOverride(exitOnCommanderError)
  .option('--base-url <value>', "The API's base URL (else FIXTURE_API_BASE_URL, else the document's first server)")
  .addLazyChild({
    name: 'd1',
    summary: 'D1 databases.',
    hidden: false,
    load: async () => (await import('@/cli/d1/index.generated.ts')).d1Group,
  })
  .addLazyChild({
    name: 'pools',
    summary: '',
    hidden: false,
    load: async () => (await import('@/cli/pools/index.generated.ts')).poolsGroup,
  })
