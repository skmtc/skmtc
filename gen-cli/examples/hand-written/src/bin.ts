// The CLI's entry point. Handwritten, not generated (spec R41): add your own
// commands to `cli` here, before parsing.
import process from 'node:process'
import { cli } from '@/cli/index.generated.ts'

// Spec R42: each top-level command loads only when it is called.
await cli.loadCalled(process.argv.slice(2))
await cli.parseAsync()
