import { toGo } from '@/src/languages/go.ts'
import type { LanguageFormatter } from '@/src/types.ts'

export type CompiledGoArgs = {
  /** The compiled `@wasm-fmt/gofmt/wasm`. */
  wasm: WebAssembly.Module
}

/**
 * Formats Go with gofmt, from a module that the host compiled. For a
 * Cloudflare Worker and for a bundled server.
 */
export const go = ({ wasm }: CompiledGoArgs): LanguageFormatter =>
  toGo(async () => {
    const web = await import('@wasm-fmt/gofmt/web')
    web.initSync(wasm)
    return web
  })
