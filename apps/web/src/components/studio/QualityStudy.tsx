import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { FrontSelect } from "@/components/ui/front-select";
import { Input } from "@/components/ui/input";
import { addTrial, changeStudy, checks, outcomes, readStudy, trialResults } from "@/lib/workspace-study";

const options = (values: readonly string[]) => values.map(value => ({value, label: value}));

export function QualityStudy({ setup = false }: { setup?: boolean }) {
  const [study, refresh] = useState(readStudy);
  const [task, setTask] = useState<string>(checks[0]);
  const [outcome, setOutcome] = useState<string>(outcomes[0]);
  const [seconds, setSeconds] = useState("");
  const [status, notify] = useState("");
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    const sync = () => refresh(readStudy());
    window.addEventListener("cove-quality", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("cove-quality", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const start = () => notify(changeStudy("start") ? "" : "Could not start. Check browser storage.");
  return <Disclosure className="rounded-xl border px-3 py-2 text-xs">
    <DisclosureTrigger className="text-muted-foreground">
      Local quality study · {!study ? "Off" : study.stopped ? "Stopped" : "Recording"}
    </DisclosureTrigger>
    <DisclosureContent className="space-y-3 pt-3 leading-relaxed">
      <p>This optional study records time to a completed reply, comparison counts and checks you enter in Studio → Insights.
        Data stays in this browser. It excludes text, files and model names. Use one window for the study.</p>
      {!study ? <Button size="xs" variant="outline" onClick={start}>Start local study</Button> : <>
        <p>First completed reply from start · {study.firstReplyMs == null ? "—" : (study.firstReplyMs / 1000).toFixed(1) + " s"}
          <br />Successful follow-ups · {study.continued}/{study.comparisons}
          {study.comparisons > 0 && " (" + Math.round(100 * study.continued / study.comparisons) + "%)"}</p>
        <p className="text-muted-foreground">A comparison needs two completed replies. A follow-up needs a completed answer to the next turn in the same window before reload.</p>
        {!setup && <>
          {!study.stopped && <div className="grid gap-2 rounded-lg bg-muted/40 p-3">
            <FrontSelect label="Observed task" options={options(checks)} value={task} onValueChange={setTask} />
            <FrontSelect label="Outcome" options={options(outcomes)} value={outcome} onValueChange={setOutcome} />
            <label className="grid gap-1">Elapsed seconds
              <Input type="number" min={0} max={86400} step={1} value={seconds} disabled={outcome === "Missing follow-up"}
                onChange={e => setSeconds(e.target.value)} />
            </label>
            <Button size="xs" variant="outline" disabled={outcome !== "Missing follow-up" && (!seconds || !Number.isInteger(+seconds) || +seconds < 0 || +seconds > 86400)}
              onClick={() => {
                const ok = addTrial(task as typeof checks[number], outcome as typeof outcomes[number], outcome === "Missing follow-up" ? 0 : +seconds);
                notify(ok ? "Recorded on this device." : "Could not record. Each study supports up to 500 checks.");
                if (ok) setSeconds("");
              }}>Record check</Button>
          </div>}
          {study.trials.length > 0 && <div className="space-y-2">
            {trialResults(study).map(row => <div key={row.task}>
              <strong>{row.task}</strong> · {row.completed}/{row.total} completed
              {row.meanSeconds != null && " · Avg. " + row.meanSeconds + " s"}
              {row.repeated && " · Returned within 7 days"}
              {row.missing > 0 && " · " + row.missing + " missing"}
            </div>)}
            <p className="text-muted-foreground">Return means another completed check on a later study day within seven days of the first. Missing follow-ups count in totals.</p>
          </div>}
        </>}
        <div className="flex flex-wrap gap-2">
          {!study.stopped && <Button size="xs" variant="outline" onClick={() => notify(changeStudy("stop") ? "" : "Could not stop recording.")}>Stop recording</Button>}
          <Button size="xs" variant="ghost" onClick={() => {
            if (deleting) notify(changeStudy("delete") ? "Local study deleted." : "Could not clear storage.");
            setDeleting(!deleting);
          }}>{deleting ? "Confirm deletion" : "Delete study"}</Button>
          {deleting && <Button size="xs" variant="ghost" onClick={() => setDeleting(false)}>Cancel</Button>}
        </div>
      </>}
      {status && <p role="status">{status}</p>}
    </DisclosureContent>
  </Disclosure>;
}
