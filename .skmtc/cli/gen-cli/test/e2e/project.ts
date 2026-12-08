/**
 * A generated CLI written to a temporary project, with the sandbox's base
 * files and import map, and a way to run `deno` in it.
 */
import { dirname, fromFileUrl, join } from '@std/path'

// The app that this project generates into: `cli-sandbox` in the Skmtc root, five levels up from this folder.
const sandbox = fromFileUrl(new URL('../../../../../cli-sandbox/', import.meta.url))

/** The output of one `deno` call in the project. */
export type Output = {
  code: number
  stdout: string
  stderr: string
}

/** The part of the sandbox's `deno.json` that the project needs. */
type SandboxConfig = {
  imports: Record<string, string>
}

const isSandboxConfig = (value: unknown): value is SandboxConfig =>
  typeof value === 'object' && value !== null && 'imports' in value

const writeFile = async (path: string, content: string): Promise<void> => {
  await Deno.mkdir(dirname(path), { recursive: true })
  await Deno.writeTextFile(path, content)
}

/** Write `artifacts` to a new temporary project, and return how to run `deno` and the CLI there. */
export const writeProject = async (artifacts: Record<string, string>, prefix: string) => {
  const project = await Deno.makeTempDir({ prefix })

  for (const [path, content] of Object.entries(artifacts)) {
    await writeFile(join(project, path), content)
  }

  // The base files of the CLI, and those of the SDK that its commands call.
  for (const lib of ['src/cli/lib', 'src/sdk/lib']) {
    for await (const entry of Deno.readDir(join(sandbox, lib))) {
      if (entry.isFile) {
        await writeFile(join(project, lib, entry.name), await Deno.readTextFile(join(sandbox, lib, entry.name)))
      }
    }
  }

  const sandboxConfig: unknown = JSON.parse(await Deno.readTextFile(join(sandbox, 'deno.json')))

  if (!isSandboxConfig(sandboxConfig)) {
    throw new Error(`${sandbox}deno.json has no imports`)
  }

  await writeFile(join(project, 'deno.json'), JSON.stringify({ imports: sandboxConfig.imports }))
  await writeFile(join(project, 'bin.ts'), await Deno.readTextFile(join(sandbox, 'src/bin.ts')))

  const deno = async (args: string[]): Promise<Output> => {
    const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
      args,
      cwd: project,
      stdin: 'null',
      stdout: 'piped',
      stderr: 'piped',
    }).output()

    return { code, stdout: new TextDecoder().decode(stdout), stderr: new TextDecoder().decode(stderr) }
  }

  const cli = (args: string[]): Promise<Output> =>
    deno(['run', '--quiet', '--allow-read', '--allow-env', '--allow-net', 'bin.ts', ...args])

  return { project, deno, cli }
}
