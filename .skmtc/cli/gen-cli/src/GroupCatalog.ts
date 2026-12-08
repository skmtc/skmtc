import * as v from 'valibot'
import { CliWords } from './CliWords.ts'
import type { GroupHelp } from './enrichments.ts'
import { checkExtensions } from './checkExtensions.ts'

/** A metadata node of `x-forge-commands`: help text and nested groups. Method lists are not read. */
type ForgeCommandNode = {
  description?: string
  'x-forge-epilogue'?: string
  /** The nested groups, by name. None when the node leaves them out. */
  groups: Record<string, ForgeCommandNode>
}

const forgeCommandNodeSchema: v.GenericSchema<unknown, ForgeCommandNode> = v.object({
  description: v.optional(v.string()),
  'x-forge-epilogue': v.optional(v.string()),
  groups: v.optional(v.record(v.string(), v.lazy(() => forgeCommandNodeSchema)), {}),
})

/** One `x-forge-group-info` entry. */
type ForgeGroupInfo = {
  description?: string
  'x-forge-epilogue'?: string
}

/** The root `x-forge-*` keys this generator reads: group help only. A key the document leaves out is empty. */
const forgeRootSchema = v.object({
  'x-forge-commands': v.optional(v.record(v.string(), forgeCommandNodeSchema), {}),
  'x-forge-group-info': v.optional(
    v.record(
      v.string(),
      v.record(
        v.string(),
        v.object({ description: v.optional(v.string()), 'x-forge-epilogue': v.optional(v.string()) }),
      ),
    ),
    {},
  ),
})

/**
 * A group path as a lookup key, from its names, top level first. A name may
 * itself be dotted. Forge matches group names as names, so `time_travel` and
 * `time-travel` are the same group: each level is spelled in kebab-case,
 * joined with dots.
 */
export const toGroupKey = (names: string[]): string =>
  names
    .flatMap((name) => name.split('.'))
    .filter((name) => name !== '')
    .map((name) => new CliWords({ text: name }).kebab)
    .join('.')

/** Arguments for {@link toCommandEntries}. */
type ToCommandEntriesArgs = {
  /** The group names above these nodes. */
  prefix: string[]
  nodes: Record<string, ForgeCommandNode>
}

/** Every group's help in an `x-forge-commands` tree, flattened by key. */
const toCommandEntries = ({ prefix, nodes }: ToCommandEntriesArgs): [string, GroupHelp][] =>
  Object.entries(nodes).flatMap(([name, node]) => {
    const names = [...prefix, name]
    // deno-lint-ignore skmtc/no-undefined-maybe -- a vendor extension's own optional text, not a core Maybe field
    const own: [string, GroupHelp][] = node.description === undefined
      ? []
      : [[toGroupKey(names), { description: node.description, epilogue: node['x-forge-epilogue'] }]]

    return [...own, ...toCommandEntries({ prefix: names, nodes: node.groups })]
  })

/** Arguments for {@link GroupCatalog}. */
type GroupCatalogArgs = {
  /** The document root's extensions. */
  extensionFields: Readonly<Record<string, unknown>>
  /** The generator enrichment `groups`, by dotted group path. */
  groups: Record<string, GroupHelp> | undefined
}

/**
 * The help text of every group (spec R37), from three sources, first wins:
 * the generator enrichment `groups`, then `x-forge-group-info`, then
 * `x-forge-commands`. Built once, by the program, and handed down the tree.
 */
export class GroupCatalog {
  byKey: Map<string, GroupHelp>
  /** A sentence for each document value left out: the program logs it as a warning. */
  problems: string[]

  constructor({ extensionFields, groups }: GroupCatalogArgs) {
    const { values: forge, problems } = checkExtensions(forgeRootSchema, extensionFields)

    this.problems = problems

    const fromCommands = toCommandEntries({ prefix: [], nodes: forge['x-forge-commands'] })

    const fromGroupInfo: [string, GroupHelp][] = Object.entries(forge['x-forge-group-info']).flatMap(
      ([top, paths]) =>
        Object.entries(paths).flatMap(([path, info]: [string, ForgeGroupInfo]): [string, GroupHelp][] =>
          // deno-lint-ignore skmtc/no-undefined-maybe -- a vendor extension's own optional text, not a core Maybe field
          info.description === undefined ? [] : [[
            toGroupKey([top, path]),
            { description: info.description, epilogue: info['x-forge-epilogue'] },
          ]]
        ),
    )

    const fromEnrichment: [string, GroupHelp][] = Object.entries(groups ?? {}).map((
      [path, help],
    ) => [toGroupKey([path]), help])

    // Later entries win in a Map, so the sources go in lowest first.
    this.byKey = new Map([...fromCommands, ...fromGroupInfo, ...fromEnrichment])
  }
}
