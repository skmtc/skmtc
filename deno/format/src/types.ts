import type { FormatterConfig } from '@skmtc/core/FormatterConfig'

export type FormatTextArgs = {
  path: string
  content: string
  /** The options of the run. They go before those of the {@link LanguageFormatter}. */
  config?: FormatterConfig | undefined
}

/** Formats the text of one file. It throws when it cannot read the text. */
export type FormatText = (args: FormatTextArgs) => string

/** The formatter of one output language. */
export type LanguageFormatter = {
  /** Its name in `settings.format`. */
  name: FormatterConfig['formatter']
  /** The file extensions it formats, each with its dot: `['.go']`. */
  extensions: readonly string[]
  /** Loads the formatter. Called when a run has a file of the language, one time. */
  load: () => Promise<FormatText>
}

/** File texts by path. */
export type FilesByPath = Record<string, string>

export type FormatRequest = {
  files: FilesByPath
  /** The formatters to use, with their options: `settings.format` of the
   *  project. Without it, the host uses each formatter that it has. */
  config?: FormatterConfig[] | undefined
}

/** Something that was not formatted. The unformatted text stays in use. */
export type FormatWarning = {
  /** The file. Absent when the message is about more than one file. */
  path?: string | undefined
  message: string
}

/** What a {@link Formatter} gives back. */
export type FormattedFiles = {
  /** Only the files that formatting changed. */
  files: FilesByPath
  warnings: FormatWarning[]
}

/** Formats the files of a run, in this process or in another one. */
export type Formatter = (request: FormatRequest) => Promise<FormattedFiles>
