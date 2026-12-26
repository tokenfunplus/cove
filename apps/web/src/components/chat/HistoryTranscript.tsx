import { useQuery } from "@tanstack/react-query";
import { getConversation } from "@/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";

// Keep browser Find, selection and screen-reader access to the entire saved
// text without mounting a full React message tree for every turn.
export function HistoryTranscript({ id, close }: { id: string; close: () => void }) {
  const transcript = useQuery({
    queryKey: ["history-transcript", id],
    gcTime: 0, retry: false, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const { messages } = await getConversation(id, undefined, signal);
      const parts: string[] = [];
      for (let i = 0; i < messages.length; i += 100) {
        parts.push(messages.slice(i, i + 100).map(message => {
          const label = message.role === "user" ? "You" : message.provider_snapshot?.model_id || message.role;
          return label + "\n" + message.body;
        }).join("\n\n"));
      }
      return { count: messages.length, parts };
    },
  });
  return <Dialog open onClose={close} className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
    <DialogOverlay />
    <DialogContent className="flex max-h-[90dvh] w-full max-w-3xl flex-col gap-3 rounded-2xl bg-card p-5">
      <header className="flex items-center justify-between gap-3">
        <DialogTitle className="font-semibold">Full text transcript</DialogTitle>
        <Button size="sm" variant="outline" onClick={close}>Back to chat</Button>
      </header>
      {transcript.isError ? <p role="alert">Could not open saved text. <Button variant="outline" size="sm"
        onClick={() => void transcript.refetch()}>Retry</Button></p>
        : !transcript.data ? <p role="status">Loading saved messages…</p>
        : <>
          <p className="text-xs text-muted-foreground">{transcript.data.count.toLocaleString("en")} saved messages · Use Find to search. Open the chat to see attachments and interactive replies.</p>
          <div className="min-h-0 space-y-6 overflow-auto border-t pt-4" tabIndex={0} aria-label="Saved messages" role="region">
            {transcript.data.parts.map((part,i) =>
              <div key={i} data-transcript-block className="text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere"
                style={{contentVisibility:"auto", containIntrinsicSize:"auto 6500px"}}>{part}</div>)}
          </div>
        </>}
    </DialogContent>
  </Dialog>;
}
