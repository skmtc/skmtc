# Webhook generators

> The fourth generator flavor, for OpenAPI 3.1 and 3.2 webhooks: `toWebhookEntry`,
> `toWebhookProjectionBase` (via `toTsWebhookProjectionBase`), and
> `context.insert` with a `webhook`. Same shape as the operation flavor, with an
> `OasWebhook` in place of an `OasOperation`.

Source:

- `skmtc/deno/core/dsl/webhook/toWebhookEntry.ts`
- `skmtc/deno/core/dsl/webhook/toWebhookProjectionBase.ts`
- `skmtc/deno/core/dsl/webhook/WebhookDriver.ts`
- `skmtc/deno/core/oas/webhook/Webhook.ts`
- `skmtc/deno/lang-typescript/src/toTsWebhookProjectionBase.ts`
- `skmtc/deno/gen-ts-webhook/` — the worked example

## What a webhook is

An OpenAPI **3.1** or **3.2** document can declare a top-level `webhooks` map:
calls the *server* makes to the consumer. Structurally each webhook is
an Operation Object — the same `parameters`, `requestBody`, `responses`
— but keyed by a **name** rather than a URL path, and with inverted
semantics: `requestBody` is the payload delivered *to* the consumer's
handler, and `responses` is what the handler returns to acknowledge.

That inversion is why webhooks are a distinct subject in the parsed
document — `OasWebhook`, carrying `name` and `method` where an
`OasOperation` carries `path` and `method` — and never routed through
an operation generator. A generator that emits client calls would emit
exactly the wrong thing for a webhook.

## The three pieces

Each mirrors its operation-flavor sibling; only the subject changes.

| Piece | Webhook flavor | Operation sibling |
| --- | --- | --- |
| Entry factory | `toWebhookEntry({ id, transform, toEnrichmentSchema, … })` | [`toOasOperationEntry`](entry-factories.md) |
| Projection base | `toTsWebhookProjectionBase<E>({ id, toIdentifierName, toIdentifierType, toExportPath, … })` | [`toTsOasOperationProjectionBase`](projection-bases.md) |
| Insert | `context.insert({ projection, webhook, variant? })` | [`context.insert({ projection, operation, variant? })`](generate-context.md#insertargs-inserted) |

The entry's `transform` receives `{ context, webhook, variant }` and,
as in every flavor, produces no output by returning — it calls
`context.insert(...)`, which runs the `WebhookDriver`
(cache-keyed by identifier name + export path, deduplicated like any
other Definition) and returns an `Inserted`.

The static surface of a webhook projection matches the other flavors:
`toIdentifierName` (pure, the cache-key half), `toIdentifierType` and
`toExportPath`. `isSupported` and `toEnrichmentSchema` are keys of the
entry only.

## Enrichments and variants

Webhook enrichments route as
`enrichments[generatorId][name][method][variant]` — the webhook **name**
sits in the slot the operation flavor gives to `path`. Variants default
to `'main'`; an entry opts in by declaring `supportsVariant: () => true`,
and the engine then fans out one `transform` call per variant declared
in the consumer's enrichment block.

## The worked example

`@skmtc/gen-ts-webhook` emits one handler type per webhook and is small
enough to read in one sitting. Its entire entry:

```ts
export const tsWebhookEntry = toWebhookEntry({
  id: denoJson.name,
  transform({ context, webhook, variant }) {
    context.insert({ projection: WebhookHandler, webhook, variant })
  },
  toEnrichmentSchema: () => emptyEnrichmentSchema
})
```

And its projection base — identifier `<PascalName>WebhookHandler`,
export path `@/webhooks/<PascalName>.generated.ts`:

```ts
export const WebhookHandlerBase = toTsWebhookProjectionBase<EmptyEnrichments>({
  id: denoJson.name,
  toIdentifierName({ webhook }) {
    return `${toPascalCase(webhook.name)}WebhookHandler`
  },
  toIdentifierType: () => ({ type: 'type' }),
  toExportPath({ webhook, toWorkspacePath }) {
    return toWorkspacePath(`@/webhooks/${toPascalCase(webhook.name)}.generated.ts`)
  }
})
```

## Common questions

### Do webhooks work on OpenAPI 3.0 documents?

No — the `webhooks` map is a 3.1 and 3.2 feature. A 3.0 document has no
webhook subjects, so a webhook generator produces nothing (and that is
not an error).

### Can a webhook projection insert models?

Yes. The base class has the same `insert` as the other flavors. A
handler type can thus pull in the payload schema as a normal model
definition. A webhook can have no payload, so `toPayloadSchema()` gives a
`Maybe`. Insert the model inside `map`:

```ts
this.payload = webhook
  .toPayloadSchema()
  .map(ref => this.insert({ projection: TsProjection, ref }).toName())
```

`toPayload()`, `toAckResponse()` and `toAckResponseCode()` give a `Maybe`
too.

## See also

- [Entry factories](entry-factories.md) — the shared entry shape
- [Projection bases](projection-bases.md) — the shared base shape
- [GenerateContext](generate-context.md) — `insert` and its forms
- [Enrichments](../../concepts/enrichments.md) — the routing structure the name/method
  pair plugs into
