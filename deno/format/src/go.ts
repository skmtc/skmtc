import type { LanguageFormatter } from '@/src/types.ts'
import { compileFile, toRenewed } from '@/src/wasm.ts'

export type GoArgs = {
  /** The compiled `@wasm-fmt/gofmt/wasm`, for a bundle or a Cloudflare Worker. */
  wasm?: WebAssembly.Module
}

/** Formats Go with gofmt, which has no options. */
export const go = (args: GoArgs = {}): LanguageFormatter => {
  // Takes `args` whole: JSR gives a destructured argument the type `never` in its npm types.
  const { wasm } = args

  return {
    name: 'gofmt',
    extensions: ['.go'],
    load: async () => {
      const { createFormatter } = await import('@wasm-fmt/gofmt/factory')
      // The version is the one in deno.json, as in `typescript.ts`.
      const module = wasm ??
        await compileFile(() => import.meta.resolve('npm:@wasm-fmt/gofmt@0.8.0/wasm'))

      return toRenewed(() => {
        const { format } = createFormatter(module)
        return { formatText: ({ path, content }) => format(content, path) }
      })
    }
  }
}
