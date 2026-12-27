import type { LanguageFormatter } from '@/src/types.ts'

export type TypescriptStyle = {
  /** The columns before a line wraps. The default is oxfmt's own, 100. */
  lineWidth?: number
  /** Whether strings use single quotes. The default is `false`. */
  singleQuote?: boolean
}

/** The parts of the oxfmt package that both of its entry points have. */
export type Oxfmt = {
  format: (content: string, path: string, style: TypescriptStyle) => string
}

type ToTypescriptArgs = {
  style: TypescriptStyle
  load: () => Promise<Oxfmt>
}

export const toTypescript = ({ style, load }: ToTypescriptArgs): LanguageFormatter => ({
  extensions: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
  load: async () => {
    const { lineWidth = 100, singleQuote } = style
    const { format } = await load()

    return (path, content) => format(content, path, { lineWidth, singleQuote })
  }
})
