import type { LanguageFormatter } from '@/src/types.ts'

export type PythonStyle = {
  /** The columns before a line wraps. The default is Ruff's own, 88. */
  lineWidth?: number
}

type RuffStyle = {
  line_width: number
}

/** The parts of the Ruff package that both of its entry points have. */
export type Ruff = {
  format: (content: string, path: string, style: RuffStyle) => string
}

type ToPythonArgs = {
  style: PythonStyle
  load: () => Promise<Ruff>
}

export const toPython = ({ style, load }: ToPythonArgs): LanguageFormatter => ({
  extensions: ['.py', '.pyi'],
  load: async () => {
    const { lineWidth = 88 } = style
    const { format } = await load()

    return (path, content) => format(content, path, { line_width: lineWidth })
  }
})
