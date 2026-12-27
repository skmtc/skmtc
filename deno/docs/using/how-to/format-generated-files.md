# How to format generated files

> List formatters in `skmtc.config.json#settings.format`, and
> `skmtc generate` writes formatted files.

## When to use this

- You want generated files in the usual style of their language.
- Different folders of your output need different styles.
- Some generated files must stay as the generator wrote them.

Skmtc has formatters for TypeScript, JavaScript, Go and Python. For another
language, run your own formatter after `skmtc generate`.

## Prerequisites

- A Skmtc project with one generator or more.

## Steps

### Add a formatter

Add an item for each language of your output:

```json
{
  "settings": {
    "basePath": "src",
    "format": [
      { "formatter": "oxfmt" },
      { "formatter": "gofmt" },
      { "formatter": "ruff" }
    ]
  }
}
```

`oxfmt` formats TypeScript and JavaScript, `gofmt` formats Go, and `ruff`
formats Python. You do not install them. Then run `skmtc generate`.

### Set the style

Put the options of a formatter next to its name:

```json
{ "formatter": "oxfmt", "singleQuote": true, "printWidth": 80 }
```

Skmtc does not read the formatter config of your project, such as
`.oxfmtrc.json`. If you also run a formatter yourself, set the same options in
the two places. The
[reference](../../reference/settings/client-json-schema.md#settingsformat-optional)
has each option and its default.

### Use different styles in different folders

Add one item for each style. `include` has the globs of the files that the item
takes:

```json
"format": [
  { "formatter": "oxfmt", "include": ["packages/app/**"], "singleQuote": true },
  { "formatter": "oxfmt" }
]
```

Skmtc uses the first item that takes a file. Here, the files of `packages/app`
have single quotes, and all the other TypeScript files have double quotes. Put
the item without `include` and `exclude` last.

A path starts at the folder that contains `.skmtc`, not at `basePath`. With
`"basePath": "src"`, write `src/types/**`, not `types/**`.

### Leave files unformatted

`exclude` has the globs of the files that the item does not take:

```json
"format": [
  { "formatter": "oxfmt", "exclude": ["src/legacy/**"] }
]
```

A file that no item takes stays as the generator wrote it.

### Use the same style in hub deliveries

Run `skmtc push`. The hub project then stores `settings.format`, and its
deliveries use the same formatters and options. A hub project with no
`settings.format` uses each formatter with its defaults.

## Verification

List the generated files with their paths. The globs match these paths:

```bash
jq -r '.files | keys[]' .skmtc/<project>/.settings/manifest.json
```

Then open one file of each style. A run that could not format something prints
a line on stderr that starts with `Warning: not formatted`.

## Troubleshooting

- **`matches no file`**: a glob in `include` is wrong. The warning shows the
  path of one generated file. Start your glob in the same way. To take a
  folder, end the glob with `/**`: `src/types/**`, not `src/types`.
- **A glob does not match a folder with brackets in its name**: brackets have a
  meaning in a glob. For the folder `[id]`, write `[[]id]`:
  `app/users/[[]id]/**`.
- **`an item is never used`**: an item before it has the same formatter and
  takes every file. Move the item without `include` and `exclude` to the end.
- **`a glob is a path from the folder that has .skmtc`**: remove `/`, `./` or
  `!` from the start of the glob. Use `exclude` instead of `!`.
- **The warning names one file**: the formatter could not read that file. The file stays as the generator wrote it, and the run continues.

## Related

- [skmtc.config.json reference: `settings.format`](../../reference/settings/client-json-schema.md#settingsformat-optional)
- [`@skmtc/format`](../../../format/README.md): use the formatters on a server,
  in a Cloudflare Worker, or in your own host
- [Make an SDK in another language](generate-an-sdk.md)
