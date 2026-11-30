import type { GeneratorConfig } from '@/types/GeneratorType.ts'

type ToWrongEntryTypeMessageArgs = {
  entry: Pick<GeneratorConfig<unknown>, 'id' | 'type'>
  projectionType: GeneratorConfig['type']
}

/**
 * What an error says when a projection and its generator's entry take
 * different kinds of subject. An entry reads the enrichments of its own kind
 * only, so it has none for a projection of another kind.
 */
export const toWrongEntryTypeMessage = ({ entry, projectionType }: ToWrongEntryTypeMessageArgs): string =>
  `A projection of '${entry.id}' has the type '${projectionType}', and the entry of '${entry.id}' has ` +
  `the type '${entry.type}'. The projections of a generator have the type of its entry. ` +
  `Move this projection to a generator whose entry has the type '${projectionType}', and insert it from there.`
