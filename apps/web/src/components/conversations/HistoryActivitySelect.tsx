import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { historyCopy as copy } from "@/messages/history";
import { historyStyles as styles } from "@/styles/history";
import type { HistoryFilters } from "./history-filters";

export function HistoryActivitySelect({ activity, filters, onChange }: {
  activity: Record<HistoryFilters["activity"], string>;
  filters: HistoryFilters;
  onChange: (filters: HistoryFilters) => void;
}) {
  return (
    <Select value={filters.activity} onValueChange={value => onChange({ ...filters, activity: value as HistoryFilters["activity"] })}>
      <SelectTrigger className={styles.select} aria-label={copy.activity}><SelectValue /></SelectTrigger>
      <SelectContent className={styles.selectContent}>{Object.entries(activity).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
