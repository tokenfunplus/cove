// Emit structural TypeScript types for the wire schemas. Bounds, formats and
// conditional constraints are checked against actual responses in Go tests.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../packages/api-contract/", import.meta.url);
const output = new URL("src/generated.ts", root);
const documents = new Map();
const names = new Map();

function register(file, name) {
  const id = file + ".schema.json";
  const schema = JSON.parse(readFileSync(new URL("schemas/" + id, root), "utf8"));
  documents.set(id, schema);
  names.set(schema, name);
  return schema.properties;
}

register("error-envelope", "ErrorEnvelope");
const settings = register("settings", "WorkspaceSettingsSnapshot");
const speech = register("speech-settings", "SpeechSettings");
const provider = register("provider-profile", "ProviderProfile");
const attachment = register("attachment", "AttachmentSnapshot");
const project = register("project", "Project");
register("project-context", "ProjectContext");
register("project-generation-context", "ProjectContextEnvelope");
register("generation-context", "GenerationContext");
const generation = register("generation", "Generation");
const batch = register("generation-batch", "GenerationBatch");
const event = register("generation-batch-event", "GenerationBatchEvent");
const definitions = documents.get("generation.schema.json").$defs;
for (const [key, schema] of Object.entries(definitions)) {
  names.set(schema, key[0].toUpperCase() + key.slice(1));
}

// Keep public names stable even for types embedded inside other responses.
const verification = definitions.generationVerification.properties;
const app = attachment.app_context;
for (const [name, schema] of Object.entries({
  ThemePreference: settings.theme,
  LocalePreference: settings.locale,
  SpeechPreset: speech.presets.items,
  SpeechProviderId: speech.cloud_profiles.propertyNames,
  SpeechProviderChoice: speech.provider,
  SpeechProfile: speech.profiles.additionalProperties,
  CloudSpeechProfile: speech.cloud_profiles.additionalProperties,
  ActiveModelTarget: settings.active_model_set.items,
  LocalModelArtifact: provider.local_model,
  ProviderKind: provider.kind,
  ProviderAuthMethod: provider.auth_method,
  ProviderModelPrivacyMode: definitions.providerSnapshot.properties.privacy_mode,
  SourceSection: attachment.sections.items,
  MemoryScope: attachment.memory.properties.scope,
  AppReference: app,
  AppReferenceItem: app.properties.result.properties.items.items,
  ProjectSource: project.sources.items,
  GenerationContextMessage: documents.get("generation-context.schema.json").items,
  GenerationState: generation.state,
  GenerationBatchState: batch.state,
  GenerationTarget: batch.targets.items,
  GenerationTargetAttempt: batch.targets.items.properties.generation,
  GenerationEventType: event.type,
  MiniAppTurnScope: definitions.generationConfigurationSnapshot.properties.mini_app,
  GenerationVerificationStatus: verification.status,
  VerificationLanes: verification.lanes,
  VerificationLaneStatus: verification.lanes.properties.gateway,
  VerificationEvidence: verification.evidence,
})) {
  if (!schema || names.has(schema)) throw new Error("Invalid schema binding for " + name);
  names.set(schema, name);
}

function reference(ref, document) {
  const [file, pointer] = ref.split("#");
  let target = file ? documents.get(file) : document;
  for (const key of pointer?.split("/").slice(1) ?? []) target = target?.[key];
  if (!target || !names.has(target)) throw new Error("Unbound reference " + ref);
  return names.get(target);
}

function render(schema, document, indent = "", inline = false) {
  if (!inline && names.has(schema)) return names.get(schema);
  if (schema.$ref) {
    const name = reference(schema.$ref, document);
    const omitted = Object.entries(schema.properties ?? {}).filter(([, value]) => value === false);
    return omitted.length ? `Omit<${name}, ${omitted.map(([key]) => JSON.stringify(key)).join(" | ")}>` : name;
  }
  if ("const" in schema) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  if (schema.anyOf) return schema.anyOf.map((item) => render(item, document, indent)).join(" | ");
  if (Array.isArray(schema.type)) return schema.type.map((type) => render({ type }, document)).join(" | ");
  switch (schema.type) {
    case "integer": return "number";
    case "string": case "boolean": case "number": case "null": return schema.type;
    case "array": {
      const item = render(schema.items, document, indent);
      if (schema.minItems === 2 && schema.maxItems === 2) return `[${item}, ${item}]`;
      return `Array<${item}>`;
    }
    case "object": {
      if (!schema.properties && schema.additionalProperties === true) return "Record<string, unknown>";
      if (!schema.properties && typeof schema.additionalProperties === "object") {
        const value = render(schema.additionalProperties, document, indent);
        if (!schema.propertyNames) return `Record<string, ${value}>`;
        return `Partial<Record<${render(schema.propertyNames, document, indent)}, ${value}>>`;
      }
      if (!schema.properties || schema.additionalProperties !== false) break;
      const fields = Object.entries(schema.properties).map(([key, child]) => {
        const optional = schema.required?.includes(key) ? "" : "?";
        const field = /^\w+$/.test(key) ? key : JSON.stringify(key);
        return `${indent}  ${field}${optional}: ${render(child, document, indent + "  ")};`;
      });
      return "{\n" + fields.join("\n") + "\n" + indent + "}";
    }
    case undefined:
      if (!Object.keys(schema).length) return "unknown";
  }
  throw new Error("Unsupported schema shape " + JSON.stringify(schema));
}

const types = [];
function visit(node, document) {
  if (!node || typeof node !== "object") return;
  if (names.has(node)) types.push(`export type ${names.get(node)} = ${render(node, document, "", true)};`);
  for (const child of Object.values(node)) visit(child, document);
}
for (const document of documents.values()) visit(document, document);
const source = "// Generated by pnpm run generate:contract. Edit the JSON schemas instead.\n\n" + types.join("\n\n") + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8") !== source) {
    throw new Error("API types are stale. Run pnpm run generate:contract.");
  }
} else {
  writeFileSync(output, source);
}
