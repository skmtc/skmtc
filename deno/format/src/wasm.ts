import type { FormatText } from '@/src/types.ts'

/**
 * Compiles a WASM file of an npm package from disk. `toUrl` calls
 * `import.meta.resolve`, which a Cloudflare Worker does not have. An `import` of
 * the file would do the same, but no bundler can follow it, also for a host that
 * passes a module of its own.
 */
export const compileFile = async (toUrl: () => string): Promise<WebAssembly.Module> => {
  const bytes = await readFile(toUrl).catch((error: unknown) => {
    const message = 'cannot read the WASM file: a bundle or a Worker passes it in `wasm`'
    throw new Error(message, { cause: error })
  })
  return new WebAssembly.Module(bytes)
}

const readFile = async (toUrl: () => string): Promise<Uint8Array<ArrayBuffer>> =>
  await Deno.readFile(new URL(toUrl()))

/**
 * Formats with one instance of a formatter until a file fails, then with a new
 * one. A file that nests too deep runs an instance out of stack, and that
 * instance refuses every file after it.
 */
export const toRenewed = (toInstance: () => FormatText): FormatText => {
  const state: { formatText?: FormatText } = {}

  return (path, content) => {
    const formatText = state.formatText ?? toInstance()
    state.formatText = undefined
    const formatted = formatText(path, content)
    state.formatText = formatText
    return formatted
  }
}
