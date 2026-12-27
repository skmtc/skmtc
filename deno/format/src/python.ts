import type { FormatterFiles, RuffConfig } from '@skmtc/core/FormatterConfig'
import type { LanguageFormatter } from '@/src/types.ts'
import { compileFile, toRenewed } from '@/src/wasm.ts'

export type PythonOptions = Omit<RuffConfig, 'formatter' | keyof FormatterFiles>

export type PythonArgs = PythonOptions & {
  /** The compiled `@wasm-fmt/ruff_fmt/wasm`, for a bundle or a Cloudflare Worker. */
  wasm?: WebAssembly.Module
}

/** Formats Python with Ruff. */
export const python = (args: PythonArgs = {}): LanguageFormatter => {
  // Takes `args` whole: JSR gives a destructured argument the type `never` in its npm types.
  const { wasm, ...defaults } = args

  return {
    name: 'ruff',
    extensions: ['.py', '.pyi'],
    load: async () => {
      const { createFormatter } = await import('@wasm-fmt/ruff_fmt/factory')
      // The version is the one in deno.json, as in `typescript.ts`.
      const module = wasm ??
        await compileFile(() => import.meta.resolve('npm:@wasm-fmt/ruff_fmt@0.17.7/wasm'))

      return toRenewed(() => {
        const { format } = createFormatter(module)
        return {
          formatText: ({ path, content, config }) => {
            const options = config?.formatter === 'ruff' ? { ...defaults, ...config } : defaults
            return format(content, path, toPackageConfig(options))
          }
        }
      })
    }
  }
}

/** The options by the names that the package has for them. */
const toPackageConfig = ({
  lineLength = 88,
  indentWidth = 4,
  indentStyle = 'space',
  quoteStyle = 'double',
  skipMagicTrailingComma = false,
  lineEnding = 'lf'
}: PythonOptions) => ({
  line_width: lineLength,
  indent_width: indentWidth,
  indent_style: indentStyle,
  quote_style: quoteStyle,
  magic_trailing_comma: skipMagicTrailingComma ? 'ignore' as const : 'respect' as const,
  line_ending: lineEnding === 'cr-lf' ? 'crlf' as const : 'lf' as const
})
