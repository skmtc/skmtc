# gen-cli: requirements

Status: draft spec, 2026-11-07. Nothing is built.

## 1. Summary

`@skmtc/gen-cli` turns each operation of an OpenAPI document
into one command of a command-line program. The generated code uses
[commander](https://github.com/tj/commander.js) to parse arguments and print
help, `fetch` to send requests, and gen-zod schemas to check parameters
before a request goes out.

Skmtc maps data to objects, and objects to code. The data is the operation,
with its `x-forge-*` extensions and its enrichments. Producer constructors
build objects from it: a command holds its arguments, its options and its
action. `toString()` renders those objects as commander code. Nothing reads
command data at run time to build commands.

The request, the help text, `--dry-run` and `--schema` all come from the same
producers, so they cannot disagree.

Code that has nothing to do with the API (output, auth, body parsing, dry
runs, prompts, exit codes) is not generated. It is copied from `cf`'s
`src/lib`, adapted, and kept in the project as base files (§6.2).

Command settings (names, groups, hidden commands, confirmation, parameter
overrides, sensitive values) come from two sources: the `x-forge-*`
extensions in the document, and Skmtc enrichments in `skmtc.config.json`. When both
set the same setting, the enrichment wins (§4).

## 2. Sources

| Source | What it gave |
| --- | --- |
| `skmtc-root/forge/src/lib.rs` | Groups, methods and the `x-forge-*` annotations |
| `skmtc-root/forge/src/name.rs` | Word splitting for names |
| `skmtc-root/forge/rfcs/mcp.md` | One tool per method, the request rules |
| `skmtc-root/forge/packages/fern-forge/README.md` | `x-forge-params`, `x-forge-epilogue`, `x-forge-commands` |
| [Forge launch post](https://blog.cloudflare.com/forge-open-source-generation-pipeline) | The CLI is the first Forge target; outputs chain; handwritten commands sit beside generated ones |
| `cf` v1.0.0-beta.5 help output | The command shape: positionals, `--dry-run`, `--force`, `cf schema` |
| `gen-effect-http` | Operation projection, peer schemas through `insertNormalizedModel` |
| `gen-msw` | Each subject gets or creates its parent and adds itself: `findDefinition ?? defineAndRegister`, then `add` |
| [`cloudflare/cf`](https://github.com/cloudflare/cf) `packages/cli` | The generated layout: one file for each command, one `index.ts` for each group that imports its direct children. The handwritten runtime in `src/lib`, which becomes our base files |

The open-source Forge repo has no CLI target. A Forge plugin in
`cloudflare/cf` (`packages/cli/generator/plugin`) builds the `cf` CLI. This
spec takes the naming model from Forge, and the command shape and file layout
from `cf`.

## 3. Goals and non-goals

### Goals

- **G1** `skmtc generate` and the base files give a CLI that runs. The only
  other hand-written file is a short `bin.ts`.
- **G2** Commands follow the structure of the API:
  `<bin> <group>... <command> <positionals> --options`.
- **G3** A document with `x-forge-*` extensions gives the same command tree
  that Forge gives for `cf`. The same settings as enrichments give the same
  tree.
- **G4** A document with no extensions and no enrichments still gives a
  usable tree. Names come from method and path.
- **G5** Agents can use it: JSON output, compact when piped, `--dry-run` on
  every command, `--schema` on every command, fixed exit codes.
- **G6** Handwritten commands can sit beside generated commands.

### Non-goals for v1

- Interactive forms. Prompts for missing input (confirmation is the only
  prompt).
- Auth profiles, keychains, OAuth login flows.
- Automatic pagination (`--all`).
- Command search. Shell completion.
- Response validation. Request body validation (see §8, gap 4).
- Argument models that differ from the operation (`x-forge-args`).
- The method lists inside `x-forge-commands`. They name operations by
  `operationId` (R4). Only group descriptions and epilogues are read.
- Loading a group only when it is called. It needs dynamic imports, which
  lang-typescript does not write yet (§8, gap 1).
- A `schema <command path>` command with a catalog of every command, as `cf`
  has. v1 has `--schema` on each command instead (R39).
- Packaging (npm `bin`, `deno compile`).

## 4. Settings: `x-forge-*` extensions and enrichments

Each command setting has three sources:

1. An enrichment in `skmtc.config.json`. A valibot umbrella in
   `src/enrichments.ts`, with the `generator` and `subject` scopes. The
   `stack` scope is not declared. The subject key is `[path][method]`.
   Enrichments are the preferred source.
2. An `x-forge-*` extension in the document, with the meaning that Forge
   gives it (`forge/src/lib.rs`, `forge/packages/fern-forge/README.md`).
3. A vendor key in the document that Forge maps to an `x-forge-*` key:
   Fern's `x-fern-*` and Cloudflare's `x-sensitive` (§4.1).

The generator reads the extensions and the vendor keys for compatibility
with Cloudflare's CLI generator.

**R0** For each setting, the first source that is present wins: the
enrichment, then the `x-forge-*` extension, then the vendor key, then the
default. A source wins setting by setting, not as a whole. Example: an
enrichment `name` with no enrichment `group` keeps the group from
`x-forge-group-name`, or else from `x-fern-sdk-group-name`.

One valibot schema for each setting checks both sources. The two sources
are treated differently when a value has the wrong type:

- An extension value comes from the document, which is external data. The
  value is left out, the command logs a warning, and the manifest records
  `warning` for it. Forge treats a wrong `x-forge-*` value as an error;
  here a bad value must not stop generation.
- An enrichment value comes from the consumer's `skmtc.config.json`. It is an
  error, and an error during generation fails the run (§7.5).

| Setting | Extension (where Forge reads it) | Enrichment | Scope | Effect |
| --- | --- | --- | --- | --- |
| Group path | `x-forge-group-name` (operation) | `group` (dotted string) | subject | R3 |
| Command name | `x-forge-method-name` (operation) | `name` | subject | R3 |
| Skip | `x-forge-skip` (operation): not read | none | | There is no document-level skip. The consumer chooses the operations with `skmtc.config.json` `include` or `skip`. `isSupported` checks structure only |
| Hidden | `x-forge-hidden` (operation) | `hidden` | subject | Callable, not listed in help |
| Availability | `x-forge-availability` (operation) | `availability` (`alpha`, `beta`, `preview`, `generally-available`, `deprecated`, `legacy`) | subject | Label in help (`[beta]`) |
| Confirmation | `x-forge-require-confirmation` (operation) | `confirm` (sentence) | subject | Prompt; `--force` skips it (R21) |
| Epilogue | `x-forge-epilogue` (operation) | `epilogue` | subject | Text after the command help |
| Parameter overrides | `x-forge-params` (operation, by parameter name) | `parameters` (by wire name) | subject | Table below |
| Property overrides | `x-forge-params` (operation, an entry that names no parameter) | `properties` (by property path) | subject | Below the table |
| Parameter name | `x-forge-parameter-name` (parameter) | `parameters.<wire>.name` | subject | Positional or option name |
| Property name | `x-forge-property-name` (body property schema) | `properties.<property>.name` | subject | Body field option name |
| Sensitive | `x-forge-sensitive` (parameter schema, property schema, or next to its `$ref`) | `parameters.<wire>.sensitive`, `properties.<property>.sensitive` | subject | `<redacted>` in `--dry-run` and error output |
| Group help | `x-forge-commands`, `x-forge-group-info` (document root) | `groups` (by dotted group path, of `{ description, epilogue? }`) | generator | R37 |
| Program name | none | `bin` | generator | R25 |
| Program description | none (`info.description` is the default) | `description` | generator | R25 |
| Environment prefix | none | `envPrefix`, a setting of `@skmtc/gen-sdk` | generator | R27 |
| Credential variables | none | `auth` (by scheme name, of `{ env?, usernameEnv?, passwordEnv? }`), a setting of `@skmtc/gen-sdk` | generator | R28 |
| Security | `security` (document, operation) | `security` (alternatives of scheme names), a setting of `@skmtc/gen-sdk` | generator | R28: replaces every operation's |
| Context parameters | none | `contextParameters` (by wire name, of `{ option, short?, env, description? }`) | generator | R8 |
| Scope parameters | none | `scopeParameters` (by wire name, of `{ id, scopes: [{ value, context }] }`) | generator | R8a |

Spec authors control `x-forge-*` values, as they control `operationId`. The
difference: the only purpose of these extensions is to name and shape SDK and
CLI members, and the Cloudflare spec (3,500 operations) uses them. A consumer
who disagrees with a value overrides it with an enrichment.

### 4.1 Vendor keys, and the enrichment defaults

The generator reads the vendor keys as `forge normalize` maps them. It does
not change the document. Generation reads them directly, so a document with
vendor keys gives the same CLI with or without enrichments.

The generator's `toEnrichmentDefaults` gives each supported operation its
enrichment defaults: the settings of the table above as a subject
enrichment, from the native `x-forge-*` key, else from the vendor key.
`skmtc describe` reports them. They show the consumer what the document
gives. The consumer changes a setting with an enrichment in
`skmtc.config.json`, which wins (R0).

One class reads the keys of an operation for both: `CommandDocument`. So
generation and the enrichment defaults cannot disagree.

| Vendor key | Object | Native key it maps to |
| --- | --- | --- |
| `x-fern-sdk-group-name` (a string, or an array of names) | operation | `x-forge-group-name` |
| `x-fern-sdk-method-name` | operation | `x-forge-method-name` |
| `x-fern-availability` | operation | `x-forge-availability` |
| `x-fern-parameter-name` | parameter | `x-forge-parameter-name` |
| `x-fern-property-name` | body property schema | `x-forge-property-name` |
| `x-sensitive` | parameter or property schema | `x-forge-sensitive` |

When both keys are set, the native key wins, as in Forge. Forge also maps
`x-fern-ignore` to `x-forge-skip`, and `x-fern-type-name` and
`x-stainless-skip` on schemas. This generator reads none of those native
keys, so it does not map them. There is no document-level skip: the
consumer chooses the operations with `skmtc.config.json` `include` or `skip`.

A parameter override (`parameters.<wire>` or `x-forge-params.<name>`) has
these optional keys. They follow `x-forge-params`:

| Key | Type | Effect |
| --- | --- | --- |
| `name` | string | Positional or option name |
| `short` | one letter | Short option, as `-z` |
| `description` | string | Help text |
| `default` | scalar or `null` | Sent when the option is not given. A schema default is not sent (R12). `null` is no default, as `cf` reads it: none is sent, and help shows none |
| `hidden` | boolean | Not listed in help |
| `required` | boolean | Required even when the document says optional |
| `choices` | scalar array | Allowed values |
| `array` | boolean | Repeatable option |
| `positional` | boolean | `true` turns a query parameter into a positional. `false` turns a path parameter into an option |
| `fromFile` | `binary`, `base64` or `json` | The value is `@path`, read in that format |
| `sensitive` | boolean | `<redacted>` in `--dry-run` and error output |

R0 applies key by key: `parameters.<wire>.name` wins over
`x-forge-params.<name>.name`, which wins over `x-forge-parameter-name`.

A body property override (`properties.<property>`) has `name`, `short`,
`description`, `default`, `hidden`, `required`, `choices`, `fromFile` and
`sensitive`. Each key has the effect it has on a parameter. The key is
the property's path in the body, joined with `.`: `location.lat` for a
property inside `location` (R17). On an object that is flattened, `name`
and `hidden` apply: `name` renames the object's words in each flag inside
it, and `hidden` hides each option inside it. On the extension side, an
`x-forge-params` entry that names no parameter is the override of the body
property with that name. `x-forge-property-name` and `x-forge-sensitive` on the
property schema give `name` and `sensitive`, or else the vendor keys
`x-fern-property-name` and `x-sensitive` (§4.1). The enrichment defaults
show these two for top-level properties only. Generation reads them for
nested properties too.

Other ideas from Forge:

| Forge idea | Forge source | In this generator |
| --- | --- | --- |
| `Name` words | `src/name.rs` | `CliWords`: same splitting rules, kebab-case |
| Request rules | `rfcs/mcp.md`, "The request" | The same rules in the request base file (§6.2) |

One difference: Forge drops an operation that has no group name or no method
name. This generator makes both from method and path (G4).

## 5. Command surface

### 5.1 Names

- **R1** A command path is `<group words...> <command words>`. Each name is
  kebab-case.
- **R2** Words split as in Forge `Name`: at `-`, `_`, other characters that
  are not letters or digits, and changes of case. A digit stays with the word
  before it. All words are lower case. `getByID` is `get-by-id`. `ipv4_cidr`
  is `ipv4-cidr`.
- **R3** The group path and the command name follow R0: the subject
  enrichment (`group`, `name`), then the extension (`x-forge-group-name`,
  `x-forge-method-name`), then method and path (§5.2). A group name is a
  dotted string or an array, as in Forge.
- **R3a** Aliases. When an operation has aliases, it is one command for
  each alias, and its own command is not made. The aliases are the subject
  enrichment's `aliases`, else the document's `x-forge-aliases`. The
  enrichment defaults (§4.1) list them. As in Forge, each alias has its own group, name,
  availability, `hidden`, confirmation, epilogue, parameter overrides and
  body property overrides. It takes none of the operation's. An entry
  without a group or a name, or that is not an object, is no command. `[]`
  makes no command. All the alias commands send the same request. Example:
  `PATCH .../instances/{id}/status` is `workflows instances pause`,
  `resume`, `terminate` and `restart`. Each one has `status` as a hidden
  option with its own default, so `pause` sends `status: pause`. `cf` does
  not read these overrides on an alias: its `pause` asks for the status.
- **R4** Never read `operationId`.
- **R5** When two operations give the same command path, the second one is an
  error, so the run fails (§7.5). The manifest records which command failed.
  To fix it, add an `x-forge-*` extension, or a `group` or `name` enrichment.
- **R6** When a group name is the same as a command name in the same parent
  group, the second one to arrive is an error, so the run fails (§7.5). The
  parent's `claim` checks this during generation (§7.2), and the error says
  how to rename one of the two.

### 5.2 Names from method and path

The group path is the static segments of the path, in order. A parameter
(`{id}`) is not a word. The command name comes from the HTTP method:

| Method | Path ends with a static segment | Path ends with a parameter |
| --- | --- | --- |
| GET | `list` | `get` |
| POST | `create` | `create` |
| PUT | `update` | `update` |
| PATCH | `edit` | `edit` |
| DELETE | `delete` | `delete` |
| HEAD | `head` | `head` |

Action rule: a POST whose last segment is static and comes after a parameter
is an action. Example: `/databases/{id}/query`. The last segment is the command
name, and the group path stops before it.

| Operation | Command |
| --- | --- |
| `GET /databases` | `databases list` |
| `GET /databases/{database_id}` | `databases get <database-id>` |
| `POST /databases/{database_id}/query` | `databases query <database-id>` |
| `GET /databases/{database_id}/tables` | `databases tables list <database-id>` |

`OPTIONS` and `TRACE` are not supported. The path `/` has no group, so its
commands are at the root.

### 5.3 Positionals

- **R7** As in `cf`, a command's one positional is its subject: the last
  path parameter that is not a context parameter (R8). A `list` or `bulk…`
  command acts on no single item, so it has none. Every other path parameter
  names a parent of the item and is a required option:
  `tunnels connectors get <connector-id> --tunnel-id …`. The name is the
  override `name` (R0), else the wire name in kebab-case: `connector_id` is
  `<connector-id>`. The override `positional` wins either way: `true` makes
  another path parameter, or a query parameter, a positional (after the path
  parameters, in path-template order); `false` makes the subject an option.
  As in `cf`, a parameter with an override `default` is never a positional:
  the default fills its path segment. Example: `ai-search multi-search
  --namespace`, which is `default` when it is not given.
  `cf`'s Worker name (`--worker`) is a Cloudflare convention, not generated.
- **R8** Context parameters. A path parameter that is in the generator
  enrichment `contextParameters` is not a positional or a command option.
  Its value comes from a global option, then from an environment variable.
  Example, as in `cf`: `account_id` comes from `--account`, then
  `CLOUDFLARE_ACCOUNT_ID`. When both are missing, it is a usage error. As
  in `cf`, a query parameter with that name is an ordinary option: the
  `zone_id` filter of `accounts logs audit list` is `--zone-id`, and
  `CLOUDFLARE_ZONE_ID` does not fill it.
- **R8a** Scope parameters. The generator enrichment `scopeParameters`
  names a pair of path parameters: one takes the name of a scope, and the
  other takes the value of that scope's context parameter (R8). A path with
  both parameters of a pair has no positional or option for them. The
  first scope is the default. Another scope is used only when its context
  option is on the command line. Its environment variable is not read. The
  help tells how the scope is chosen. Example, as in `cf`:
  `/{account_or_zone}/{account_or_zone_id}/rulesets` sends
  `/accounts/<account>/rulesets`. With `--zone z1`, it sends
  `/zones/z1/rulesets`. `CLOUDFLARE_ZONE_ID` does not change the scope.
- **R9** An empty positional is a usage error (Forge rule).

### 5.4 Options

- **R10** Each query and header parameter is an option, `--<kebab-name>`.
  The parameter override can set the name, a short letter, the description
  and `hidden`.
- **R11** The resolved schema sets the kind of value. The overrides
  `choices`, `array` and `fromFile` replace the kind:

| Schema | Option |
| --- | --- |
| string | `--name <value>` |
| string enum | `--name <value>`, with choices |
| integer, number | Read as a number. A value that is not a number is a usage error |
| boolean | `--name`, and also `--no-name` when the default is `true` |
| array of scalars | Repeatable: `--id a --id b` |
| object with properties, in a body | One option for each property inside it (R17) |
| object, union, array of objects | JSON text, or `@path/to/file.json` |
| union whose members all have one type | That type, as cf reads it: `--parent-id null` sends the string `null`. When each member is a string enum, the choices are the values of all of them |
| other union with a string member | As a union. Text that is not JSON is the string: `--mode auto`. To send the string `5`, type `'"5"'` |
| no type (any value) | As a union with a string member. In a body, R17 gives it no option |

- **R12** A parameter is required when the document or the override says so.
  Help shows the schema default, and the CLI does not send it. The CLI sends
  an override `default` when the option is not given.
- **R13** A deprecated parameter stays. Help shows "(deprecated)".
- **R14** Header parameters:
  - `Authorization` is dropped. Auth is global (§5.7).
  - `Accept` is dropped. The response gives it.
  - `Content-Type` is an option with choices only when the body has more than
    one media type.
  - Cookie parameters are ignored.
- **R15** Name clashes. When an option name is the same as a built-in option
  (`--help`, `--body`, `--dry-run`, `--force`, `--base-url`, a context
  option), the option gets a location suffix: `--force-query`,
  `--accept-header`. When a header option has the name of a query option,
  the header option gets `-header`. A `name` override that clashes is a
  failure of that command, recorded in the manifest.

### 5.5 Request body

- **R16** Each command that has a body has `--body <json|@file|->`. The value
  is inline JSON, a file, or `-` for stdin. As in cf, `--body` is the whole
  body: when it is given, the field options are left out ("bypasses
  individual flags"), so there is one way to send each value. The body
  check (R36) still checks it; cf has no check.
- **R17** Field options. When the body is a JSON or form object with
  properties, each property that is not `readOnly` is also an option, with
  the kinds of R11. Without `--body`, the field options build the body. The
  property override (R0) can rename it or mark it hidden, required or
  sensitive.
  - A property that is an object with properties is flattened, as cf does:
    each property inside it is an option named after both
    (`--location-lat`), and the object has no option of its own. The
    object's words come from the override name, else
    `x-forge-property-name`, else its name.
  - Flattening stops at four levels: an object at the fourth level takes JSON
    (`--settings-a-b-c`). cf gives no option there.
  - A union (`oneOf` or `anyOf`) with an object member is flattened as R17b
    says.
  - A map (`additionalProperties` only), an object with no properties, a
    union with no object member and an array stay one option that takes
    JSON.
  - A property whose name has one of `/ ~ . [ ] { } ( )` has no option, as
    in cf: it is set with `--body`.
  - A property with no type (any value) has no option, as in cf: it is set
    with `--body`.
  - A nested option sets its key inside its object, next to the keys of the
    other options of that object.
  - A nested property is required in the body when its object requires it
    and the object is itself required. The body check (R36) still requires
    it once its object is given, and names the option as cf's generated
    commands do: `--source-address is required when any --source-* flag is
    set`, when another of the object's options was given.
  - In a union body (R17a), an option that conflicts with an object
    conflicts with each option inside it.
- **R17a** A union body (`oneOf` or `anyOf`: core parses both as one union)
  gets the field options of every object member, as cf's generator reads it.
  A union of unions is one choice among all their members, to a depth of 3.
  A property takes its schema from the first member that has it. When each
  member that has it gives a string enum, its choices are all the values
  together, as cf's `mergeEnumSchemas` merges them. A property is required
  only when every member requires it. When a member requires a
  property, the members are distinct shapes: an option conflicts with each
  option that no member has together with it (`.conflicts([...])`, a usage
  error). Properties next to a `oneOf` or `anyOf` are in each member, because
  core merges them in, so they conflict with nothing.
  - When the property is an object in several members, its options are the
    properties of each member's object together, as cf's `deepMergeObjects`
    gives them. In `hyperdrive create`, `integration` is an empty object in
    one member and has 6 properties in the other: it gets 6 options, not one
    that takes JSON.
  - An option that is in fewer members than its top-level property conflicts
    and needs by the members that have its whole path, as cf's `hasProperty`
    and `requiredProperty` read them: `--integration-provider` conflicts with
    each `--origin-*` option and needs `--integration-database-name`. An
    object that is the same in each member gives its required options by the
    body check (R36), as cf's group check does.
  - An option whose top-level property only some members have needs the
    same way. An optional object that the option is inside is given. In
    `workflows instances restart`, only one member has `from`, and `from`
    requires `name`: `--from-count` needs `--from-name`, as in cf.
- **R17b** A body property that is a union (`oneOf` or `anyOf`) with an
  object member gets the options of its object members, as R17a reads a
  union body, named after the property (`--value-pool-id`), as cf's
  generator does for a `oneOf`. An `anyOf` is read as a `oneOf` is, here and
  in R17a. cf does not flatten an `anyOf`: it gives options only to the
  properties written next to one. The words
  come from the override name, else `x-forge-property-name`, else
  `x-fern-property-name`, else the name (`--sink-config-bucket`).
  - An option conflicts with the options of the members that do not have it,
    and with the conflicts of the property itself.
  - When an object property is in several members, its options are the
    properties of each member's object together, as in R17a. In `r2
    super-slurper jobs create`, `source.secret` has other keys in the S3 and
    GCS members, so it gets `--source-secret-access-key-id` and
    `--source-secret-client-email`.
  - As cf's `oneOfConstraints`, each option inside the union property
    conflicts and needs by the union's own members, at any depth. The
    generator reads "required" inside the union, not in the body. In `workers-vpc services
    create`, `--host-hostname` needs `--host-resolver-network-tunnel-id`,
    and that option conflicts with `--host-ipv4`.
  - When every member that has an option requires another one that not
    every member requires, the option needs it (cf's `.implies`). Without
    `--body` giving it, the run fails before the body check, in yargs' words
    as cf has them: `Implications failed:` and ` value-cf -> value-enabled`,
    one line each. An implied object with options of its own is left out.
  - When a member is not an object with properties (a string, as most of
    Cloudflare's zone setting values are), the property gets no option of
    its own, as in cf. Such a value is set with `--body`:
    `--body '{"value":"on"}'`.
- **R17c** To get cf's options for an `anyOf`, the consumer sets core's
  `skmtc.config.json` `parse.anyOf: unknown` (`notes/parse-config`). The
  generator reads no setting of its own for this. Core then parses an `anyOf`
  of two or more members, one of which is not a single value, as any value,
  and keeps the keywords next to it:
  - An `anyOf` body gets no field options: `cache purge` takes `--body`
    only. Properties written next to the `anyOf` keep their options:
    `stream videos copy --input`.
  - An `anyOf` body property has no option (R17: no type).
  - An `anyOf` of single values (`integer` or `string`) stays a union and
    keeps its one option (R11), as cf gives it one flag:
    `spectrum apps create --origin-port`.
  - A `oneOf` is not changed. With `system.anyOf: union` (the default), an
    `anyOf` is flattened as a `oneOf` is (R17a, R17b).
- **R17d** Body positionals. As in `cf`, an `x-forge-params` entry, or a
  `properties` override, with `positional: true` makes a top-level body
  property a positional. It comes after the parameters' positionals. Only a
  string, a number or a list of them can be one. A list takes the rest of
  the arguments: `registrar registrations check <domains...>`. The value
  goes in the body: `ai-search search <instance-id> [query]` sends
  `{"query": …}`. The positional is required when the body requires the
  property. The entry's description is the positional's help.
- **R17e** No option. A `properties` override with `option: false` gives the
  property no option, and no option to anything inside it. Its value goes
  in `--body`. The key is the property's path: `rule` or
  `recording_config.storage_config.bucket`. The types and the body check do
  not change. The Cloudflare harness sets these overrides to read
  properties next to a `oneOf` (edge case U10) as `cf` does. At the top of
  a body, the properties of the members get no option. Inside a property,
  the properties next to the `oneOf` get no option. The members' properties
  with no type get none too.
- **R18** As in `cf`, a property with the name of a parameter has no field
  option. Its value goes in `--body`. The other properties keep their
  options. Forge gives such a body no field options at all. When the body
  is not an object or a union of objects, there are no field options, and
  `--body` is the only input.
- **R19** Media types:

| Media type | Input |
| --- | --- |
| `application/json`, `*/*+json` | `--body` as JSON, field options |
| `application/x-www-form-urlencoded` | Field options, `--body` as a JSON object |
| `multipart/form-data` | Field options. A `format: binary` field takes `@path` and sends a file part. As in cf, an object is one option that takes JSON, not one option for each property inside it, and is sent as one part. As in cf, a file part with a `.` in its name has an option: the `_` or `.` at its start goes, and each `.` is a word break (`_worker.bundle` is `--worker-bundle`) |
| `application/octet-stream`, `text/*` | `--body @file` or `--body -` only. Sent as it is |
| Any other | The operation is not supported |

- **R19a** A raw body that can also be a form. As in `cf`, a body can have
  a raw default and also `multipart/form-data`. One part of the form has
  the raw schema (the same `$ref`). Then each other part of the form is an
  option. `--body` alone sends the raw bytes. When the user also gives a
  part option, the CLI sends the form. `--body` is then the part that has
  the raw schema. Example: `kv keys put k --body @value.txt --metadata
  '{"a":1}'` sends `value` and `metadata` as two parts.
- **R20** When the body has more than one media type, `--content-type`
  selects one. The default is the first JSON type. A raw type takes a file,
  and any other type takes JSON or the body options. With a raw type next to
  a default type that is not raw, `--body` is a file that is sent as it is,
  and the body options are not read. The SDK's request function takes the
  value or the bytes (`body: NewScript | Blob`), and sends bytes as the raw
  type. Only the first raw type is a choice.

### 5.6 Safety

- **R21** A command needs confirmation when it has a confirmation sentence
  (the `confirm` enrichment, else `x-forge-require-confirmation`), or the
  method DELETE. An empty sentence still needs confirmation, as in Forge.
- **R22** To confirm, the CLI shows the `confirm` sentence (when there is
  one) and the method and URL, with secrets masked. Then it asks y/N on the
  TTY, and the default is no. The URL includes the base URL, so the question
  shows which API gets the request. `-f, --force` skips the question;
  `--quiet` does not. With no TTY and no `--force`, the CLI refuses and
  exits with code 4. Each answer that is not yes, Ctrl+C included, also
  exits with code 4.
- **R23** Each command has `--dry-run`. It prints the request as JSON
  (method, URL, headers, body), sends nothing, and exits with code 0.
  Credentials and sensitive values (R10, R17) print as `<redacted>`, as in cf.
- **R24** `--dry-run` does not ask for confirmation.

### 5.7 Program, base URL and auth

- **R25** The program name is the generator enrichment `bin`, else
  `info.title` in kebab-case. `--version` prints `info.version`. The program
  description is the generator enrichment `description`, else
  `info.description`. A document's `info.description` is often written for a
  docs site, as Cloudflare's is.
- **R26** The base URL is the first of: `--base-url`, `<PREFIX>_BASE_URL`,
  `servers[0].url` with the defaults of its variables. A relative server URL
  with no override is a usage error.
- **R27** `<PREFIX>` is the generator enrichment `envPrefix` of
  `@skmtc/gen-sdk`, else `info.title` in upper snake case. The SDK reads the
  variables, so the setting is the SDK's.
- **R28** Auth comes from `components.securitySchemes`. The operation's
  `security` selects the schemes, else the document's `security` does:

| Scheme | Environment variable | Sent as |
| --- | --- | --- |
| http bearer, oauth2, openIdConnect | `<PREFIX>_TOKEN` | `Authorization: Bearer <token>` |
| http basic | `<PREFIX>_USERNAME`, `<PREFIX>_PASSWORD` | `Authorization: Basic <base64>` |
| apiKey | `<PREFIX>_API_KEY` for one scheme, `<PREFIX>_<SCHEME>` for more than one | A header or a query parameter, by the scheme's `in` and `name` |

The CLI sends the first alternative whose credentials are all set. Two
generator enrichments of `@skmtc/gen-sdk` change what the document gives:

- `auth` names a scheme's variables in place of the defaults above:
  `{ "api_token": { "env": "CLOUDFLARE_API_TOKEN" } }`. It takes `env`, or
  `usernameEnv` and `passwordEnv` for basic.
- `security` replaces the security of the document and of every operation,
  `security: []` included. It is a list of alternatives, each a list of scheme
  names sent together: `[["api_token"], ["api_email", "api_key"]]`. Use it when
  the document is wrong. On 1,079 Cloudflare operations, one requirement asks
  for the token, the email and the key at once, so a token alone sends nothing.

A scheme name in `auth` or `security` that is not in
`components.securitySchemes` fails each request function of the SDK, and so
each command, with the name in the message.

- **R29** In v1, credentials come only from the environment. There is no
  `--token` option, because shell history keeps options.
- **R30** A missing credential does not stop the request. The CLI prints the
  API's 401 response and exits with code 1.

### 5.8 Output and exit codes

- **R31** A 2xx response with a JSON body goes to stdout. It is indented when
  stdout is a TTY, and on one line when it is not.
- **R32** A 2xx response with no body writes nothing to stdout.
- **R33** A 2xx text body goes to stdout as it is. A binary body goes to
  stdout as bytes. When stdout is a TTY, the CLI does not write the bytes. It
  tells the user to redirect stdout and exits with code 2.
- **R33a** As in `cf`, a command whose success response is binary has
  `--text`. With it, the CLI writes the body as UTF-8 text, also to a TTY.
  The success response is binary when one of its media types is in cf's
  list (`application/octet-stream`, `application/pdf`, `application/zip`,
  `application/vnd.google.protobuf`, `application/vnd.tcpdump.pcap`,
  `multipart/form-data`), or is an `image/` or `audio/` type. On such a
  command, `text` is a built-in option name (R15). On other commands, a
  `text` parameter keeps `--text`.
- **R34** A response that is not 2xx writes `{ "status": <n>, "body": <body> }`
  to stderr. A JSON body is parsed first.
- **R35** Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | Success, or `--dry-run` |
| 1 | The API answered with a status that is not 2xx |
| 2 | Usage or validation error. stderr lists each problem by option or positional name |
| 3 | Network error: no response |
| 4 | Confirmation refused, or not possible |
| 130 | A question for a missing value was cancelled (ctrl+c or esc), as in cf |

- **R36** Before a request, the CLI checks the parameters with the gen-zod
  params schema. The path of each zod issue maps back to its option or
  positional name. A parameter of a `readOnly` type is in the schema like
  any other: `readOnly` is for a property of a body, and core's
  `toParametersObject()` gives no `readOnly` property. It also checks a JSON, form or multipart body, as it is
  sent, with the gen-zod body schema: a `$ref` body is the peer's named
  model, and an inline one renders beside the command. A body issue maps
  back to its field option, else to `--body`. Each problem reads in cf's
  words (`@/cli/lib/problems.ts`): a missing option as in cf's generated
  commands (`--name is required (or pass --body with this field set).`; a
  parameter: `--page is required`).

  A union body that matches no member names the problems of the member
  that the body came closest to: the member with the fewest problems. Of
  equal members, the first one counts. Example:
  `--tls-settings-cert-verification-mode is required when any --tls-settings-* flag is set`.
  A union with no member problems
  says `--body must match an allowed shape`.

  As in cf, a required body option of text or enum kind that is missing is
  asked for first, when there is no `--body` and no `--dry-run`, and the
  body is required or one of its options was given: on a terminal, a text,
  masked (a sensitive option) or pick-one question, its description as the
  question (each such option carries `prompt`); with no terminal, a
  sensitive one is read from piped stdin. One that was not asked reads as
  cf's prompts say it: `--name is required. Pass --name <value> or run
  interactively.`, `… Pipe the value via stdin, pass --token <value>, or run
  interactively.`, `--kind is required (one of: a, b). Pass --kind <value>
  or run interactively.`. A cancelled question exits 130.

  Without `--body`, the options a nested
  object requires that are missing, when another of its options was given,
  are one line, `--a, --b are required when any --group-* flag is set`: each
  nested body option carries its object's words (`group`). A required
  object that is missing names each option it requires (each body option
  carries `required`). A value that does not fit reads as in cf's
  `schema-flags.ts` (`--name must be a string`, `--code must be at least 2
  characters`, `--kind must be one of: a, b`, `--body must match an allowed
  shape`). A problem cf has no words for keeps zod's message after a colon.
  A raw body has no check.

### 5.9 Help and schema

- **R37** Group help shows the description and epilogue of the group: the
  generator enrichment `groups`, else the root `x-forge-commands` and
  `x-forge-group-info` (R0). Commands are sorted by name. Hidden commands are
  not listed.
- **R38** Command help shows: the summary (else the first line of the
  description), the description, the positionals, and the options with kind,
  choices, default, "(required)" and availability label. Then the epilogue
  (R0), when there is one. Then `Runs: METHOD /path`, so a reader can find
  the operation in the API docs. The last line is
  `To see the request, run <command> --schema`.
- **R39** Each command has `--schema`. It prints the request that the command
  sends, as JSON: method, path, positionals and options with location and
  wire name, body media types, confirmation and availability. It needs no
  positionals: it prints and exits while the arguments are parsed, as
  `--help` does. The producers that render the request code also render this
  JSON, so the two cannot disagree.
- **R40** Root help tells agents to run `<command> --schema` to see a
  request, as `cf` tells them to run `cf schema`.

### 5.10 Handwritten commands

- **R41** The generated program exports `cli`, the root command. A
  handwritten `bin.ts` imports it, adds its own commands, calls
  `cli.loadCalled` (R42), and calls `parseAsync`. No generated file imports
  `bin.ts`.
- **R42** The program's children load on demand, as in `cf`. The root index
  does not import them. The program is a `LazyProgram`, a commander `Command`
  from the base file `lazy.ts`, and each child is one `.addLazyChild({...})`
  call in its chain: the child's name, its line in the root's help, whether
  it is hidden, and a loader that imports its file (`TsDynamicImport`).
  `loadCalled` parses the root's own options, loads the child the arguments
  call (`help <name>` loads `<name>`), and adds each other child by its name
  and help line only. So `cf --help` loads no child, and `cf d1 list` loads
  only `d1`. Levels below the program stay static. On Cloudflare's document,
  `cf --help` went from about 1.55 s to 0.60 s warm, with the same help text.

```ts fragment
// bin.ts: yours, not generated
import process from 'node:process'
import { cli } from '@/cli/index.generated.ts'

cli.command('login').description('Save a token').action(login)

await cli.loadCalled(process.argv.slice(2))
await cli.parseAsync()
```

```ts fragment
// src/cli/lib/lazy.ts: a base file, not generated
import { Command } from 'commander'

export type LazyChild = {
  name: string
  summary: string
  hidden: boolean
  load: () => Promise<Command>
}

export class LazyProgram extends Command {
  #children: LazyChild[] = []

  addLazyChild(child: LazyChild): this {
    this.#children.push(child)

    return this
  }

  async loadCalled(args: string[]): Promise<void> {
    const [first, second] = this.parseOptions(args).operands
    const called = first === 'help' ? second : first

    for (const child of this.#children) {
      if (child.name === called) {
        this.addCommand(await child.load(), { hidden: child.hidden })
      } else {
        this.command(child.name, { hidden: child.hidden }).description(child.summary)
      }
    }
  }
}
```

## 6. Output layout

### 6.1 Generated files

The layout follows `cf`: one file for each command, and one index file for
each group. Each index file imports only its direct children.

```
@/cli/
  index.generated.ts                    `cli`: the root command, with its global options, top-level groups and root commands
  d1/index.generated.ts                 group `d1`: its commands and subgroups
  d1/query.generated.ts                 command `d1 query`, with its gen-zod params schema
  d1/time-travel/index.generated.ts     group `d1 time-travel`
  d1/time-travel/restore.generated.ts   command `d1 time-travel restore`
```

The program's file has the same name as every group's: `index.generated.ts`.
Identifiers end in their kind, so a command never shares a name with a group
or with the program: `d1QueryCommand`, `d1Group`, `cli`.

All imports are static in v1, so `cli` loads every command file. `cf` loads a
top-level group only when it is called (`() => import('./d1/index.js')`).
That needs dynamic imports (§8, gap 1).

`d1/index.generated.ts`, as M1 writes it:

```ts fragment
import {Command} from 'commander'
import {d1ListCommand} from '@/cli/d1/list.generated.ts'
import {d1GetCommand} from '@/cli/d1/get.generated.ts'
import {d1TimeTravelGroup} from '@/cli/d1/time-travel/index.generated.ts'

export const d1Group = new Command('d1')
  .description("D1 databases.")
  .configureHelp({ sortSubcommands: true })
  .addCommand(d1ListCommand)
  .addCommand(d1GetCommand, { hidden: true })
  .addCommand(d1TimeTravelGroup);
```

`d1/list.generated.ts`, as M1 writes it. M2 adds two calls:
`.exitOverride(exitOnCommanderError)` after the description, and, last,
`.action(function () { return runAction(async () => { ... }) })`. The action
is code. It checks the values with the gen-zod schema of the parameters
(R36), reads the body and checks it with the gen-zod schema of the body, and
gets the request from the operation's request function in `@/sdk/`, which
`@skmtc/gen-sdk` writes. Then it prints the request (`--dry-run`), or sends it
and prints the response. `api`, with the base URL and the credentials, is the
SDK's `@/sdk/api.generated.ts`:

```ts fragment
import {Argument, Option, Command} from 'commander'
import {parseInteger} from '@/cli/lib/parse.ts'
import {printSchema} from '@/cli/lib/schema.ts'
import {z} from 'zod'

export const D1ListCommandParams = z.object({account_id: z.string(), name: z.string().optional(), page: z.number().int().optional(), ...});

export const d1ListCommand = new Command('list')
  .summary("[beta] List D1 Databases")
  .description("List D1 Databases")
  .addArgument(new Argument('<account-id>', ""))
  .addOption(new Option('--name <value>', "A database name to search for."))
  .addOption(new Option('--page <value>', "Page number. (default: 1)").argParser(parseInteger))
  .addOption(new Option('--order <value>', "Sort order.").choices(["asc","desc"]))
  .option('--dry-run', 'Print the request and send nothing.')
  .option('--schema', 'Print the request this command sends, and exit.')
  .on('option:schema', () => printSchema({"command":"d1 list","method":"GET",...}))
  .addHelpText('after', "\nRuns: GET /accounts/{account_id}/d1/database\nTo see the request, run: fixture-api d1 list --schema");
```

Commands and groups are added in the order they arrive (document order).
`sortSubcommands` sorts them by name in help (R37).

### 6.2 Base files

Code that has nothing to do with the API is not generated. It is copied from
`cf`'s `packages/cli/src/lib`, adapted, and kept in the project as base files:
"the hand-authored app tree the generated code imports" (`skmtc push
--base-files`). `cf` is licensed MIT or Apache-2.0, so each copy keeps `cf`'s
license notice.

| Base file | Does | Adapted from `cf` |
| --- | --- | --- |
| `@/cli/lib/run.ts` | `runAction` runs the action of a command, and gives each error its exit code (R35) | the generated handlers in `src/commands/_generated/` |
| `@/cli/lib/values.ts` | `contextValue` reads a context parameter from its global option, then its environment variable (R8). `chooseScope` gives the scope and its id (R8a). `checkArgs` checks the values with the params schema (R36) | the generated handlers in `src/commands/_generated/` |
| `@/cli/lib/problems.ts` | Writes each problem the params or body check finds in cf's words (R36) | the messages of cf's generated commands, and `src/lib/schema-flags.ts` |
| `@/cli/lib/request.ts` | Changes the SDK's request for the command line: `withSecrets` masks the sensitive parameters (R23), `encodedAs` writes the body in the media type of `--content-type` (R20), `withParts` puts a raw body in a form with its part options (R19a) | a stand-in |
| `@/sdk/lib/request.ts` | The SDK's base file, which `@skmtc/gen-sdk` names. Fills the path (R9), writes the query, adds headers and credentials from the environment (R28 to R30), keeps a masked copy for `--dry-run`, sends | `src/api/client.ts`, `fetch.ts`, `path.ts` |
| `@/cli/lib/output.ts` | JSON output, indented on a TTY (R31 to R34), with cf's Cloudflare envelope rule | `src/lib/output.ts`, `src/api/fetch.ts` (`unwrapEnvelope`) |
| `@/cli/lib/exit.ts` | Exit codes (R35), and `exitOnCommanderError` for commander's usage errors | `src/lib/cli-exit.ts` |
| `@/cli/lib/progress.ts`, `osc-progress.ts`, `interactive.ts`, `args.ts` | The spinner with a timer on stderr, OSC 9;4 terminal progress, the TTY and CI check, `--quiet` | the same files in `src/lib/` |
| `@/cli/lib/parse.ts` | Reads option values: numbers, repeatable lists, JSON and `@file` (R11). `parseJsonOrText` takes text that is not JSON as a string. A value that does not parse is a usage error. `parseFilePath` gives the path of a multipart file, and a path with no file is a usage error | a stand-in. `parseFilePath` follows `readFileForFlag` in `src/lib/input-validation.ts` |
| `@/cli/lib/schema.ts` | `--schema` output (R39) | a stand-in |
| `@/cli/lib/body.ts` | `readBody` reads `--body` (inline, `@file` or `-` for stdin), the whole body (R16). Without it, the field options build the body, each at its path (R17). It reads each file option into a file, and checks the body with its schema (R36). `readRawBody` reads a raw body from a file or stdin (R19). The SDK encodes the body. A required body with no input is a usage error | `src/lib/body-parser.ts`, `input-validation.ts` |
| `@/cli/lib/prompt.ts` | Asks y/N before a command that needs confirmation sends its request (R21, R22). The action asks after the `--dry-run` check (R24). Asks for a required body option that is missing, or reads a sensitive one from piped stdin (R36) | `confirmDelete`, `promptForRequiredField` and `promptForRequiredEnumField` in `src/lib/prompt.ts`, `dialog.ts` |

Generated code imports these from fixed paths, which are constants in the
generator's `src/paths.ts`. To change a path, clone the generator.

The base files live in the sandbox that holds this generator, at
`cli-sandbox/src/cli/lib/`, and the end-to-end test copies them from there.
Each copy keeps cf's MIT notice and names the cf file it comes from.

**The Cloudflare envelope.** Each Cloudflare API response has the shape
`{ success, errors, messages, result, result_info }`. cf prints `result`,
keeps `result_info` for lists, and treats `success: false` as a failure even
with a 2xx status. The sandbox targets the Cloudflare API, so its `output.ts`
keeps that rule. A body without the envelope prints as it is. A project for
another API removes the rule from its own copy.

**Not taken from cf:** telemetry, retries and timeouts, cf's session banner,
colors in JSON output, and the auth profiles of `cf auth`.

### 6.3 Runtime

The generated code and the base files run on Node 22+ and Deno 2. They use
web APIs (`fetch`, `URL`, `FormData`, `Blob`). They use `node:` modules only
for files, stdin, the TTY and exit codes. The generated code depends on
`commander` and `zod`. The base files also depend on `@clack/prompts` (the
spinner) and `ci-info`.

## 7. Generator structure

### 7.1 Rules for the generator code

- All logic is in producer constructors. `toString()` only reads fields that
  the constructor set. It interpolates them, and it can choose on one of them,
  for example `''` for an absent call.
- A value class (pure, no context) holds several facts about one thing: what
  the document says about a command, the settings of the program. A
  calculation that describes no thing is a function, named `to…` or `is…`.
  No function returns target code.
- A snippet is a part that can be absent, that repeats, that has kinds, or
  that registers an import. A call that is always there is a line in the
  template of its owner. A call that depends on one yes or no is a ternary
  there.
- A producer is one unit of the output that a reader can name: a command's
  summary, its options, its action. Each field is a thing in the output's
  domain, not a store of all the parts (`chain`).
- A variation is a subclass. One router function selects it once, with
  `ts-pattern` (`toCliValue`, `toBodyContent`, `toPropertyFields`). Use
  subclasses only when the kinds have different fields or behavior. When the
  only difference is one fact (`<name>` or `[name]`), use a field.
- Each call renders only itself, with no separator: `.description("...")`,
  never `\n  .description("...")`. The owner's `toString()` puts its fixed
  parts in order in a template literal, one call on each line.
- A call that can be absent holds its condition in its own constructor, and
  renders `''` when it is absent. The owner always builds it. The empty line
  that it leaves is correct code, and the consumer formats the output. The
  tests compare the output after `deno fmt` (`toFormatted`). This rule stays
  until core has a value for absence; that work is in progress (owner,
  2026-11-10).
- `List` is only for a real list: items of one kind, and the document sets
  how many. Build it in the constructor (`skmtc/tostring-purity`). An absent
  item in a real list can be `undefined`, which `List` drops.
- Read the document in one value class, and apply the overrides over it with
  one statement for each setting (`ParameterDocument`, `SchemaDocument`).
  Check an optional input one time: give it a default, such as
  `override = {}`.
- Keep the cyclomatic complexity of each function at 10 or less.
- Each schema in the output is a gen-zod definition, from
  `insertNormalizedModel`. Never render a schema by hand.
- Identity statics are pure functions of `(operation, enrichments, variant)`.
  Pass `variant` through.
- No `as`. No inline object types: use a named `type` with a one-line TSDoc.
  No nested ternaries. `toString` is a prototype method. Imports go only
  through `register`, including imports of base files.
- The generator writes commander code, not data for a runtime to read.
- `src/base.ts` has one projection base, for `CliCommand`. `CliGroup` and
  `CliProgram` extend `CliParent`, an accumulator registered with
  `defineAndRegister`. Its `claim` and `add` methods are the one exception to
  "constructor and `toString` only", as in gen-msw.

### 7.2 Composition

The entry does one thing for each operation:

```ts fragment
transform({ context, operation, variant }) {
  context.insertOperation({ projection: CliCommand, operation, variant })
}
```

Each command adds itself to its group. Each new group adds itself to its
parent. Nothing reads the document's operation list or the file list:

```
transform
  CommandDocument                           one for each operation: what the document's keys say about its command, and about each alias (§4, R3a)
  CommandPlace                              one for each command: where it sits, its groups and its name (R3, R3a, §4, §5.2)
  CommandSettings                           one for each command: how it behaves (R0, R3a)
insertOperation(CliCommand, options: { place, settings })
  CliCommand constructor
    options.place, options.settings         the parent, the names and the settings that the transform made
    CliSlot                                 first: finds or creates the group, claims the name (R6)
    CommandAbout                            summary, description, and the line in the parent's help
    CliRequestBody                          media types (R19); what the default media type gives: a schema and its field options (R17, R18), or a raw body
    CommandInputs                           parameters less context parameters; option names (R15); positionals (R7) and options (R10 to R13, R17)
    insertOperation(SdkRequest)             the operation's request function, from @skmtc/gen-sdk; only its name is kept
    CliSummary, CliDescription, CliExitOverride
    CliBodyInput                            --body (R16); --content-type for two or more media types (R20)
    CliBuiltInOptions                       --dry-run; --text for binary output; -f, --force when confirmation is needed; --schema and its handler
    CliHelpText                             epilogue, scope lines (R8a), "Runs: METHOD /path", the --schema hint
    CliAction                               the action, as code:
      CommandValues, ArgsCheck              where each value comes from (R8, R8a); insertNormalizedModel(ZodProjection): the params schema (R36)
      SchemaBodyRead or RawBodyRead         the body, with its field options; insertNormalizedModel(ZodProjection): the body schema (R36)
      SdkRequestCall                        the call of the SDK's request function, in SecretValues, ContentTypeChoice or RawParts when the command line changes the request
      (lines of its own template)           --dry-run (R23); the question (R21, R22)
    addChild                                last: adds the command to its group
  CliGroup constructor (once for each group)
    CliSlot                                 finds or creates the parent group, or CliProgram
    GroupAbout                              the group's description and epilogue
    addChild                                adds the group to its parent
  CliProgram constructor (once for each document)
    ProgramSettings, GroupCatalog           bin, version, context parameters, every group's help
  CliChildRef or CliLazyChild constructor
    adds the child to its parent's children: `.addCommand(...)` with a named import in a group,
    `.addLazyChild({...})` with a loader in the program (R42)
```

A child claims its name first and adds itself last. So a name clash fails
before the child registers anything, and a child that fails partway is never
added: no file is left behind, and no parent imports a missing name.

A command knows its own name and file before its constructor ends. Both come
from its subject (`settings.identifier.name`, `settings.exportPath`). The
base writes them from the full name in `CommandPlace`. The transform makes one
`CommandPlace` for each command and gives it to the command in the options of
the insert. The names and files of the command's group and of each parent
group come from that `CommandPlace` too. So a command can find or create its
group by name and path, and a group can do the same for its parent.

### 7.3 Producers

Built in M0 and M1:

| Class | Kind | The constructor | `toString` renders |
| --- | --- | --- | --- |
| `CliWords` | value class | Splits text into lower-case words (R2). Sets `kebab`, `camel`, `pascal` | not rendered |
| `toOpenApiDocument` | function | Says one time that the document is OpenAPI: the entry is an OpenAPI operation entry | not rendered |
| `ForgeExtensions` | value class | Checks the operation's `x-forge-*` keys, each on its own (`checkExtensions`). A value of the wrong type is left out and named in `problems`, which the command logs as warnings | not rendered |
| `CommandDocument` | value class | What the document says about one command: the keys of an Operation Object, or of one `x-forge-aliases` entry. For each setting the `x-forge-*` key wins over the vendor key (§4.1). It splits `x-forge-params` into the parameter overrides and the body property overrides. It holds one `CommandDocument` for each alias, and the problems of the `x-forge-*` keys. It is the one reader of these keys: the transform makes one for each operation, and `CommandDefaults` writes the enrichment defaults from it | not rendered |
| `CommandSettings` | value class | How a command behaves: `hidden`, availability, confirmation, epilogue and the overrides. It does not hold the group or the name. One constructor applies R0, setting by setting: the enrichment over the `CommandDocument`. A command of an alias has one of the two: the alias is in the enrichment or in the document (R3a). The transform makes one for each command | not rendered |
| `CommandPlace` | value class | Where a command sits: its groups and its name. One constructor applies R0 to each of the two: the enrichment, the `CommandDocument`, then `PathNaming` (§5.2). Sets the name, the full name and the parent path. The transform makes it and passes it in the options of the insert. The base writes the identifier and the file from its full name | not rendered |
| `PathNaming` | value class | The groups and the name that method and path give (§5.2). The method names are a table, `METHOD_NAMES` | not rendered |
| `GroupPath`, `ProgramPath` | value classes | A group's or the program's name, identifier, index file, catalog key and parent. `toProducer` builds a new `CliGroup` or `CliProgram` | not rendered |
| `ProgramSettings` | value class | Applies the generator enrichment over `ProgramDocument`: the `info` and the root extensions. `<PREFIX>` comes from `ApiDocument` of `@skmtc/gen-sdk` | not rendered |
| `GroupCatalog`, `toGroupKey` | value class, function | Every group's help: the `groups` enrichment, then `x-forge-group-info`, then `x-forge-commands` (R37). Built once, by the program | not rendered |
| `CommandAbout`, `GroupAbout` | value classes | The summary, the description and the line in the parent's help of a command; the description and epilogue of a group. Each text is `''` when there is none | not rendered |
| `CliField` | value class | One field with its overrides (R0): `CliParameterField` over `ParameterDocument`, or `CliPropertyField`. `SchemaDocument` reads the field's schema, and `CliFieldName` its option name | not rendered |
| `CommandInputs` | value class | The command's parameters, less the ones that the program fills (R8, R8a); the option names (`OptionNames`, R15); the positionals (R7) and the options (R10 to R13, R17) | not rendered |
| `OptionNames` | value class | Applies the R15 clash rules | not rendered |
| `toCliValue` | router function | Selects the value kind once (R11) | not rendered |
| `CliValue` subclasses | snippets | Kind, and whether the option takes a value. `CliParsedValue` registers its base-file parser | `.choices([...])`, `.argParser(parseInteger)`, or `''` for a string or a flag |
| `CliSlot` | plain class | Finds or creates the parent, then claims the child's name (R6) | not rendered |
| `CliParent` | accumulator base | Holds the `children` `List`, the catalog and the claimed names. `claim` and `add` | through the subclass |
| `CliGroup`, `CliProgram` | accumulators | Hold their own calls as fields. A group then adds itself to its parent | a template literal of the calls; the children follow, one call each: `.addCommand(...)` in a group, `.addLazyChild({...})` in the program (R42) |
| `CliChildRef` | snippet | Adds the child to its parent and registers its named import | `.addCommand(d1QueryCommand)`, or `.addCommand(d1GetCommand, { hidden: true })` |
| `CliCommand` | projection | Builds the parts in §7.2 as fields | a template literal of the fields, one call on each line |
| `CliArgument` | snippet | `CliUsage`, description and value | `.addArgument(new Argument('<database-id>', "..."))` |
| `CliOption` | snippet | `CliFlags`, the help text (`CliOptionHelp`), the value, and the calls on `new Option(...)`. `.default()` and `.conflicts()` are written from a field of the option, when it has a default to send or conflicts. `.makeOptionMandatory()` and `.hideHelp()` each depend on one yes or no of the field. All four are lines of the option's template. Holds a `CliNegation`, which gives `''` unless the option is a boolean whose default is `true` | `.addOption(new Option('--page <value>', "...").argParser(parseInteger))` |
| `CliFlags` | snippet | The long name, the short letter if there is one, and whether the option takes a value | `-z, --zone <value>` |
| `CliCalls` snippets | snippets | `CliSummary`, `CliDescription`, `CliHelpAfter`, `CliExitOverride`, `CliGlobalOption`. The calls that are always there (`new Command(...)`, `.version(...)`, `.configureHelp(...)`, `--dry-run`, `--schema`) are lines in the template of their owner, and `--text` and `--force` are ternaries there | one call each |
| `CliBuiltInOptions` | snippet | `--dry-run` (R23), `--text` (R33a), `-f, --force` (R22) and `--schema` (R39) | a template literal of the calls |
| `CliSchemaHandler` | snippet | The handler builds the `--schema` data from the `CliArgument` and `CliOption` producers and registers `printSchema` | `.on('option:schema', () => printSchema({...}))` |
| `CliHelpText` | snippet | The epilogue, one line for each scope parameter (R8a), the request line and the `--schema` hint (R38) | a template literal of `.addHelpText('after', ...)` calls |

Built in M2:

| Class | Kind | The constructor | `toString` renders |
| --- | --- | --- | --- |
| `CliAction` | snippet | Holds the parts of the action: the scopes, the `ArgsCheck`, the body read, the request, the paths of the sensitive body properties (R23) and the confirmation sentence (R21). Selects the body read by the kind of the body that the SDK sends. Registers `runAction`, `withProgress`, `printDryRun`, `printResponse`, `confirmRequest` when the command asks, and the SDK's `api`, `buildRequest` and `sendRequest` | `.action(function () { return runAction(async () => { ... }) })` |
| `CommandValues` | value class | Where the command gets the value of each parameter: a positional, an option or a scope's value (`ValueSource`; `ScopeChoice`, R8a), or a context parameter (`ContextValue`, R8) | not rendered |
| `ArgsCheck` | snippet | Inserts the gen-zod params schema (R36). Holds the values and the name of each on the command line | `const args = checkArgs({schema: Params, values: {...}, names: {...}})` |
| `SdkRequestCall` | snippet | The checked values by location, as the SDK's `OperationArgs` gives them, and the body | `getApiDatabasesRequest({path: {...}, query: {...}, body})` |
| `SecretValues`, `ContentTypeChoice`, `RawParts` | snippets | Each holds a request and what the command line changes in it: the sensitive parameters (R23), the other media types of `--content-type` (R20), the part options of a raw body (R19a) | `withSecrets(<request>, [...])`, `encodedAs(<request>, options.contentType, {...})`, `withParts(<request>, {...})` |
| `CliExitOverride` | snippet | Registers `exitOnCommanderError` | `.exitOverride(exitOnCommanderError)`, on every command, group and the program |

Built in M3:

| Class | Kind | The constructor | `toString` renders |
| --- | --- | --- | --- |
| `BodyMediaTypes`, of `@skmtc/gen-sdk` | value class | The media types of the body that the SDK can encode, each with its kind (R19), the default type, the first JSON type (R20), and the raw type next to it, if any. `supported` is `false` when the operation has a body and the SDK can encode none of its media types. It reads no schema, so `isSupported` of the entry asks it | not rendered |
| `CliRequestBody` | value class | The body of the operation: the SDK's `BodyMediaTypes`, `required`, and what the router `toBodyContent` selects for the default type. `toSchemaBodyContent` gives the schema and its field options (`toBodyFields`). `toRawBodyContent` gives a raw body, and the parts of its `RawForm` as field options (R19a). An operation with no body gives nothing. A property with a parameter's name gives no field option, and a body that is not an object gives none (R18). A media type of no known kind makes the operation unsupported | not rendered |
| `toPropertyFields` | router function | The field options of one property, by its kind: none, one (`toSingleField`), a flattened object (`toFlattenedObjectFields`, to four levels, R17), or a flattened union (`toFlattenedUnionFields`, R17b). `toObjectFields` and `toUnionFields` select between one option and the flattened form. `toOptionSchema` decides if a property can have options: not `readOnly`, a name that can be a flag segment, and no `option: false` (R17e) | not rendered |
| `CliPropertyField` | value class | One property as a field, with its path in the body (`wirePath`). The `properties` override (R0) wins over `x-forge-property-name` and `x-forge-sensitive`. A field option is never mandatory, because `--body` can carry its value | not rendered |
| `CliBodyInput` | snippet | Holds `CliBodyOption`, with the `--body` help for the body kind, and `CliContentTypeOption`, with the media types and the default. Each gives `''` when the operation has no body that the CLI can build, or one media type only | `.option('--body <value>', ...)`, `.addOption(new Option('--content-type <value>', ...).choices([...]).default(...))` |

`SchemaBodyRead` writes how the action reads a JSON, form or multipart body:
`readBody` with the field options in the shape of the body (`BodyFieldGroup`,
`BodyFieldOption`) and the gen-zod schema of the body. The
schema is the one of the SDK's `OperationBody`, so the checked body has the
type that the request function takes. `RawBodyRead` writes `readRawBody` for a
raw body. `CliSchemaHandler` adds the media types and `required` to
`--schema`, or `"body": null`.

A singleton is a definition that `CliProgram` gets or creates with
`context.findDefinition(...) ?? defineAndRegister(...)`. Nothing changes it
after construction.

### 7.4 Sketches

These sketches predate M0 and M1. The source in `src/` is now the reference:
where the two differ, the source wins. In particular, `CliGroup` and
`CliProgram` extend `CliParent`, each producer puts its fields in order in a
template literal (§7.1), and no part renders a separator.

These sketches show the shape. M0 checks each signature with
`deno doc jsr:@skmtc/core@0.37.0 <Symbol>`.

`src/base.ts`: one projection base.

```ts fragment
export const CliCommandBase = toTsOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName: ({ operation, enrichments, variant }) =>
    withVariant(new CommandPath({ operation, enrichments }).commandIdentifier, variant),
  toIdentifierType: () => ({ type: 'variable' }),
  toExportPath: ({ operation, enrichments }) => new CommandPath({ operation, enrichments }).commandFile,
  toEnrichmentSchema
})
```

`CliCommand`: the end of the constructor. The command adds itself to its
group, as a gen-msw route adds itself to its list.

```ts fragment
export class CliCommand extends CliCommandBase {
  // ...the fields of the parts in §7.2

  constructor({ context, operation, settings }: OasOperationProjectionConstructorArgs<EnrichmentSchema>) {
    super({ context, operation, settings })

    const commandPath = new CommandPath({ operation, enrichments: settings.enrichments })

    // ...build arguments, options, request, schema and action; insert the params schema

    const group = commandPath.group
    const found = context.findDefinition({ name: group.identifier, exportPath: group.indexFile })
    const parent = found?.value instanceof CliGroup ? found.value : defineAndRegister(context, {
      identifier: createVariable(group.identifier),
      value: new CliGroup({ context, path: group }),
      destinationPath: group.indexFile
    }).value

    parent.addCommand(new CliChildRef({
      context,
      cliName: commandPath.name,
      identifier: settings.identifier.name,
      exportPath: settings.exportPath,
      destinationPath: group.indexFile,
      hidden: commandPath.settings.hidden
    }))
  }
}
```

`CliGroup`: an accumulator. Its constructor does the same for its parent. A
top-level group's parent is `CliProgram`, so `GroupPath.toParent()` returns a
`GroupPath` or a `ProgramPath`, and each one builds its own producer.

```ts fragment
/** Arguments for {@link CliGroup}. */
type CliGroupArgs = {
  context: GenerateContextType
  /** The group's place in the command tree. */
  path: GroupPath
}

/** One group: its own commands and its subgroups. Each child adds itself. */
export class CliGroup extends TsSnippet {
  name: CliWords
  description: CliText
  commands: List<CliChildRef[], '\n  ', 'none'>
  groups: List<CliChildRef[], '\n  ', 'none'>
  childNames: Set<string>

  constructor({ context, path }: CliGroupArgs) {
    super({ context })

    this.name = path.name
    this.description = new CliText({ context, text: path.description })
    this.commands = new List([], { separator: '\n  ', bookends: 'none' })
    this.groups = new List([], { separator: '\n  ', bookends: 'none' })
    this.childNames = new Set()

    this.register({
      imports: { commander: ['Command'] },
      destinationPath: path.indexFile
    })

    const parentPath = path.toParent()
    const found = context.findDefinition({ name: parentPath.identifier, exportPath: parentPath.indexFile })
    const parent = found?.value instanceof CliGroup || found?.value instanceof CliProgram
      ? found.value
      : defineAndRegister(context, {
        identifier: createVariable(parentPath.identifier),
        value: parentPath.toProducer(context),
        destinationPath: parentPath.indexFile
      }).value

    parent.addGroup(new CliChildRef({
      context,
      cliName: `${path.name}`,
      identifier: path.identifier,
      exportPath: path.indexFile,
      destinationPath: parentPath.indexFile,
      hidden: false
    }))
  }

  addCommand(child: CliChildRef): void {
    invariant(!this.childNames.has(child.cliName), `'${child.cliName}' is already a child of '${this.name}'`)
    this.childNames.add(child.cliName)
    this.commands.values.push(child)
  }

  addGroup(child: CliChildRef): void {
    invariant(!this.childNames.has(child.cliName), `'${child.cliName}' is already a child of '${this.name}'`)
    this.childNames.add(child.cliName)
    this.groups.values.push(child)
  }

  override toString(): string {
    return `new Command('${this.name}')
  .description(${this.description})
  .configureHelp({ sortSubcommands: true })
  ${this.commands}
  ${this.groups}`
  }
}
```

`CliChildRef`: one `.addCommand(...)` in its parent. Its constructor registers
the import that the name needs.

```ts fragment
/** Arguments for {@link CliChildRef}. */
type CliChildRefArgs = {
  context: GenerateContextType
  /** The child's name on the command line, for the R6 check. */
  cliName: string
  /** The child's identifier in its own file. */
  identifier: string
  /** The child's own file. */
  exportPath: string
  /** The parent's file, which imports the child. */
  destinationPath: string
  /** Whether help leaves the child out. */
  hidden: boolean
}

export class CliChildRef extends TsSnippet {
  cliName: string
  identifier: string
  /** Whether the parent's help leaves the child out. */
  hidden: boolean

  constructor({ context, cliName, identifier, exportPath, destinationPath, hidden }: CliChildRefArgs) {
    super({ context })

    this.cliName = cliName
    this.identifier = identifier
    this.hidden = hidden

    this.register({ imports: { [exportPath]: [identifier] }, destinationPath })
  }

  override toString(): string {
    return `.addCommand(${this.identifier}${this.hidden ? ', { hidden: true }' : ''})`
  }
}
```

`CliOption`: the constructor selects the value kind once. `wireName` and
`location` are not rendered here: `CliRequest` and `CliSchema` read them to
put the option's value in the right place of the request.

```ts fragment
/** Arguments for {@link CliOption}. */
type CliOptionArgs = {
  context: GenerateContextType
  /** The parameter or body property that the option sets, with its override. */
  field: CliField
}

export class CliOption extends TsSnippet {
  /** `'--sql <value>'`, with a short letter when the override has one. */
  flags: CliFlags
  wireName: string
  location: CliLocation
  description: CliText
  value: CliValue
  /** `.makeOptionMandatory()`, `.default(...)`, `.hideHelp()`: each present only when the field says so. */
  modifiers: List<CliOptionModifier[], '', 'none'>

  constructor({ context, field }: CliOptionArgs) {
    super({ context })

    this.flags = new CliFlags({ context, name: field.name, short: field.short, takesValue: field.takesValue })
    this.wireName = field.wireName
    this.location = field.location
    this.description = new CliText({ context, text: field.description })
    // Each modifier class renders '' when the field does not need it.
    this.modifiers = new List([
      new CliMandatory({ context, required: field.required }),
      new CliDefault({ context, value: field.defaultValue }),
      new CliHideHelp({ context, hidden: field.hidden })
    ], { separator: '', bookends: 'none', skipEmpty: true })
    this.value = match(field.schema)
      .with({ type: 'string', enums: P.array(P.string) }, ({ enums }) => new CliEnumValue({ context, values: enums }))
      .with({ type: 'string' }, () => new CliStringValue({ context }))
      .with({ type: P.union('integer', 'number') }, ({ type }) => new CliNumberValue({ context, integer: type === 'integer' }))
      .with({ type: 'boolean' }, schema => new CliBooleanValue({ context, defaultValue: schema.default }))
      .with({ type: 'array' }, schema => new CliListValue({ context, items: schema.items }))
      .otherwise(() => new CliJsonValue({ context }))
  }

  override toString(): string {
    return `.addOption(new Option(${this.flags}, ${this.description})${this.value}${this.modifiers})`
  }
}
```

`CliField` is the value class that merges a parameter (or body property) with
its overrides by R0. It decides `choices`, `array` and `fromFile` before
`CliOption` selects the kind. So `CliOption` does not know which source gave
a value.

### 7.5 Errors

Parsing reads external data, so it tolerates faults. Generation runs the
generators' own code over a parsed document, so an error there is a bug or a
clash to resolve, not data to tolerate. The project's core copy works this
way (decided 2026-11-09):

- Each command that throws is still caught, logged, and recorded as `error`
  in the manifest, so one run shows every command that failed.
- When the generators finish, any such error fails the run (`RUN_FAILED`),
  and the run writes no files.
- A document value that the generator reads itself, such as an extension of
  the wrong type, is external data: it is left out with a warning (§4).
- Name clashes (R5, R6, and two model files that differ only in case) are
  errors. Each message says what to rename.

## 8. Engine fit and gaps

The tree uses only engine paths that stock generators already use:
`insertOperation`, `insertNormalizedModel`, and the gen-msw get-or-create
(`findDefinition ?? defineAndRegister`, then `add`).

1. **Dynamic imports: done (2026-11-09).** `register` writes header imports
   only; a dynamic import is a snippet, `TsDynamicImport`, in the project's
   lang-typescript copy. It renders `import('<module>')` where it stands,
   with the module text a header import gets (`toRenderedModule`). R42 uses
   it for the program's children. `deno check bin.ts` still type-checks
   every child: it follows a dynamic import whose module is a string.
2. **The project clones gen-zod for request checks.** Stock gen-zod keeps
   `readOnly` properties, so a required one would refuse a correct request.
   A request option in gen-zod cannot reach an inline body: core's
   `insertNormalizedModel` renders an inline schema with no caller options.
   So the project clones gen-zod (`.skmtc/cli/gen-zod`, from 0.2.12) and
   tweaks it for request checks only:
   - It leaves out `readOnly` properties.
   - A reference renders `z.lazy(...)` when it is a reference back or
     inside a cycle, so models that refer to each other across files load
     in any order. A model referenced back is typed `z.ZodType<T>`, with `T`
     from the gen-typescript clone. Stock gen-zod crashes the CLI at startup
     on Cloudflare's recursive schemas, and names TypeScript types that no
     generator writes.
   - It targets zod 4. A union renders `z.discriminatedUnion` only when
     core's `OasUnion.isDiscriminable()` says the discriminator picks each
     member, and no member renders `.and(z.record(...))`, a `readOnly`
     discriminator or `z.lazy(...)` (whose type has no discriminator, so
     `deno check` fails). Else it renders `z.union`.

   - A model's name keeps the `refName`'s `_`, and joins words camel style
     only across `-` and `.`: `aaa_account-id` is `aaa_accountId`. Its file
     is the `refName` itself. Upstream's camelCase gave 4 pairs of
     Cloudflare `refName`s one name (`stream_watermarkAtUpload`,
     `stream_watermark_at_upload`), and 2 commands failed with
     `Registered definition mismatch`.

   Open (to examine): whether these choices belong upstream as options.
   A union body that matches no member names the closest member's problems
   (R36, `3578eac`).
3. **One operation, several commands.** `x-forge-aliases` needs more than one
   definition for each subject: Forge makes one command for each alias, in
   place of the operation's own. Not through variants, which the consumer
   declares: the transform inserts the command projection once for each
   alias. The options of each insert hold a `CommandPlace` and the settings,
   both made from the alias, and the base writes the projection's name and
   path from the `CommandPlace`. An alias is written in the enrichment, or
   else in the document, where it is a `CommandDocument` of its own. A command of an operation without aliases
   gets its `CommandPlace` and its settings the same way. Done (R3a). On the harness release 44 operations have one
   alias and one has four (`workflows instances pause`, `resume`,
   `terminate`, `restart`, each with its own `status`).
4. **Variants.** CLI names come from words, not from identifiers. So a second
   variant of an operation has the same command path as `main` and fails
   (R5). v1 supports the `main` variant only.

## 9. Milestones

| Step | Time | Done when |
| --- | --- | --- |
| M0 Spike (done) | 1 hour | A fixture with 4 operations in a group and a subgroup proves: (a) a command gets or creates its group, and each group its parent, up to `CliProgram`; (b) each index file imports only its direct children; (c) the zod params schema is in the command file; (d) a name clash fails only its subject (R6) |
| M1 Tree and help (done) | 1 day | The settings (R0, §4), names (R3), positionals (R7, R8), query and header options (R10 to R15), group help (R37), command help (R38), `--schema` (R39, R40), hidden commands, availability labels, epilogues, and `--force` on commands that ask first. `--help` works at each level, in a generated CLI that type-checks (`deno task test:e2e`) |
| M2 Requests (done) | 1 day | The `cf` base files for request, output, exit codes and the spinner (§6.2). `CliAction`, `CliRequestData`, `CliApi`, `CliExitOverride`. Base URL (R26), credentials (R28 to R30), `--dry-run` (R23), output and exit codes (R31 to R35), zod parameter checks (R36). End to end against a mock API |
| M3 Bodies (done) | 1 day | The body base file (§6.2). `CliRequestBody`, `CliPropertyField`, `--body` (inline, `@file`, stdin), JSON, form, multipart and raw bodies, `--content-type`, and `fromFile` on body properties. End to end against a mock API |
| M4 Safety (done) | half a day | The confirmation prompt and refusal (R22, exit code 4), `--force`, and no question on `--dry-run` (R24). Sensitive values print as `<redacted>` since M2 (parameters) and M3 (body). Hidden, availability, epilogue and the `--force` option came in M1 |
| M5 SDK (done) | not timed | The request is the SDK's. Each command inserts the operation's request function from `@skmtc/gen-sdk`, and its action is code that calls it. `CliRequestData` and `CliApi` of M2 are gone, with the `run` base file that read them. The settings `envPrefix`, `auth` and `security` are the SDK's. The end-to-end tests pass with no change to what they expect |

## 10. Tests

- **Engine tests** run `toArtifacts` over fixtures, as the skmtc-model
  skeleton tests do:
  - One file for each command and one index file for each group. Each params
    schema is defined once.
  - Each index file imports only its direct children, each once.
  - A group with no commands of its own (only subgroups) still has an index
    file.
  - Import headers: `commander`, `zod`, and the base files at their fixed
    paths. No generated file holds code from a base file.
  - Unsupported operations are absent, not failed. An R5 or R6 collision
    fails the run, and the manifest records which command failed.
  - Each setting in §4 changes the output from its extension and from its
    enrichment. A wrong-typed extension value is left out with a warning.
  - R0: when the extension and the enrichment disagree, the enrichment's
    value is in the output and the extension's value is not.
- **Golden output** for one small fixture, as pinned strings.
- **End-to-end tests** generate into a temporary folder that already has the
  base files, run `deno check`, then run commands:
  - `--help` text at each level.
  - `--schema` with no positionals prints JSON and exits with code 0.
  - `--schema` and `--dry-run` give the same method and path.
  - `--dry-run` request JSON for each media type in R19.
  - Against a local `Deno.serve` mock: success (0), a 404 (1), a bad enum
    value (2), a refused confirmation (4).
- **Fixtures**: `forge-annotated.json` (`x-forge-*` extensions),
  `enriched.json` with a `skmtc.config.json` that sets the same settings,
  `overridden.json` (both sources, values that disagree), `plain.json`
  (names from method and path), `clashes.json` (R5, R15, R18), `bodies.json`
  (R19), `security.json` (R28).
- **Acceptance** on a real document: the `d1` operations of the Cloudflare
  spec, with its own `x-forge-*` extensions and no enrichments. The `d1`
  group lists `create`, `delete`, `edit`, `export`, `get`, `import`, `list`,
  `query`, `raw` and `update`, with the positional `<database-id>`, as
  `cf d1 --help` does.

## 11. Decisions

### Decided

1. **Commands are commander code.** Producers render commander code. Nothing
   reads command data at run time to build commands, so there is no `mount`.
2. **Code that is not about the API is base files.** It is copied from
   `cf`'s `src/lib` and adapted (§6.2). It is not part of the generator.
3. **`--schema` on each command** (R39), not a `schema <command path>`
   command with a catalog.
4. **Static imports in v1.** Dynamic imports are a later engine addition.
5. **The base files stay project base files** (`skmtc push --base-files`).
   Skmtc generates code from an OpenAPI document. Code that the document
   does not change is static, so the generator does not write it. The
   owner decided this on 2026-11-10.
6. **The package name is `@skmtc/gen-cli`**, in `.skmtc/cli/gen-cli/`. The
   owner decided this on 2026-11-10. Before, it was
   `@skmtc/gen-commander-fetch-zod`, after the stock pattern of library,
   transport and validator. The generator ID in `skmtc.config.json` is the
   package name.

### Open

None.
