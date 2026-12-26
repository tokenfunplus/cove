import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { validDate } from "@/lib/calendar-date";
import { Button } from "./button";
import { FrontSelect } from "./front-select";
import { Input } from "./input";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const pad = (n: number) => String(n).padStart(2, "0");
const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const choices = (length: number) => Array.from({ length }, (_, index) => ({
  value: pad(index), label: pad(index),
}));
const hours = choices(24);
const minutes = choices(60);

function Calendar({ value, today, choose }: {
  value: string;
  today: string;
  choose: (value: string) => void;
}) {
  // Work with civil dates. Only the initial "today" comes from the device clock.
  const [month, setMonth] = useState(() => new Date((validDate(value) ? value : today).slice(0, 7) + "-01"));
  const monthKey = month.toISOString().slice(0, 7);
  const grid = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(validDate(value) ? value : today);
  const focusDay = useRef(false);
  const active = cursor.startsWith(monthKey) ? cursor : monthKey + "-01";
  useLayoutEffect(() => {
    if (focusDay.current) grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
    focusDay.current = false;
  }, [active]);
  function move(date: string, offset: number) {
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + offset);
    if (next.getUTCFullYear() < 1 || next.getUTCFullYear() > 9999) return;
    const day = next.toISOString().slice(0, 10);
    focusDay.current = true;
    setCursor(day);
    if (!day.startsWith(monthKey)) setMonth(new Date(day.slice(0, 7) + "-01"));
  }
  function adjacent(offset: number) {
    const next = new Date(month);
    next.setUTCMonth(next.getUTCMonth() + offset);
    return next;
  }
  const count = new Date(+adjacent(1) - 1).getUTCDate();
  return <>
    <div className="mb-2 flex items-center justify-between">
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Previous month"
        disabled={monthKey === "0001-01"} onClick={() => setMonth(adjacent(-1))}><ChevronLeft /></Button>
      <span aria-live="polite" className="text-sm font-medium">
        {month.toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" })}
      </span>
      <Button type="button" size="icon-sm" variant="ghost" aria-label="Next month"
        disabled={monthKey === "9999-12"} onClick={() => setMonth(adjacent(1))}><ChevronRight /></Button>
    </div>
    <div ref={grid} className="grid grid-cols-7 gap-0.5 text-center text-xs tabular-nums">
      {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(day =>
        <span key={day} className="pb-1 text-muted-foreground">{day}</span>)}
      {Array.from({ length: month.getUTCDay() }, (_, i) => <span key={i} />)}
      {Array.from({ length: count }, (_, i) => {
        const date = monthKey + "-" + pad(i + 1);
        return <Button key={date} type="button" size="sm" className="px-0 aria-[current=date]:underline"
          tabIndex={active === date ? 0 : -1}
          onKeyDown={event => {
            const delta = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[event.key];
            if (delta) {
              event.preventDefault();
              move(date, delta);
            }
          }}
          aria-label={date} aria-pressed={date === value} aria-current={date === today ? "date" : undefined}
          variant={date === value ? "default" : "ghost"} onClick={() => choose(date)}>{i + 1}</Button>;
      })}
    </div>
  </>;
}

function TimePicker({ value, choose }: { value: string; choose: (value: string) => void }) {
  const [hour, setHour] = useState(value.slice(0, 2));
  const [minute, setMinute] = useState(value.slice(3));
  return <>
    <div className="mb-3 grid grid-cols-2 gap-2">
      <FrontSelect label="Hour" options={hours} value={hour} onValueChange={setHour} />
      <FrontSelect label="Minute" options={minutes} value={minute} onValueChange={setMinute} />
    </div>
    <Button type="button" className="w-full" onClick={() => choose(hour + ":" + minute)}>Set time</Button>
  </>;
}

export function DateTimeField({ id, kind, label, value, disabled, onValueChange }: {
  id: string;
  kind: "date" | "time";
  label: string;
  value: string;
  disabled?: boolean;
  onValueChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const date = kind === "date";
  const clock = new Date();
  const today = [clock.getFullYear(), pad(clock.getMonth() + 1), pad(clock.getDate())].join("-");
  const now = pad(clock.getHours()) + ":" + pad(clock.getMinutes());
  const format = date ? "YYYY-MM-DD" : "HH:mm";
  const invalid = value !== "" && !(date ? validDate(value) : validTime(value));
  function choose(next: string) {
    onValueChange(next);
    setOpen(false);
  }
  return <div className="relative min-w-0">
    <Input id={id} type="text" aria-label={label} autoComplete="off" className="pr-10 tabular-nums"
      value={value} placeholder={format} disabled={disabled} aria-invalid={invalid}
      aria-describedby={invalid ? id + "-error" : undefined}
      onChange={event => onValueChange(event.target.value)} />
    {invalid && <span id={id + "-error"} className="text-xs text-destructive">Use {format}</span>}
    <Popover open={open && !disabled} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button type="button" size="icon-sm" variant="ghost" className="absolute top-1.5 right-1"
          disabled={disabled} aria-label={"Choose " + label.toLowerCase()}>
          {date ? <CalendarDays /> : <Clock />}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label={label}>
        {date ? <Calendar value={value} today={today} choose={choose} />
          : <TimePicker value={validTime(value) ? value : now} choose={choose} />}
        <div className="mt-2 flex justify-between border-t pt-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => choose("")}>Clear</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => choose(date ? today : now)}>
            {date ? "Today" : "Now"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  </div>;
}
