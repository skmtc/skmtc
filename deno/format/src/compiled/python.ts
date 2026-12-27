import { type PythonStyle, toPython } from '@/src/languages/python.ts'
import type { LanguageFormatter } from '@/src/types.ts'

export type CompiledPythonArgs = PythonStyle & {
  /** The compiled `@wasm-fmt/ruff_fmt/wasm`. */
  wasm: WebAssembly.Module
}

/**
 * Formats Python with Ruff, from a module that the host compiled. For a
 * Cloudflare Worker and for a bundled server.
 */
export const python = ({ wasm, ...style }: CompiledPythonArgs): LanguageFormatter =>
  toPython({
    style,
    load: async () => {
      const web = await import('@wasm-fmt/ruff_fmt/web')
      web.initSync(wasm)
      return web
    }
  })
