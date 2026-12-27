import { toGo } from '@/src/languages/go.ts'
import type { LanguageFormatter } from '@/src/types.ts'

/**
 * Formats Go with gofmt, which has no settings. For code that runs without a
 * bundler: a bundle uses `@skmtc/format/compiled/go`.
 */
export const go = (): LanguageFormatter => toGo(() => import('@wasm-fmt/gofmt'))
