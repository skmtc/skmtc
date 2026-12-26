import {
  assertEquals,
  assertExists,
  assertNotStrictEquals,
  assertRejects,
  assertStringIncludes,
} from "@std/assert";
import * as v from "valibot";
import {
  CodeFileBase,
  DefinitionBase,
  emptyEnrichmentSchema,
  FileIndex,
  IdentifierBase,
  ImportBase,
  SnippetBase,
  toModelEntry,
  toModelProjectionBase,
  toOasOperationEntry,
  toOasOperationProjectionBase,
  toSchemaComponentRef,
} from "@skmtc/core";
import type {
  ClientSettings,
  Enrichments,
  GeneratedValue,
  GeneratorsMapContainer,
  Lang,
  ParseIssue,
  RefName,
  TransformModelArgs,
  TransformOasOperationArgs,
} from "@skmtc/core";
import { createServer, runArtifacts } from "./createServer.ts";
import type { RunArtifactsArgs } from "./createServer.ts";

/**
 * `POST /artifacts` and `runArtifacts` with and without attribution, on
 * generators that write real files. Neutral doubles: the server depends on
 * no language package.
 */

class PlainImport extends ImportBase {
  override mergeKey(): string {
    return "";
  }

  override merge(): ImportBase {
    return this;
  }

  override toString(): string {
    return "";
  }
}

class PlainDefinition<V extends GeneratedValue> extends DefinitionBase<V> {
  override toString(): string {
    return `${this.identifier.name} = ${this.value}`;
  }
}

class PlainFile extends CodeFileBase {
  index: FileIndex<DefinitionBase> = new FileIndex<DefinitionBase>({
    typeOf: () => undefined,
  });

  override addImports(): void {}

  override addReExports(): void {}

  override toString(): string {
    return [...this.index.definitions.values()].join("\n");
  }
}

const plainLang: Lang = {
  createFile: ({ path }) => new PlainFile({ path }),
  toDefinition: ({ context, identifier, value }) =>
    new PlainDefinition({ context, identifier, value }),
  toImport: () => new PlainImport(),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName }),
};

class PlainSnippet extends SnippetBase {
  static lang: Lang = plainLang;

  override toString(): string {
    return "";
  }
}

const ShapeBase = toModelProjectionBase<Enrichments>(PlainSnippet, {
  id: "shapes",
  toIdentifierName: ({ ref }) => `${ref.refName}Shape`,
  toIdentifierType: () => ({ type: "entity" }),
  toExportPath: ({ ref }) => `@/shapes/${ref.refName}.txt`,
});

class Shape extends ShapeBase {
  override toString(): string {
    return `shape of ${this.ref.refName}`;
  }
}

const CheckBase = toModelProjectionBase<Enrichments>(PlainSnippet, {
  id: "checks",
  toIdentifierName: ({ ref }) => `${ref.refName}Check`,
  toIdentifierType: () => ({ type: "entity" }),
  toExportPath: ({ ref }) => `@/checks/${ref.refName}.txt`,
});

class Check extends CheckBase {
  override toString(): string {
    return `check of ${this.ref.refName}`;
  }
}

const shapes = toModelEntry<Enrichments>({
  id: "shapes",
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Shape],
  transform({ context, ref }: TransformModelArgs): void {
    context.insertModel(Shape, ref);
  },
});

const checks = toModelEntry<Enrichments>({
  id: "checks",
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Check],
  transform({ context, ref }: TransformModelArgs): void {
    context.insertModel(Check, ref);
  },
});

/** Lists no projection. For the last model, it inserts the shape of the first. */
const unlisted = toModelEntry<Enrichments>({
  id: "unlisted",
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  transform({ context, ref }: TransformModelArgs): void {
    if (ref.refName === "Zed") {
      context.insertModel(Shape, toSchemaComponentRef("Tag" as RefName));
    }
  },
});

const schema = JSON.stringify({
  openapi: "3.0.0",
  info: { title: "Test", version: "1.0.0" },
  paths: {},
  components: {
    schemas: { Tag: { type: "string" }, Zed: { type: "string" } },
  },
});

const toConfigMap = (generators: GeneratorsMapContainer<Enrichments>) =>
  (() => generators) as <
    EnrichmentType = undefined,
  >() => GeneratorsMapContainer<EnrichmentType>;

const toApp = (generators: GeneratorsMapContainer<Enrichments>) =>
  createServer({ toGeneratorConfigMap: toConfigMap(generators) });

const post = (
  app: ReturnType<typeof createServer>,
  path: string,
  fields: Record<string, unknown>,
) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ schema, ...fields }),
  });

const toRunFailed = (
  body: { manifest: { parseIssues: { type: string; message: string }[] } },
) => body.manifest.parseIssues.filter(({ type }) => type === "RUN_FAILED");

Deno.test("POST /artifacts - without attribution gives the same files as with it, and no sidecars or generationMap", async () => {
  const app = toApp({ shapes, checks });

  const plainResponse = await post(app, "/artifacts", { attribution: true });
  const response = await post(app, "/artifacts", {});

  assertEquals(plainResponse.status, 200);
  assertEquals(response.status, 200);

  const plain = await plainResponse.json();
  const body = await response.json();

  // Two files for each generator, each with the text of one definition.
  assertEquals(Object.values(plain.artifacts).sort(), [
    "TagCheck = check of Tag",
    "TagShape = shape of Tag",
    "ZedCheck = check of Zed",
    "ZedShape = shape of Zed",
  ]);
  assertEquals(body.artifacts, plain.artifacts);
  assertEquals(
    Object.keys(body.manifest.files).sort(),
    Object.keys(plain.manifest.files).sort(),
  );
  assertEquals(Object.keys(body.manifest.files).length, 4);

  assertEquals(Object.keys(body).sort(), ["artifacts", "logs", "manifest"]);
});

// The default changed in 0.6.0. A caller that reads the generation map and
// sends no field would get files and no map, with no error.
Deno.test("POST /artifacts - a request with no attribution field gives the reply of attribution: false", async () => {
  const app = toApp({ shapes, checks });

  const plain = await (await post(app, "/artifacts", {})).json();
  const body =
    await (await post(app, "/artifacts", { attribution: false })).json();

  assertEquals(Object.keys(plain), ["artifacts", "manifest", "logs"]);
  assertEquals(Object.keys(body), Object.keys(plain));
  assertEquals(body.artifacts, plain.artifacts);
});

Deno.test("POST /artifacts - attribution: true adds a sidecar for each file and the generationMap", async () => {
  const app = toApp({ shapes, checks });

  const plain = await (await post(app, "/artifacts", {})).json();
  const body =
    await (await post(app, "/artifacts", { attribution: true })).json();

  assertEquals(Object.keys(body), [
    "artifacts",
    "manifest",
    "logs",
    "sidecars",
    "generationMap",
  ]);
  assertEquals(body.artifacts, plain.artifacts);
  assertEquals(
    Object.keys(body.sidecars).sort(),
    Object.keys(plain.artifacts).sort(),
  );
  // An empty map would pass a check of its type only.
  assertEquals(
    body.generationMap.map((
      { f, name, g, s }: { f: string; name: string; g: string; s: string },
    ) => ({ f, name, g, s })),
    [
      {
        f: "@/shapes/Tag.generated.txt",
        name: "TagShape",
        g: "shapes",
        s: "#/components/schemas/Tag",
      },
      {
        f: "@/shapes/Zed.generated.txt",
        name: "ZedShape",
        g: "shapes",
        s: "#/components/schemas/Zed",
      },
      {
        f: "@/checks/Tag.generated.txt",
        name: "TagCheck",
        g: "checks",
        s: "#/components/schemas/Tag",
      },
      {
        f: "@/checks/Zed.generated.txt",
        name: "ZedCheck",
        g: "checks",
        s: "#/components/schemas/Zed",
      },
    ],
  );
});

// The run gives the file of Tag when Tag's generators have run. The generator
// that lists no projection then inserts into it, and the run fails.
Deno.test("POST /artifacts - without attribution, a run that fails after it gave a file has no files", async () => {
  const app = toApp({ shapes, unlisted });

  const response = await post(app, "/artifacts", {});
  assertEquals(response.status, 200);

  const body = await response.json();
  const [failure] = toRunFailed(body);

  assertExists(failure);
  // The error names the file that the run had given.
  assertStringIncludes(failure.message, "@/shapes/Tag.generated.txt");
  assertEquals(body.artifacts, {});
  assertEquals(body.manifest.files, {});

  // The same stack works when the run gives every file at the end.
  const plain =
    await (await post(app, "/artifacts", { attribution: true })).json();

  assertEquals(toRunFailed(plain), []);
  assertEquals(Object.keys(plain.artifacts).length, 2);
});

Deno.test("POST /artifacts - attribution must be a boolean", async () => {
  const response = await post(toApp({ shapes }), "/artifacts", {
    attribution: "no",
  });

  assertEquals(response.status, 400);

  const body = await response.json();

  assertEquals(body.error, "invalid_request");
  assertEquals(
    body.issues.map(({ path }: { path?: string }) => path),
    ["attribution"],
  );
});

// Each body schema calls the check itself. The test covers each route that uses one.
Deno.test("each route that takes a schema refuses a body with both schema and source", async () => {
  for (const path of ["/artifacts", "/subjects", "/enrichment-defaults"]) {
    const response = await post(toApp({ shapes }), path, {
      source: "https://example.com/openapi.json",
    });

    assertEquals(response.status, 400, path);

    const body = await response.json();

    assertEquals(body.error, "invalid_request", path);
  }
});

Deno.test("POST /subjects and /enrichment-defaults ignore attribution, as any unknown key", async () => {
  const app = toApp({ shapes });

  for (const path of ["/subjects", "/enrichment-defaults"]) {
    const plain = await post(app, path, {});
    const unknownKey = await post(app, path, { unknownKey: "no" });
    const attribution = await post(app, path, { attribution: "no" });

    assertEquals(plain.status, 200, path);
    assertEquals(unknownKey.status, 200, path);
    assertEquals(attribution.status, 200, path);

    const expected = await plain.json();

    assertEquals(await unknownKey.json(), expected, path);
    assertEquals(await attribution.json(), expected, path);
  }
});

const KindBase = toModelProjectionBase<Enrichments>(PlainSnippet, {
  id: "kinds",
  toIdentifierName: ({ ref }) => `${ref.refName}Kind`,
  toIdentifierType: () => ({ type: "entity" }),
  toExportPath: ({ ref }) => `@/kinds/${ref.refName}.txt`,
});

/** Its text comes from the schema, not from its name only. */
class Kind extends KindBase {
  override toString(): string {
    return this.context.resolveSchemaRefOnce(this.ref).type;
  }
}

const kinds = toModelEntry<Enrichments>({
  id: "kinds",
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Kind],
  transform({ context, ref }: TransformModelArgs): void {
    context.insertModel(Kind, ref);
  },
});

const CallBase = toOasOperationProjectionBase<Enrichments>(PlainSnippet, {
  id: "calls",
  toIdentifierName: ({ operation }) => `${operation.method}Call`,
  toIdentifierType: () => ({ type: "entity" }),
  toExportPath: ({ operation }) => `@/calls${operation.path}.txt`,
});

/** Its text comes from the path item, not from its path only. */
class Call extends CallBase {
  override toString(): string {
    return this.operation.parameters
      .map((parameter) => parameter.resolve().name)
      .join(", ");
  }
}

const calls = toOasOperationEntry<Enrichments>({
  id: "calls",
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Call],
  transform({ context, operation }: TransformOasOperationArgs): void {
    context.insertOperation({ projection: Call, operation });
  },
});

const toGetOperation = (parameter: string) => ({
  get: {
    parameters: [{ name: parameter, in: "query", schema: { type: "string" } }],
    responses: { 200: { description: "OK" } },
  },
});

/** Two paths and three schemas. `Bad` has a parse issue. */
const shopDocument = {
  openapi: "3.0.0",
  info: { title: "Shop", version: "1.0.0" },
  paths: { "/cakes": toGetOperation("size"), "/shops": toGetOperation("city") },
  components: {
    schemas: {
      Tag: { type: "string" },
      Zed: { type: "integer" },
      Bad: { type: "string", minLength: "oops" },
    },
  },
};

const shopConfigMap = toConfigMap({ shapes, kinds, calls });

const shopFiles = {
  "calls/cakes.generated.txt": "getCall = size",
  "calls/shops.generated.txt": "getCall = city",
  "kinds/Tag.generated.txt": "TagKind = string",
  "kinds/Zed.generated.txt": "ZedKind = integer",
  "shapes/Tag.generated.txt": "TagShape = shape of Tag",
  "shapes/Zed.generated.txt": "ZedShape = shape of Zed",
};

/** The parse issues of a run, without its trace ids and without a stack. */
const toIssues = (
  { manifest: { parseIssues } }: { manifest: { parseIssues: ParseIssue[] } },
) =>
  parseIssues.map(({ level, type, location, message }) => ({
    level,
    type,
    location: location.replace(/^trace-\d+:span-\d+:/, ""),
    message,
  }));

const shopIssues = [{
  level: "error",
  type: "INVALID_SCHEMA",
  location: "parse:components:schemas:Bad",
  message: 'Invalid type: Expected number but received "oops"',
}];

Deno.test("runArtifacts - gives what POST /artifacts gives, with and without attribution", async () => {
  const clientSettings: ClientSettings = { basePath: "./src", generatedSuffix: "out" };
  const app = createServer({ toGeneratorConfigMap: shopConfigMap });

  for (const attribution of [undefined, false, true]) {
    const label = `attribution: ${attribution}`;
    const response = await post(app, "/artifacts", {
      schema: JSON.stringify(shopDocument),
      clientSettings,
      attribution,
    });
    assertEquals(response.status, 200, label);

    const body = await response.json();
    // As the route's JSON, so that a key with no value is not a difference.
    const result = JSON.parse(JSON.stringify(
      await runArtifacts({
        toGeneratorConfigMap: shopConfigMap,
        document: shopDocument,
        clientSettings,
        attribution,
      }),
    ));

    assertEquals(result.artifacts, body.artifacts, label);
    assertEquals(result.manifest.files, body.manifest.files, label);
    assertEquals(toIssues(result), toIssues(body), label);
    assertEquals(result.sidecars, body.sidecars, label);
    assertEquals(result.generationMap, body.generationMap, label);
    assertEquals(Object.keys(result), Object.keys(body), label);

    // Equal empty results would pass the checks above. The paths show that
    // both settings had an effect.
    assertEquals(
      Object.keys(result.artifacts).sort(),
      Object.keys(shopFiles).sort()
        .map((path) => `src/${path.replace(".generated.", ".out.")}`),
      label,
    );
    assertEquals(toIssues(result), shopIssues, label);
    assertEquals("generationMap" in result, attribution === true, label);
  }
});

/** `entries`, read through: each read of an entry gives a new object. */
const toFreshEntries = (entries: Record<string, unknown>) =>
  new Proxy(entries, {
    get: (target, key) => {
      const value: unknown = Reflect.get(target, key);

      return typeof key === "string" && Object.hasOwn(target, key)
        ? structuredClone(value)
        : value;
    },
  });

Deno.test("runArtifacts - a document that gives a new object on each read gives the same files", async () => {
  const paths = toFreshEntries(shopDocument.paths);
  const schemas = toFreshEntries(shopDocument.components.schemas);

  assertNotStrictEquals(paths["/cakes"], paths["/cakes"]);
  assertNotStrictEquals(schemas.Tag, schemas.Tag);

  for (const attribution of [false, true]) {
    const label = `attribution: ${attribution}`;
    const plain = await runArtifacts({
      toGeneratorConfigMap: shopConfigMap,
      document: shopDocument,
      attribution,
    });
    const fresh = await runArtifacts({
      toGeneratorConfigMap: shopConfigMap,
      document: { ...shopDocument, paths, components: { schemas } },
      attribution,
    });

    assertEquals(plain.artifacts, shopFiles, label);
    assertEquals(fresh.artifacts, shopFiles, label);
    assertEquals(fresh.manifest.files, plain.manifest.files, label);
    assertEquals(toIssues(fresh), toIssues(plain), label);
  }
});

Deno.test("runArtifacts - onArtifact gets each file of manifest.files once, and artifacts is empty", async () => {
  const given: [string, string][] = [];

  const { artifacts, manifest } = await runArtifacts({
    toGeneratorConfigMap: shopConfigMap,
    document: shopDocument,
    onArtifact: (path, content) => {
      given.push([path, content]);
    },
  });

  assertEquals(artifacts, {});
  assertEquals(
    given.map(([path]) => path).sort(),
    Object.keys(manifest.files).sort(),
  );
  assertEquals(Object.fromEntries(given), shopFiles);
});

Deno.test("runArtifacts - rejects onArtifact with attribution: true, before the run", async () => {
  const given: string[] = [];

  await assertRejects(
    () =>
      runArtifacts({
        toGeneratorConfigMap: () => {
          throw new Error("the run started");
        },
        document: shopDocument,
        attribution: true,
        onArtifact: (path) => {
          given.push(path);
        },
      }),
    TypeError,
    "cannot be used together",
  );
  assertEquals(given, []);
});

Deno.test("runArtifacts - a run that fails after it gave a file has no files and a RUN_FAILED issue", async () => {
  const given: string[] = [];
  const args = {
    toGeneratorConfigMap: toConfigMap({ shapes, unlisted }),
    document: JSON.parse(schema),
  };

  const withCallback = await runArtifacts({
    ...args,
    onArtifact: (path) => {
      given.push(path);
    },
  });
  const collected = await runArtifacts(args);

  // The run gave a file, so the host has one to drop.
  assertEquals(given, ["shapes/Tag.generated.txt"]);

  for (const result of [withCallback, collected]) {
    assertEquals(result.artifacts, {});
    assertEquals(result.manifest.files, {});
    assertEquals(toRunFailed(result).length, 1);
  }
});

Deno.test("runArtifacts - an error that onArtifact throws fails the run", async () => {
  const result = await runArtifacts({
    toGeneratorConfigMap: shopConfigMap,
    document: shopDocument,
    onArtifact: () => {
      throw new Error("disk full");
    },
  });
  const [failure] = toRunFailed(result);

  assertExists(failure);
  assertStringIncludes(failure.message, "disk full");
  assertEquals(result.artifacts, {});
});

Deno.test("runArtifacts - an async onArtifact does not type-check", () => {
  const accepted: RunArtifactsArgs["onArtifact"] = (path) => {
    path.trim();
  };
  // @ts-expect-error the run does not wait for a promise or handle its error
  const refused: RunArtifactsArgs["onArtifact"] = async (path) => {
    await Promise.resolve(path);
  };

  assertExists(accepted);
  assertExists(refused);
});

Deno.test("runArtifacts - text and Swagger 2.0 fail the run", async () => {
  for (const document of [schema, { ...shopDocument, openapi: undefined, swagger: "2.0" }]) {
    const result = await runArtifacts({
      toGeneratorConfigMap: shopConfigMap,
      document,
    });

    assertEquals(toRunFailed(result).length, 1);
    assertEquals(result.artifacts, {});
  }
});

Deno.test("runArtifacts - rejects a clientSettings of the wrong shape with the issues of the route's 400", async () => {
  for (const text of ['{"skip":"all"}', '{"basePath":"/absolute"}']) {
    const clientSettings: ClientSettings = JSON.parse(text);
    const response = await post(toApp({ shapes }), "/artifacts", {
      clientSettings,
    });
    assertEquals(response.status, 400, text);

    const error = await assertRejects(
      () =>
        runArtifacts({
          toGeneratorConfigMap: toConfigMap({ shapes }),
          document: JSON.parse(schema),
          clientSettings,
        }),
      v.ValiError,
    );
    const { issues } = await response.json();

    assertEquals(
      error.issues.map((issue) => ({
        path: v.getDotPath(issue),
        message: issue.message,
      })),
      issues,
      text,
    );
  }
});

Deno.test("the src of a sidecar is schemaSrc, else the resolved source URL, else oas", async () => {
  const app = toApp({ shapes });
  const toSources = (
    { sidecars = {} }: { sidecars?: Record<string, { src: string }> },
  ) => [...new Set(Object.values(sidecars).map(({ src }) => src))];
  const run = (schemaSrc?: string) =>
    runArtifacts({
      toGeneratorConfigMap: toConfigMap({ shapes }),
      document: JSON.parse(schema),
      attribution: true,
      schemaSrc,
    });
  const request = async (fields: Record<string, unknown>) =>
    await (await post(app, "/artifacts", { attribution: true, ...fields }))
      .json();

  assertEquals(toSources(await run()), ["oas"]);
  assertEquals(toSources(await run("shop.json")), ["shop.json"]);
  assertEquals(toSources(await request({})), ["oas"]);
  assertEquals(toSources(await request({ schemaSrc: "shop.json" })), [
    "shop.json",
  ]);

  const source = "https://example.com/openapi.json";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(new Response(schema));

  try {
    const fetched = { schema: undefined, source };

    assertEquals(toSources(await request(fetched)), [source]);
    assertEquals(
      toSources(await request({ ...fetched, schemaSrc: "shop.json" })),
      ["shop.json"],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("runArtifacts - rejects when the logsPath folder does not exist", async () => {
  const folder = await Deno.makeTempDir();
  await Deno.remove(folder);

  await assertRejects(
    () =>
      runArtifacts({
        toGeneratorConfigMap: toConfigMap({ shapes }),
        document: JSON.parse(schema),
        logsPath: folder,
      }),
    Deno.errors.NotFound,
  );
});

Deno.test("the route and runArtifacts write the run's log file to logsPath", async () => {
  const toGeneratorConfigMap = toConfigMap({ shapes });
  const runs = [
    (logsPath: string) =>
      post(createServer({ toGeneratorConfigMap, logsPath }), "/artifacts", {}),
    (logsPath: string) =>
      runArtifacts({
        toGeneratorConfigMap,
        document: JSON.parse(schema),
        logsPath,
      }),
  ];

  for (const run of runs) {
    const logsPath = await Deno.makeTempDir();

    try {
      await run(logsPath);
      assertEquals([...Deno.readDirSync(logsPath)].length, 1);
    } finally {
      await Deno.remove(logsPath, { recursive: true });
    }
  }
});
