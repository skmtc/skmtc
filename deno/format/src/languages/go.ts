import type { LanguageFormatter } from '@/src/types.ts'

/** The parts of the gofmt package that both of its entry points have. */
export type Gofmt = {
  format: (content: string, path: string) => string
}

export const toGo = (load: () => Promise<Gofmt>): LanguageFormatter => ({
  extensions: ['.go'],
  load: async () => {
    const { format } = await load()

    return (path, content) => format(content, path)
  }
})
