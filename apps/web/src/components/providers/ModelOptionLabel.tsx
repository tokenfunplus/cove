import { Badge } from "@/components/ui/badge";
import { ImageIcon, Type } from "lucide-react";
import { ModelBrandIcon } from "@/components/providers/ModelBrandIcon";
import { privacyModeLabel } from "@/components/providers/model-selection";
import { modelCatalogCopy as labels } from "@/messages/model-catalog";
import { modelsStyles } from "@/styles/models";
import { cn } from "@/lib/utils";
import type { ApplicationCopy } from "@/messages";
import type { ProviderModelMetadata } from "@cove/api-contract";

const compactTokens = new Intl.NumberFormat("en-US", { notation: "compact" });

export function modelSearchText(
  modelId: string,
  metadata?: ProviderModelMetadata,
): string {
  return [
    modelId,
    metadata?.name,
    metadata?.owner,
    ...(metadata?.capabilities ?? []),
    ...(metadata?.capabilities ?? []).map((capability) => labels[capability]),
  ]
    .filter(Boolean)
    .join(" ");
}

function price(value?: number) {
  return value === undefined
    ? "—"
    : `$${value.toLocaleString("en-US", { maximumFractionDigits: 8 })}`;
}

export function ModelOptionLabel({
  modelId,
  metadata,
  copy,
  showPrivacyMode = false,
  compact = false,
  providerName,
}: {
  modelId: string;
  metadata?: ProviderModelMetadata;
  copy: ApplicationCopy;
  showPrivacyMode?: boolean;
  compact?: boolean;
  providerName?: string;
}) {
  const mode = showPrivacyMode ? metadata?.privacy_mode : undefined;
  const name = metadata?.name || modelId;
  const hasPrice =
    metadata?.input_price_per_million !== undefined ||
    metadata?.output_price_per_million !== undefined;
  const hasDetails =
    hasPrice ||
    metadata?.context_length ||
    metadata?.max_output_tokens ||
    metadata?.capabilities?.length;
  const privacyBadge = mode ? (
    <Badge
      className={cn(
        modelsStyles.modelOption_badge,
        `model-option__badge model-option__badge--${mode}`,
      )}
      data-privacy-mode={mode}
    >
      {privacyModeLabel(mode, copy)}
    </Badge>
  ) : null;
  if (compact)
    return (
      <span className={modelsStyles.modelOption} title={modelId}>
        <ModelBrandIcon
          modelId={modelId}
          owner={metadata?.owner}
          className="size-4"
        />
        <span className={modelsStyles.modelOption_id}>{name}</span>
        {privacyBadge}
      </span>
    );
  const capabilities = metadata?.capabilities ?? [];
  const inputs = providerName
    ? capabilities.filter(capability => capability === "text_input" || capability === "image_input")
    : [];
  const badges = providerName
    ? capabilities.filter(capability => capability !== "text_input" && capability !== "image_input")
    : capabilities;
  const context = metadata?.context_length;
  const inputTypes = inputs.map(capability => labels[capability]).join(", ");
  return (
    <span className={modelsStyles.modelCatalogRow} data-model-id={modelId}>
      <ModelBrandIcon
        modelId={modelId}
        owner={metadata?.owner}
        className="mt-0.5 size-5"
      />
      <span className={modelsStyles.modelCatalogContent}>
        <span className={modelsStyles.modelCatalogHeading}>
          <strong title={modelId}>{name}</strong>
          {privacyBadge}
          {providerName && (inputTypes || context !== undefined) && (
            <span className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {inputTypes && (
                <span title={inputTypes + " · " + labels.capabilityNotice}>
                  {inputs.includes("image_input") ? <ImageIcon size={14} aria-hidden="true" /> : <Type size={14} aria-hidden="true" />}
                  <span className="sr-only">{inputTypes}</span>
                </span>
              )}
              {context !== undefined && (
                <span title={context.toLocaleString("en-US") + " " + labels.context} aria-hidden="true">
                  {compactTokens.format(context)}
                </span>
              )}
            </span>
          )}
        </span>
        {(name !== modelId || providerName) && (
          <span className={modelsStyles.modelCatalogId}>
            {providerName && <span aria-hidden="true">{providerName}{name !== modelId && " · "}</span>}
            {name !== modelId && modelId}
          </span>
        )}
        <span className={modelsStyles.modelCatalogStats}>
          {hasPrice && (
            <span>
              {labels.input} {price(metadata?.input_price_per_million)} /{" "}
              {labels.output} {price(metadata?.output_price_per_million)}{" "}
              {labels.perMillion}
            </span>
          )}
          {context !== undefined && (
            <span className={providerName ? "sr-only" : undefined}>
              {context.toLocaleString("en-US")} {labels.context}
            </span>
          )}
          {metadata?.max_output_tokens !== undefined && (
            <span>
              {metadata.max_output_tokens.toLocaleString("en-US")}{" "}
              {labels.maxOutput}
            </span>
          )}
          {!hasDetails && <span>{labels.detailsUnavailable}</span>}
        </span>
        {badges.length > 0 && (
          <span className={modelsStyles.modelCatalogCapabilities}>
            {badges.map((capability) => (
              <span key={capability} title={labels.capabilityNotice}>
                {labels[capability]}
              </span>
            ))}
          </span>
        )}
        {metadata?.description && (
          <span
            className="line-clamp-2 text-[10px] leading-relaxed text-muted-foreground"
            title={metadata.description}
          >
            {metadata.description}
          </span>
        )}
      </span>
    </span>
  );
}
