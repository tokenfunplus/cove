import { messagesStyles } from "@/styles/messages";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ModelBrandIcon, modelBrand } from "@/components/providers/ModelBrandIcon";
import { ResponseDetails, VerificationStatus } from "./ResponseDetails";
import { formatTime } from "@/lib/format-date";
import { type ApplicationCopy } from "@/messages";
import { ChevronDown, Info } from "lucide-react";
import { useId, useState, type ComponentProps } from "react";

export function MessageMeta({
  snapshot,
  modelId = snapshot?.model_id,
  providerName = snapshot?.provider_name,
  stacked = false,
  createdAt,
  showDetails = true,
  ...details
}: Omit<ComponentProps<typeof ResponseDetails>, "trigger"> & {
  modelId?: string;
  providerName?: string;
  stacked?: boolean;
  showDetails?: boolean;
}) {
  const identity = (
    <>
      {modelId && (
        <span
          className="grid size-7 shrink-0 place-items-center rounded-[10px] bg-accent text-primary data-[brand=anthropic]:bg-peach/65 data-[brand=openai]:bg-success/10"
          data-brand={modelBrand(modelId)}
        >
          <ModelBrandIcon modelId={modelId} className="size-5" />
        </span>
      )}
      <span className={cn(messagesStyles.message_identity, stacked && "flex-col items-start gap-y-0")}>
        <span className={messagesStyles.message_roleName} title={modelId}>
          {modelId || details.copy.assistant}
        </span>
        <span className={messagesStyles.message_provider}>
          {providerName && <span className="line-clamp-2" title={providerName}>{providerName}</span>}
          {showDetails && <ChevronDown aria-hidden="true" className="size-3.5" />}
        </span>
      </span>
    </>
  );
  return (
    <div
      className={cn(messagesStyles.message_role, stacked ? "min-w-0" : "-ml-1.5 mb-3")}
      data-message-meta="assistant"
    >
      {showDetails ? (
        <ResponseDetails {...details} createdAt={createdAt} snapshot={snapshot} trigger={identity} />
      ) : (
        <span className={messagesStyles.message_pendingIdentity}>{identity}</span>
      )}
      <VerificationStatus verification={details.verification} mode={details.mode} />
      {createdAt ? (
        <time className={cn(messagesStyles.message_timestamp, "@max-[24rem]/byline:sr-only")} dateTime={createdAt}>
          {formatTime(createdAt)}
        </time>
      ) : null}
    </div>
  );
}

export function MessageFootnote({
  providerName,
  notice,
  copy,
}: {
  providerName?: string;
  notice?: string;
  copy: ApplicationCopy;
}) {
  const [open, setOpen] = useState(false);
  const noticeId = useId();
  return (
    <>
      <Button
        variant="ghost"
        aria-controls={noticeId}
        aria-expanded={open}
        className={messagesStyles.message_privacyToggle}
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <Info aria-hidden="true" size={14} />
        {copy.privacyNoticeToggle}
        <ChevronDown aria-hidden="true" size={13} />
      </Button>
      <div
        id={noticeId}
        hidden={!open}
        className={messagesStyles.message_privacyFootnote}
      >
        <p>
          This turn was sent to{" "}
          <strong>{providerName ?? copy.assistant}</strong> for computation.{" "}
          {notice}
        </p>
        <p className={messagesStyles.message_privacyFootnote_src}>
          {copy.privacyNoticeSource}
        </p>
      </div>
    </>
  );
}
