import type { LanguageFormatter } from '@/src/types.ts'
import { compileFile, toRenewed } from '@/src/wasm.ts'

export type PythonArgs = {
  /** The columns before a line wraps. The default is Ruff's own, 88. */
  lineWidth?: number
  /** The compiled `@wasm-fmt/ruff_fmt/wasm`, for a bundle or a Cloudflare Worker. */
  wasm?: WebAssembly.Module
}

/** Formats Python with Ruff. */
export const python = ({ lineWidth = 88, wasm }: PythonArgs = {}): LanguageFormatter => ({
  extensions: ['.py', '.pyi'],
  load: async () => {
    const { createFormatter } = await import('@wasm-fmt/ruff_fmt/factory')
    // The version is the one in deno.json, as in `typescript.ts`.
    const module = wasm ??
      await compileFile(() => import.meta.resolve('npm:@wasm-fmt/ruff_fmt@0.17.7/wasm'))

    return toRenewed(() => {
      const { format } = createFormatter(module)
      return (path, content) => format(content, path, { line_width: lineWidth })
    })
  }
})
