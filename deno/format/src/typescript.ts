import { toTypescript, type TypescriptStyle } from '@/src/languages/typescript.ts'
import type { LanguageFormatter } from '@/src/types.ts'

/**
 * Formats TypeScript and JavaScript with oxfmt. For code that runs without a
 * bundler: a bundle uses `@skmtc/format/compiled/typescript`.
 */
export const typescript = (style: TypescriptStyle = {}): LanguageFormatter =>
  toTypescript({ style, load: () => import('@wasm-fmt/oxc_fmt') })
