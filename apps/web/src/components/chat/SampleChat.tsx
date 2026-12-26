import { useState } from "react";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";

export function SampleChat() {
  const [days, setDays] = useState(2);
  const [room, setRoom] = useState(110);
  const total = days * (room + 35) + 60;
  return (
    <section aria-label="Sample chat" className="mt-3 rounded-2xl border border-border bg-card p-4 text-sm">
      <p className="text-xs font-medium text-muted-foreground">Interactive example · No model, network or saved history</p>
      <p className="mt-3 ml-auto w-fit rounded-2xl bg-accent px-4 py-2">Can I spend a weekend by the sea for $400?</p>
      <div className="my-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xl tracking-tight [font-family:var(--welcome-font,inherit)]">A weekend on the coast</h3>
        <output className={total > 400 ? "text-destructive" : "text-primary"} aria-live="polite">
          ${total} · ${Math.abs(400 - total)} {total > 400 ? "over budget" : "left"}
        </output>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>Nights · {days}<Slider aria-label="Nights" min={1} max={4} value={days} onValueChange={setDays} /></div>
        <div>Room per night · ${room}<Slider aria-label="Room per night" min={60} max={200} step={5} value={room} onValueChange={setRoom} /></div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Room ${room * days} · Meals ${days * 35} · Train $60</span>
        <Button size="xs" variant="ghost" type="button" onClick={() => { setDays(2); setRoom(110); }}>Reset example</Button>
      </div>
    </section>
  );
}
