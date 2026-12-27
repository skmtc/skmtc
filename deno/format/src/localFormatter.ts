import { toConfigOf } from '@/src/toConfigOf.ts'
import type {
  FilesByPath,
  FormatText,
  FormatWarning,
  Formatter,
  LanguageFormatter
} from '@/src/types.ts'

/**
 * Formats in this process. Each language loads when a run first has a file of
 * it, and stays loaded. A file of no listed language stays as it is, and so does
 * one that no item in the config of the request takes.
 */
export const localFormatter = (languages: LanguageFormatter[]): Formatter => {
  const loaded = new Map<LanguageFormatter, Promise<FormatText>>()

  const load = (language: LanguageFormatter): Promise<FormatText> => {
    const existing = loaded.get(language)
    if (existing) return existing

    const loading = language.load()
    loaded.set(language, loading)
    // A failed load must not stay: the next run tries again.
    loading.catch(() => loaded.delete(language))
    return loading
  }

  return async ({ files, config }) => {
    const changed: FilesByPath = {}
    const warnings: FormatWarning[] = [...new Set(config?.map(({ formatter }) => formatter))]
      .filter(formatter => !languages.some(({ name }) => name === formatter))
      .map(formatter => ({ message: `This host does not have the formatter ${formatter}` }))
    const toConfig = toConfigOf(config ?? [])

    for (const language of languages) {
      const paths = Object.keys(files).filter(
        path => isOfLanguage(language, path) && (!config || toConfig(language, path))
      )
      if (paths.length === 0) continue

      const formatText = await load(language).catch((error: unknown) => {
        const message = `Could not load the formatter: ${toMessage(error)}`
        warnings.push({ message: `${message} (${paths.length} ${language.extensions[0]} files)` })
        return undefined
      })
      if (!formatText) continue

      for (const path of paths) {
        try {
          const formatted = formatText({ path, content: files[path], config: toConfig(language, path) })
          if (formatted !== files[path]) changed[path] = formatted
        } catch (error) {
          warnings.push({ path, message: toMessage(error) })
        }
      }
    }

    return { files: changed, warnings }
  }
}

const isOfLanguage = ({ extensions }: LanguageFormatter, path: string): boolean =>
  extensions.some(extension => path.endsWith(extension))

const toMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)
