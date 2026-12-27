import type { LanguageFormatter } from '@/src/types.ts'
import { assertShallow } from '@/src/nesting.ts'
import { compileFile } from '@/src/wasm.ts'

export type TypescriptArgs = {
  /** The columns before a line wraps. The default is oxfmt's own, 100. */
  lineWidth?: number
  /** Whether strings use single quotes. The default is `false`. */
  singleQuote?: boolean
  /** The compiled `@wasm-fmt/oxc_fmt/wasm`, for a bundle or a Cloudflare Worker. */
  wasm?: WebAssembly.Module
}

/** Formats TypeScript and JavaScript with oxfmt. */
export const typescript = (
  { lineWidth = 100, singleQuote, wasm }: TypescriptArgs = {}
): LanguageFormatter => ({
  extensions: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
  load: async () => {
    const { format, initSync } = await import('@wasm-fmt/oxc_fmt/web')
    // The version is the one in deno.json: an import map does not apply here
    // when the package comes from JSR.
    const module = wasm ??
      await compileFile(() => import.meta.resolve('npm:@wasm-fmt/oxc_fmt@0.2.10/wasm'))
    initSync(module)

    return (path, content) => {
      assertShallow(content)
      return format(content, path, { lineWidth, singleQuote })
    }
  }
})
