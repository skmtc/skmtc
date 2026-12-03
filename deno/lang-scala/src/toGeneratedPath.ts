import { DEFAULT_GENERATED_SUFFIX } from '@skmtc/core/applyGeneratedSuffix'
import type { GenerateContextType } from '@skmtc/core/generate'
import {
  applyGeneratedSuffixToWorkspacePath,
  normalizeWorkspacePath,
} from '@skmtc/core/normalizeWorkspacePath'

/**
 * The path of a generated file that no projection owns: `path` with the
 * suffix of generated files before its extension
 * (`settings.generatedSuffix`, `.generated` with none).
 *
 * The engine adds the suffix to the export path of a projection. It
 * writes a `destinationPath` as it is given, so a file that a generator
 * registers by path (the one file that holds something for every
 * operation) gets its suffix here.
 *
 * - `@/Services.scala` → `@/Services.generated.scala`
 */
export const toGeneratedPath = (context: GenerateContextType, path: string): string =>
  applyGeneratedSuffixToWorkspacePath(
    normalizeWorkspacePath(path),
    context.settings?.generatedSuffix ?? DEFAULT_GENERATED_SUFFIX,
  )
