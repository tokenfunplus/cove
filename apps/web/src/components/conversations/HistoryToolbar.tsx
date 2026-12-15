import { useId } from "react";
import { Check, Globe, Layers, ListFilter, MessageCircle, MessagesSquare, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioCard, RadioGroup } from "@/components/ui/radio-group";
import { historyCopy as copy } from "@/messages/history";
import { historyStyles as styles } from "@/styles/history";
import { defaultHistoryFilters, type HistoryFilters } from "./history-filters";

const kinds = { all: copy.allTypes, chat: copy.chat, browser: copy.browser, debate: copy.debate };
const icons = { all: Layers, chat: MessageCircle, browser: Globe, debate: MessagesSquare };

export function HistoryToolbar({ filters, onChange, count, counts, pending, archived }: {
  filters: HistoryFilters;
  onChange: (filters: HistoryFilters) => void;
  count: number;
  counts?: Record<HistoryFilters["kind"], number>;
  pending: boolean;
  archived: boolean;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const activity = { all: copy.allTime, today: copy.today, "7d": copy.last7Days, "30d": copy.last30Days };
  const active = Number(filters.activity !== "all") + Number(filters.kind !== "all");
  return <>
    <div className={styles.toolbar}>
      <div className={styles.heading}>
        <h2 className="text-xs font-medium tracking-normal">{archived ? copy.archived : copy.title}</h2>
        <span className={styles.count} role="status" aria-label={pending ? "Loading history results" : `${count} conversations`}>{pending ? "…" : count}</span>
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" className={styles.trigger} aria-label={copy.filterAction} title={copy.filterAction} data-filter-active={active ? "true" : undefined}>
            <ListFilter aria-hidden="true" strokeWidth={1.75} />
            {active > 0 && <span className={styles.indicator} aria-hidden="true">{active}</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent className={styles.content} aria-labelledby={titleId} aria-describedby={descriptionId}>
          <div className="flex min-h-6 items-center justify-between gap-2">
            <h3 className="text-sm font-semibold" id={titleId}>{copy.filters}</h3>
            {active > 0 && <Button type="button" size="xs" variant="ghost" onClick={() => onChange(defaultHistoryFilters)}>{copy.reset}</Button>}
          </div>
          <div className={styles.field}>
            <span>{copy.kind}</span>
            <RadioGroup
              className="gap-0.5"
              aria-label={copy.kind}
              value={filters.kind}
              onValueChange={kind => onChange({ ...filters, kind: kind as HistoryFilters["kind"] })}
            >
              {(Object.keys(kinds) as HistoryFilters["kind"][]).map(kind => {
                const Icon = icons[kind];
                return (
                  <RadioCard key={kind} value={kind} aria-label={kinds[kind]} className={styles.kind}>
                    <Icon aria-hidden="true" className="size-4" />
                    <span className="flex-1">{kinds[kind]}</span>
                    {counts && <span className="text-xs tabular-nums text-muted-foreground">{counts[kind]}</span>}
                    <Check aria-hidden="true" className="invisible size-4 group-data-[state=checked]/radio:visible" />
                  </RadioCard>
                );
              })}
            </RadioGroup>
          </div>
          <div className={styles.field}>
            <span>{copy.activity}</span>
            <Select value={filters.activity} onValueChange={value => onChange({ ...filters, activity: value as HistoryFilters["activity"] })}>
              <SelectTrigger className={styles.select} aria-label={copy.activity}><SelectValue /></SelectTrigger>
              <SelectContent className={styles.selectContent}>{Object.entries(activity).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <p id={descriptionId} className="text-xs leading-relaxed text-muted-foreground">{copy.description}</p>
        </PopoverContent>
      </Popover>
    </div>
    {active > 0 && <div className={styles.chips} aria-label="Active history filters">
      {filters.activity !== "all" && <Button type="button" size="xs" variant="outline" className={styles.chip} aria-label={copy.clearActivity} onClick={() => onChange({ ...filters, activity: "all" })}>{activity[filters.activity]}<X aria-hidden="true" /></Button>}
      {filters.kind !== "all" && <Button type="button" size="xs" variant="outline" className={styles.chip} aria-label={copy.clearKind} onClick={() => onChange({ ...filters, kind: "all" })}>{kinds[filters.kind]}<X aria-hidden="true" /></Button>}
    </div>}
  </>;
}
