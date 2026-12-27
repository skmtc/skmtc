import type { FormatterFiles, OxfmtConfig } from '@skmtc/core/FormatterConfig'
import { compileOxfmt, toOxfmt } from '@/src/oxfmt.ts'
import type { LanguageFormatter } from '@/src/types.ts'
import { toRenewed } from '@/src/wasm.ts'

export type TypescriptOptions = Omit<OxfmtConfig, 'formatter' | keyof FormatterFiles>

export type TypescriptArgs = TypescriptOptions & {
  /** The compiled `@skmtc/format/oxfmt.wasm`, for a Cloudflare Worker. */
  wasm?: WebAssembly.Module
}

/** Formats TypeScript and JavaScript with oxfmt. */
export const typescript = (args: TypescriptArgs = {}): LanguageFormatter => {
  // Takes `args` whole: JSR gives a destructured argument the type `never` in its npm types.
  const { wasm, ...defaults } = args

  return {
    name: 'oxfmt',
    extensions: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
    load: async () => {
      const module = wasm ?? await compileOxfmt()

      return toRenewed(() => {
        const { format, toMemory } = toOxfmt(module)
        return {
          toMemory,
          formatText: ({ path, content, config }) => {
            const own = config?.formatter === 'oxfmt' ? toOptions(config) : {}
            return format({ path, content, options: toLines({ ...defaults, ...own }) })
          }
        }
      })
    }
  }
}

const toOptions = (
  { formatter: _formatter, include: _include, exclude: _exclude, ...options }: OxfmtConfig
): TypescriptOptions => options

const toLines = (options: TypescriptOptions): string =>
  Object.entries(options)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n')
