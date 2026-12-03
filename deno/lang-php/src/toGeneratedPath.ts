import { applyGeneratedSuffix } from '@skmtc/core/applyGeneratedSuffix'
import type { GenerateContextType } from '@skmtc/core/generate'

/**
 * The path of a file that a generator registers itself, with the suffix of
 * generated files: `@/Api/Client.php` is `@/Api/Client.generated.php` by
 * default.
 *
 * The engine adds the suffix to the export path of a projection. A file
 * that a generator makes with `defineAndRegister` gets the same suffix
 * here, so every generated file follows `settings.generatedSuffix`.
 */
export const toGeneratedPath = (context: GenerateContextType, path: string): string =>
  applyGeneratedSuffix(path, context.settings?.generatedSuffix ?? '.generated')
