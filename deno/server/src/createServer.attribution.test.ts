import { assertEquals, assertExists, assertStringIncludes } from "@std/assert";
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
  toSchemaComponentRef,
} from "@skmtc/core";
import type {
  Enrichments,
  GeneratedValue,
  GeneratorsMapContainer,
  Lang,
  RefName,
  TransformModelArgs,
} from "@skmtc/core";
import { createServer } from "./createServer.ts";

/**
 * `POST /artifacts` with and without attribution, on generators that write
 * real files. Neutral doubles: the server depends on no language package.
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

const toApp = (generators: GeneratorsMapContainer<Enrichments>) =>
  createServer({
    toGeneratorConfigMap: (() => generators) as <
      EnrichmentType = undefined,
    >() => GeneratorsMapContainer<EnrichmentType>,
  });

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
