# Fixtures

Copies of the tests of two other projects. The tests of the crate read
them. The wasm build does not include them.

| Folder | Source | Commit | License |
| --- | --- | --- | --- |
| `jsonpath-cts/` | [jsonpath-standard/jsonpath-compliance-test-suite](https://github.com/jsonpath-standard/jsonpath-compliance-test-suite): `cts.json` | `e066b042b4ac29fc2677179781b5c07d9aa13da9` | BSD-2-Clause (`jsonpath-cts/LICENSE`) |
| `overlay-spec/schema-tests/` | [OAI/Overlay-Specification](https://github.com/OAI/Overlay-Specification): `tests/` | `be39b56020da12b8db56080da90fecb470701831` | Apache-2.0 (`overlay-spec/LICENSE`) |
| `overlay-spec/compliant-sets/` | OAI/Overlay-Specification: `compliant-sets/` | the same | Apache-2.0 |
| `overlay-spec/examples/` | OAI/Overlay-Specification: `versions/1.2.0.md` | the same | Apache-2.0 |

| `yaml-test-suite/` | [yaml/yaml-test-suite](https://github.com/yaml/yaml-test-suite): the `data` branch, as one file | `6ad3d2c62885d82fc349026c136ef560838fdf3d` | MIT (`yaml-test-suite/LICENSE`) |

`yaml-test-suite/suite.json` has one entry for each case: its id, its
name, `in.yaml`, `in.json` when the case has one, and whether the case
has an `error` file.

`schema-tests/v1.2/` is `tests/v1.2-dev/` of the repository.

`examples/` has the examples of version 1.2.0 as files. Five of them
have a source document and a result in the specification. `targeted/`
is not one of the five: it joins the "Targeted", "Wildcard" and "Array
Modification" examples, which have no source document there, with a
document and a result that are written for this crate.

## Get a newer copy

1. Copy `cts.json` from a newer commit of the test suite.
2. Copy `tests/` and `compliant-sets/` from a newer commit of the
   specification.
3. Change the commits in the table.
4. Run `cargo test --release`. `tests/overlay_spec.rs` has the number of
   files in each folder.
