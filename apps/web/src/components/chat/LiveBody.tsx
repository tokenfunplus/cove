import type { ComponentProps } from "react";
import { useLiveTarget } from "@/hooks/chat/use-live-stream";
import { AssistantMessage } from "./AssistantMessage";
import { GenerationActivity } from "./ChatExperience";

// Only this target's activity timer and prose depend on its text. Leave
// metadata, comparison controls and other model cards on the status snapshot.
export function LiveBody({
  targetId, waiting, body, reasoning, phase, hideContent, interactive, visualReplies, ...activity
}: ComponentProps<typeof GenerationActivity> & {
  targetId?: string;
  waiting: boolean;
  hideContent?: boolean;
  interactive?: boolean;
  visualReplies?: boolean;
}) {
  const target = useLiveTarget(phase === "streaming" ? targetId : undefined);
  const content = target?.assistantBody ?? body;
  const thought = target ? target.reasoningBody : reasoning;
  return <>
    {waiting && <GenerationActivity {...activity} phase={phase} body={content} reasoning={thought} />}
    {hideContent ? (
      <p role="status">Reviewing the selected app actions…</p>
    ) : content || thought ? (
      <AssistantMessage content={content} reasoning={thought} streaming={phase === "streaming"}
        interactive={interactive} visualReplies={visualReplies} />
    ) : null}
  </>;
}
