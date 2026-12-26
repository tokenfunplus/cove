import { useContext, useMemo, useState } from "react";
import { ArenaContext } from "./ArenaState";
import { readMatch, matchGroups, tasks } from "./arena-results";
import { Button } from "@/components/ui/button";
import { FrontSelect } from "@/components/ui/front-select";
import { Input } from "@/components/ui/input";
import { useModelPreferences } from "@/hooks/providers/use-model-preferences";
import { useStudio } from "./StudioContext";

type Group = ReturnType<typeof matchGroups>[number];

function GroupSummary({group}: {group: Group}) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const { preferences, savePreset } = useModelPreferences();
  const exists = preferences.presets.some(p => p.name === name.trim());
  return <section className="space-y-3 rounded-xl border p-3">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold">{group.task} · {group.n} {group.n === 1 ? "vote" : "votes"}</h4>
      <Button variant="outline" size="xs" aria-expanded={saving} onClick={() => setSaving(!saving)}>
        {saving ? "Cancel" : "Save these models"}
      </Button>
    </header>
    {saving && <div className="flex flex-wrap gap-2">
      <Input value={name} onChange={e => setName(e.target.value)} className="h-8 min-w-28 flex-1" aria-label="Combination name"
        placeholder="Combination name" maxLength={60} />
      <Button size="xs" disabled={!name.trim() || exists} onClick={() => {
        savePreset(name, group.rows.map(({item}) => ({providerId:item.providerId, modelId:item.modelId})));
        setSaved(true); setSaving(false); setName("");
      }}>Save combination</Button>
      {exists && <p role="status" className="w-full text-xs">That name is already in use.</p>}
    </div>}
    {saved && <p role="status" className="text-xs text-primary">Saved in Compare. Active models unchanged.</p>}
    {group.rows.map(({item, count, time, cost}) => <div key={JSON.stringify([item.providerId,item.modelId])}>
      <div className="flex justify-between gap-2 text-[13px]">
        <span className="min-w-0 wrap-anywhere">{item.label}</span>
        <strong className="shrink-0 tabular-nums">{count}/{group.n} · {Math.round(100 * count / group.n)}%</strong>
      </div>
      <div className="mt-1 text-xs text-muted-foreground tabular-nums">
        Avg. time {time ? (time.value / 1000).toFixed(2) + " s (" + time.n + ")" : "—"} · Est. cost per reply {cost ? (cost.value > 0 && cost.value < .0001 ? "<$0.0001" : "$" + cost.value.toFixed(4)) + " (" + cost.n + ")" : "—"}
      </div>
    </div>)}
  </section>;
}

export function ArenaBreakdown() {
  const arena = useContext(ArenaContext)!;
  const studio = useStudio();
  const [task, filter] = useState("All tasks");
  const groups = useMemo(() => matchGroups(Array.from(arena.choices, ([id, v]) => readMatch(id, v.name))
    .flatMap(m => m && (task === "All tasks" || m.task === task) ? [m] : [])), [arena.choices,task]);
  const [limit, show] = useState(5);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <FrontSelect ariaLabel="Filter picks by task" value={task} className="h-8 w-40" onValueChange={next => {filter(next); show(5);}}
        options={["All tasks", ...tasks].map(t => ({value:t,label:t}))}/>
      {studio && <Button variant="ghost" size="xs" onClick={() => studio.open("insights")}>Usage insights</Button>}
    </div>
    <p className="text-xs leading-relaxed text-muted-foreground">
      Only votes with the same eligible models and task are compared. Averages show the number of measurements in parentheses. Prices are estimates at voting time.
    </p>
    {!groups.length && <p className="text-xs">No matching rounds. Earlier picks count toward totals only.</p>}
    {groups.slice(0,limit).map(group => <GroupSummary key={group.key} group={group} />)}
    {groups.length > limit && <Button variant="outline" size="sm" onClick={() => show(limit + 5)}>More groups</Button>}
  </div>;
}
