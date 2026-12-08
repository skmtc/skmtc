/**
 * Stand-in base file for the end-to-end test (spec §6.2). Prints a command's
 * `--schema` output and exits, as `--help` does (spec R39).
 */
import process from 'node:process'

export const printSchema = (schema: unknown): never => {
  process.stdout.write(`${JSON.stringify(schema, null, process.stdout.isTTY ? 2 : undefined)}\n`)

  return process.exit(0)
}
