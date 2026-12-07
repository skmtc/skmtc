import { toTsModelProjectionBase } from '@skmtc/lang-typescript'
import { toModelPath, toSchemaName } from './naming.ts'
import { toEnrichmentSchema, type EnrichmentSchema } from "./enrichments.ts";
import denoJson from "../deno.json" with { type: "json" };

export const ZodBase = toTsModelProjectionBase<EnrichmentSchema>({
  id: denoJson.name,

  // This clone's names keep each refName apart (see naming.ts).
  toIdentifierName({ ref }): string {
    return toSchemaName(ref.refName);
  },

  toIdentifierType: () => ({ type: "variable" }),

  // The file follows the refName, shared with the gen-typescript clone's type
  // (see naming.ts).
  toExportPath({ ref }): string {
    return toModelPath(ref.refName);
  },

  toEnrichmentSchema,
});
