# How to apply overlays before generation

> List OpenAPI Overlay documents in `overlays` in `skmtc.config.json`.
> Skmtc applies them to the schema each time it generates.

## When to use this

The OpenAPI document of an API has an error, or a description says
what the schema does not say. You cannot change the document. An [OpenAPI
Overlay](https://spec.openapis.org/overlay/v1.0.0.html) is a small file
that holds your changes. The document of the vendor stays as it is, and
your changes apply again when the vendor publishes a new version.

Do not use an overlay for a setting that a generator has. Use
[enrichments](configure-enrichments.md) for that.

## Prerequisites

- A Skmtc project with a schema source (see [How to pin the schema
  source](pin-schema-source.md)).

## Steps

### Write the overlay

An overlay is a JSON or YAML file with a list of actions. Each action
has a `target`: a JSONPath into the OpenAPI document. It also has an
`update` to merge into each value that the target finds, or
`remove: true`.

```yaml
# .skmtc/my-api/overlays/fixes.yaml
overlay: 1.0.0
info:
  title: Fixes for the Example API
  version: 1.0.0
actions:
  # The description says "one of: open, closed". The schema is a plain string.
  - target: $.components.schemas.Ticket.properties.status
    update:
      enum: [open, closed]
  # This operation is not for public use.
  - target: $.paths['/internal/debug']
    remove: true
```

The targets are paths into the document as its author wrote it. For a
Swagger 2 document, write them for the Swagger 2 document, not for the
OpenAPI 3 document that Skmtc converts it to.

### Check the overlay

```bash
skmtc overlay openapi.yaml --overlay .skmtc/my-api/overlays/fixes.yaml --strict
```

The command prints the document after the overlay. It prints a warning
for a target that finds nothing. With `--strict` it exits 1 when an
action fails. See [`skmtc overlay`](../../reference/cli/overlay.md).

### List the overlay in skmtc.config.json

Edit `.skmtc/<project>/.settings/skmtc.config.json`:

```jsonc
{
  "source": "https://api.example.com/openapi.json",
  "overlays": [
    "./.skmtc/my-api/overlays/fixes.yaml",
    "https://example.com/overlays/names.yaml"
  ],
  "settings": {
    "basePath": "src/generated"
  }
}
```

Each entry is a path or an http(s) URL, as for `source`. A relative
path starts at the workspace root, not at the project folder. The
overlays apply in the order of the list, each to the result
of the one before it.

Skmtc reads only the overlays in this list. It does not look for
overlay files in a folder.

### Generate

```bash
skmtc generate <project>
```

`generate` applies the overlays to the schema, then generates from the
result. `dev`, `describe`, `status` and `clean` read the schema the
same way.

To use other overlays for one run, give them as flags. The flags take
the place of the list in the config:

```bash
skmtc generate <project> --overlay ./trial.yaml
```

## Verification

```bash
skmtc overlay --project <project> --format yaml
```

This prints the document that `generate` reads: the schema source of
the project after the overlays of its config.

## Troubleshooting

- **"Warning: overlay <file>: the target <target> matched nothing"** —
  The document has no value at that path. The run goes on. The usual
  cause is that the vendor renamed or removed the value. Change the
  target, or remove the action.
- **"Cannot apply an update to a non-object value"** — The target finds a string, a number, a boolean
  or `null`. Point the target at the object that holds the value, and
  give the new value in `update`. The run stops: `generate` never
  generates from a document with a part of its overlays.
- **"The document is not an Overlay: it has no `actions` list"** — The
  file in `overlays` is not an Overlay document.
- **"could not read the overlay <file>"** — A relative path starts at
  the workspace root. Use `./.skmtc/<project>/overlays/fixes.yaml` for
  a file in the project folder.

## Related

- [`skmtc overlay`](../../reference/cli/overlay.md)
- [skmtc.config.json schema reference](../../reference/settings/client-json-schema.md)
- [How to pin the schema source](pin-schema-source.md)
