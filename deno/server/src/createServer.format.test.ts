import { assertEquals } from "@std/assert";
import {
  emptyEnrichmentSchema,
  toModelEntry,
  toModelProjectionBase,
} from "@skmtc/core";
import type {
  Enrichments,
  GeneratorsMapContainer,
  TransformModelArgs,
} from "@skmtc/core";
import type { Formatter } from "@skmtc/format/types";
import { PlainSnippet } from "./plainLang.test-support.ts";
import { createServer } from "./createServer.ts";

/** `POST /artifacts` on a server with a formatter. */

const ShapeBase = toModelProjectionBase<Enrichments>(PlainSnippet, {
  id: "shapes",
  toIdentifierName: ({ ref }) => `${ref.refName}Shape`,
  toIdentifierType: () => ({ type: "entity" }),
  toExportPath: ({ ref, toWorkspacePath }) =>
    toWorkspacePath(`@/shapes/${ref.refName}.txt`),
});

class Shape extends ShapeBase {
  override toString(): string {
    return `shape   of   ${this.ref.refName}`;
  }
}

const shapes = toModelEntry<Enrichments>({
  id: "shapes",
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Shape],
  transform({ context, ref }: TransformModelArgs): void {
    context.insert({ projection: Shape, ref });
  },
});

const generators: GeneratorsMapContainer<Enrichments> = { shapes };

const toGeneratorConfigMap = (() => generators) as <
  EnrichmentType = undefined,
>() => GeneratorsMapContainer<EnrichmentType>;

const schema = JSON.stringify({
  openapi: "3.0.0",
  info: { title: "Test", version: "1.0.0" },
  paths: {},
  components: { schemas: { Tag: { type: "string" } } },
});

const post = async (formatter: Formatter, fields: Record<string, unknown>) => {
  const app = createServer({ toGeneratorConfigMap, formatter });
  const response = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ schema, ...fields }),
  });
  assertEquals(response.status, 200);
  return await response.json();
};

/** Puts one space where the generator wrote three, after a new first line. */
const spaces: Formatter = ({ files }) =>
  Promise.resolve({
    files: Object.fromEntries(
      Object.entries(files).map((
        [path, content],
      ) => [path, `\n${content.replace(/ +/g, " ")}`]),
    ),
    warnings: [],
  });

const path = "shapes/Tag.generated.txt";

Deno.test("POST /artifacts - a formatter changes the files, the manifest and the sidecars together", async () => {
  const body = await post(spaces, { attribution: true });

  const content = "\nTagShape = shape of Tag";
  assertEquals(body.artifacts, { [path]: content });
  assertEquals(body.manifest.files[path].characters, content.length);
  assertEquals(body.manifest.files[path].lines, 2);

  const texts = body.sidecars[path].A.map((row: number[]) =>
    content.slice(row[5], row[6])
  );
  assertEquals(texts, ["TagShape = shape of Tag", "shape of Tag"]);
  assertEquals(body.generationMap.length, 1);
  assertEquals(body.formatWarnings, []);
});

Deno.test("POST /artifacts - an empty format list gives the files as the generator wrote them", async () => {
  const body = await post(spaces, { clientSettings: { format: [] } });

  assertEquals(body.artifacts, { [path]: "TagShape = shape   of   Tag" });
  assertEquals("formatWarnings" in body, false);
});

Deno.test("POST /artifacts - a formatter that fails costs a warning, not the run", async () => {
  const body = await post(() => Promise.reject(new Error("down")), {});

  assertEquals(body.artifacts, { [path]: "TagShape = shape   of   Tag" });
  assertEquals(body.formatWarnings, [{ message: "Could not format: down" }]);
});

Deno.test("POST /artifacts - the formatter gets the config of the request", async () => {
  const configs: unknown[] = [];
  const format = [{ formatter: "oxfmt", semi: false }];
  const formatter: Formatter = ({ config }) => {
    configs.push(config);
    return Promise.resolve({ files: {}, warnings: [] });
  };

  await post(formatter, { clientSettings: { format } });
  await post(formatter, {});

  assertEquals(configs, [format, undefined]);
});
