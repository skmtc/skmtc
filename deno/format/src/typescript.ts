import type { OxfmtConfig } from '@skmtc/core/FormatterConfig'
import { compileOxfmt, toOxfmt } from '@/src/oxfmt.ts'
import type { LanguageFormatter } from '@/src/types.ts'
import { toRenewed } from '@/src/wasm.ts'

export type TypescriptOptions = Omit<OxfmtConfig, 'formatter'>

export type TypescriptArgs = TypescriptOptions & {
  /** The compiled `@skmtc/format/oxfmt.wasm`, for a Cloudflare Worker. */
  wasm?: WebAssembly.Module
}

/** Formats TypeScript and JavaScript with oxfmt. */
export const typescript = ({ wasm, ...defaults }: TypescriptArgs = {}): LanguageFormatter => ({
  name: 'oxfmt',
  extensions: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
  load: async () => {
    const module = wasm ?? await compileOxfmt()

    return toRenewed(() => {
      const { format, toMemory } = toOxfmt(module)
      return {
        toMemory,
        formatText: ({ path, content, config }) => {
          const options = config?.formatter === 'oxfmt' ? { ...defaults, ...config } : defaults
          return format({ path, content, options: toLines(options) })
        }
      }
    })
  }
})

const toLines = (options: TypescriptOptions): string =>
  Object.entries(options)
    .filter(([name, value]) => name !== 'formatter' && value !== undefined)
    .map(([name, value]) => `${name}=${value}`)
    .join('\n')
