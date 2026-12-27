import { toTypescript, type TypescriptStyle } from '@/src/languages/typescript.ts'
import type { LanguageFormatter } from '@/src/types.ts'

export type CompiledTypescriptArgs = TypescriptStyle & {
  /** The compiled `@wasm-fmt/oxc_fmt/wasm`. */
  wasm: WebAssembly.Module
}

/**
 * Formats TypeScript and JavaScript with oxfmt, from a module that the host
 * compiled. For a Cloudflare Worker and for a bundled server.
 */
export const typescript = ({ wasm, ...style }: CompiledTypescriptArgs): LanguageFormatter =>
  toTypescript({
    style,
    load: async () => {
      const web = await import('@wasm-fmt/oxc_fmt/web')
      web.initSync(wasm)
      return web
    }
  })
