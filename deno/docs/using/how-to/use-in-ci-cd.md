# How to use Skmtc in CI/CD

> Run `skmtc generate` reliably in continuous integration, with
> appropriate verification gates.

## When to use this

You want generation to run automatically — either on every PR
(verify the committed output matches what would be regenerated)
or on a schedule (regenerate when the schema changes).

## Prerequisites

- A working Skmtc project locally.
- A CI runner that supports Deno installation (most do).

## Steps

### Pin the Deno version

Add the Deno version to your CI config so the runtime is
deterministic. For GitHub Actions:

```yaml
- uses: denoland/setup-deno@v1
  with:
    deno-version: v1.46.x   # match your local version
```

### Install the CLI in CI

```bash
curl -fsSL https://skmtc.dev/install | SKMTC_VERSION=<version> sh
```

On a Windows runner, use PowerShell. With `CI` set, the installer does not
change the user `PATH`, so add the folder yourself. On GitHub Actions, in a
`pwsh` step:

```powershell
$env:SKMTC_VERSION = '<version>'; irm https://skmtc.dev/install.ps1 | iex
$env:Path = "$HOME\.deno\bin;$env:Path"      # for the rest of this step
"$HOME\.deno\bin" >> $env:GITHUB_PATH        # for the later steps of the job
```

`SKMTC_VERSION` stays set only until this step ends. `--typecheck` does not work
on Windows yet, and can report a pass when it checked nothing
([#353](https://github.com/skmtc/skmtc/issues/353)). Run `tsc` in its own step.

Pin to a specific CLI version with `SKMTC_VERSION`. The CLI itself
doesn't appear in your project's `deno.json` (it's a global
install) — the pin keeps CI runs reproducible.

`--unstable-worker-options` is required: the worker uses Deno's
`Worker.deno.permissions` API, which is gated behind this flag on
current Deno releases. Omitting it produces a runtime error on the
first `skmtc generate` — discovered in CI long after install
"succeeded." The flag must be baked into the installed CLI binary at install time.

### Run with `--no-input --json`

```bash
skmtc generate <project> --no-input --json > generate-output.json
```

The `--no-input` flag enforces strict mode (no interactive
prompts). `--json` produces machine-parseable output for
downstream verification.

The command exits 1 for an error in a part of the document that the
project generates. An error in an operation that the project leaves out,
with `include` or `skip`, has `leftOut: true` in `parseIssues`, and the
command exits 0. See
[the full rule](../../reference/cli/generate.md#an-invalid-part-of-the-document).

Pipe to `jq` for any post-checks you need:

```bash
fails=$(jq '.parseIssues | map(select(.level == "error" and .leftOut != true)) | length' generate-output.json)
if [ "$fails" -gt 0 ]; then
  echo "Generation produced $fails errors"
  jq '.parseIssues' generate-output.json
  exit 1
fi
```

### Archive the manifest

Upload the `manifest.json` as a CI artifact for retrospective
inspection:

```yaml
- uses: actions/upload-artifact@v4
  with:
    name: skmtc-manifest
    path: .skmtc/<project>/manifest.json
```

Useful when debugging an unexpected generation outcome later.

## Verification

Add a "drift check" step that confirms the committed generated
files match what would be regenerated:

```bash
skmtc generate <project> --no-input
git diff --exit-code src/generated/
```

If the diff is non-empty, the committed output is stale — fail
the build and prompt the developer to regenerate.

This check is also where committed generated output pays off in
review: a schema change shows up as an ordinary, readable diff in
the pull request, so your API contract change is reviewed in the
same place as the code that motivated it. Generated code you can't
diff is a black box; this is the opposite.

## Troubleshooting

- **Schema URL unreachable in CI** — The CI environment may have
  network restrictions. Either pin the schema to a local file
  committed in the repo, or use a CI secret for the URL with
  appropriate firewall config.
- **`skmtc generate` times out** — Large schemas (thousands of
  operations) can take a while. Increase the CI timeout or
  partition into multiple smaller projects.
- **Lockfile changes in CI** — If `skmtc install` was run on
  another branch, the lockfile may need updating. Commit
  lockfile changes deliberately, not as part of every generate
  run.

## Related

- [`skmtc generate` reference](../../reference/cli/generate.md)
- [`skmtc bundle` reference](../../reference/cli/bundle.md)
- [`skmtc doctor` reference](../../reference/cli/doctor.md) —
  useful as a CI pre-check
