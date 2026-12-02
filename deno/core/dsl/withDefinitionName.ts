/**
 * The arguments of a config's `toExportPath`, with the name of the
 * definition. Internal: `mod.ts` does not list this file.
 */

type MaybeNamed = { name?: string }

/**
 * `args` with `name`: the name the caller gave, or else what `toName`
 * answers. `toName` is called only when the config reads `name`, so a config
 * that builds its path from the subject asks for no name, as before.
 */
export const withDefinitionName = <Args extends MaybeNamed>(
  args: Args,
  toName: () => string
): Args & { readonly name: string } => ({
  ...args,
  get name(): string {
    return args.name ?? toName()
  }
})
