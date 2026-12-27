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

/** One instance of a formatter. */
export type FormatterInstance = {
  formatText: FormatText
  /** The bytes of memory that it holds, when the host can know. They never go down. */
  toMemory?: () => number
}

/** A file of 200 KB needs less. A Worker has 128 MB for all that it does. */
const MAX_IDLE_MEMORY = 16 * 1024 * 1024

/**
 * Formats with one instance of a formatter until a file fails, then with a new
 * one. A file that nests too deep runs an instance out of stack, and that
 * instance refuses every file after it. An instance that a large file made too
 * large is left too, which gives its memory back. The first one starts here, so
 * that a formatter that does not start fails once, not once for each file.
 */
export const toRenewed = (toInstance: () => FormatterInstance): FormatText => {
  const state: { instance?: FormatterInstance } = { instance: toInstance() }

  return args => {
    const instance = state.instance ?? toInstance()
    state.instance = undefined
    const formatted = instance.formatText(args)
    const memory = instance.toMemory?.() ?? 0
    if (memory <= MAX_IDLE_MEMORY) state.instance = instance
    return formatted
  }
}
