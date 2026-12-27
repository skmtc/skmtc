import { type PythonStyle, toPython } from '@/src/languages/python.ts'
import type { LanguageFormatter } from '@/src/types.ts'

/**
 * Formats Python with Ruff. For code that runs without a bundler: a bundle
 * uses `@skmtc/format/compiled/python`.
 */
export const python = (style: PythonStyle = {}): LanguageFormatter =>
  toPython({ style, load: () => import('@wasm-fmt/ruff_fmt') })
