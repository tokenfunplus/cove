import { useVisualField } from "../studio/visual-field";
import { useState, type ReactNode } from "react";
import {
  AlignLeft, Bookmark, BookmarkCheck, BookOpen, CalendarDays, Check,
  Coffee, LibraryBig, Lightbulb, ListChecks, Mail, MessagesSquare, Shuffle,
} from "lucide-react";
import tides from "@/assets/idea-tides.webp";
import edition from "@/assets/idea-edition.webp";
import lake from "@/assets/idea-lake.webp";
import day from "@/assets/lighthouse-day.webp";
import night from "@/assets/lighthouse-night.webp";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioCard, RadioGroup } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
export { parseRichReply } from "@/lib/chat/rich-reply";
import { agendaLengths, resizeAgenda, timeLabel, type RichReplyData } from "@/lib/chat/rich-reply";
import { richReplyStyles as styles } from "@/styles/rich-reply";
import { FollowUpChips, type FollowUp } from "./FollowUpChips";
import { useHighlights } from "./ChatHighlights";
import { MarkdownMessage } from "./MarkdownMessage";

type Props = {
  parsed: RichReplyData;
  report?: (text: string) => ReactNode;
  conversationId: string;
  messageId: string;
  prompt?: string;
  children: ReactNode;
  onDraft?: (text: string) => void;
  isSaved?: (text: string) => boolean;
  onSave?: (text: string) => void;
};

type Ideas = Extract<RichReplyData, { kind: "ideas" }>;
type Agenda = Extract<RichReplyData, { kind: "agenda" }>;
type ViewProps = Pick<Props, "children" | "onDraft" | "report"> & { keepSource?: boolean };

// Only the reading view changes. The source, selections for later turns,
// export and verification evidence still belong to the original response.
export function RichReply({ conversationId, messageId, parsed, ...props }: Props) {
  const key = conversationId + "/" + messageId;
  const keepSource = useHighlights()?.entries.some(item => item.id === messageId && item.kind === "quote");
  return parsed.kind === "ideas"
    ? <IdeaShelf key={key} data={parsed} keepSource={keepSource} {...props} />
    : <LiveAgenda key={key} data={parsed} keepSource={keepSource} {...props} />;
}

function ReadingView({ data, children, source, keepSource, suggestions, onDraft }: ViewProps & {
  data: RichReplyData;
  source: ReactNode;
  suggestions: FollowUp[];
}) {
  const [original, setOriginal] = useState(false);
  const ideas = data.kind === "ideas";
  return (
    <div className={styles.root} data-rich-reply={data.kind}>
      {/* Keep a stable Markdown range for saved quotes without storing a copy of the text. */}
      {(original || keepSource) && <div data-quote-source hidden={!original}>{source}</div>}
      <div hidden={original} data-visual-content>
        {data.intro && <div className={styles.copy}><MarkdownMessage content={data.intro} /></div>}
        {children}
        {data.outro && <div className="mt-3"><MarkdownMessage content={data.outro} /></div>}
      </div>
      <div className={styles.controls}>
        {!original && onDraft && (
          <div className="min-w-0 flex-[1_1_350px]">
            <FollowUpChips onDraft={onDraft} items={suggestions} />
          </div>
        )}
        <Button type="button" variant="ghost" size="sm" className={styles.toggle}
          onClick={() => setOriginal(value => !value)}>
          {!original ? <AlignLeft aria-hidden="true" /> :
            ideas ? <LibraryBig aria-hidden="true" /> : <CalendarDays aria-hidden="true" />}
          {original ? (ideas ? "Show ideas" : "Show agenda") : "Original text"}
        </Button>
      </div>
    </div>
  );
}

const covers = [tides, edition, lake];

function IdeaShelf({ data, prompt, onSave, isSaved, onDraft, children, keepSource, report }:
  ViewProps & Pick<Props, "prompt" | "onSave" | "isSaved"> & { data: Ideas }) {
  const [choice, setChoice] = useVisualField("choice", "0");
  const { title, description } = data.ideas[Number(choice)];
  const saved = isSaved?.(title);
  const invitation = /\b(?:club|event|gathering|party|meeting)\b|\u8bfb\u4e66\u4f1a|\u805a\u4f1a|\u6d3b\u52a8/iu.test(prompt ?? "");
  const suggestions = [
    invitation
      ? { icon: Mail, label: "Draft an invitation", prompt: "Write a short invitation using the name “" + title + "”." }
      : { icon: Lightbulb, label: "Develop this idea", prompt: "Expand on “" + title + "” with a concrete example." },
    { icon: Shuffle, label: "More like this", prompt: "Give me three more ideas in the spirit of “" + title + "”." },
  ];
  return (
    <ReadingView data={data} onDraft={onDraft} suggestions={suggestions} source={children} keepSource={keepSource}>
      {report?.(title + " · " + description)}
      {data.heading && <h3 className={styles.title}>{data.heading}</h3>}
      <RadioGroup
        aria-label="Visual ideas"
        value={choice}
        onValueChange={setChoice}
        className={cn(styles.shelf, data.ideas.length === 2 && "grid-cols-2 max-w-md mx-auto",
          data.ideas.length === 4 && "grid-cols-4 @max-[520px]/rich:grid-cols-2")}
      >
        {data.ideas.map((idea, index) => {
          const accent = index % covers.length;
          const width = idea.title.replace(/[^\x00-\x7f]/gu, "xx").length;
          return (
            <RadioCard className={styles.cover} key={idea.title} value={String(index)}
              aria-label={idea.title} title={idea.title} data-visual-idea={report ? idea.title : undefined}>
              <img alt="" width={504} height={644} loading="lazy" draggable={false}
                className={cn("block size-full rounded-[inherit]", index === 3 && "hue-rotate-60")}
                src={covers[accent]} />
              <span aria-hidden="true" dir="auto" className={cn(styles.ink[accent],
                width <= 15 ? "text-[18cqw]" : width <= 17 ? "text-[16cqw]"
                  : width <= 24 ? "text-[13cqw]" : "text-[10cqw]", styles.lettering)}>
                <span className="line-clamp-3">{idea.title}</span>
              </span>
              <span className={styles.chosen}>
                <Check className="size-3.5 stroke-[2.5]" aria-hidden="true" />
              </span>
            </RadioCard>
          );
        })}
      </RadioGroup>
      <div className={styles.idea}>
        <div aria-live="polite" className="min-w-0">
          <h3 dir="auto" className={styles.title}>{title}</h3>
          {description && <p dir="auto" className={styles.description}>{description}</p>}
        </div>
        {onSave && (
          <Button type="button" variant="outline" size="sm" className={styles.save}
            aria-pressed={!!saved} onClick={() => onSave(title)}>
            {saved ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
            {saved ? "Saved" : "Save idea"}
          </Button>
        )}
      </div>
    </ReadingView>
  );
}

function lengthLabel(total?: number) {
  if (total === undefined) return "As listed";
  if (total === 90) return "1½ hrs";
  if (total % 60 === 0) return total === 60 ? "1 hr" : total / 60 + " hrs";
  return total + " min";
}

function LiveAgenda({ data, onDraft, children, keepSource, report }: ViewProps & { data: Agenda }) {
  const [length, setLength] = useVisualField<number | undefined>("length", undefined);
  const [done, setDone] = useVisualField<boolean[]>("done", []);
  const lengths = agendaLengths(data.activities);
  const activities = resizeAgenda(data.activities, length);
  const time = (minutes: number) => timeLabel(minutes, data.meridiem);
  const end = activities.at(-1)?.end;
  const originalEnd = data.activities.at(-1)?.end;
  const total = originalEnd === undefined ? undefined : originalEnd - data.activities[0].start;
  const range = time(activities[0].start) + (end === undefined ? "" : " – " + time(end));
  const summary = activities.map(({ start, label }) => time(start) + " · " + label).join("\n");
  const suggestions = [
    { icon: ListChecks, label: "Make a checklist", prompt: "Make a preparation checklist for this schedule (" + range + ").\n" + summary },
    { icon: Mail, label: "Invite the group", prompt: "Draft an invitation for this schedule (" + range + ").\n" + summary },
  ];
  return (
    <ReadingView data={data} onDraft={onDraft} suggestions={suggestions} source={children} keepSource={keepSource}>
      {report?.(activities.map(({ start, end, label }, i) =>
        (done[i] ? "[x] " : "[ ] ") + time(start) + (end === undefined ? "" : " – " + time(end)) + " · " + label,
      ).join("\n"))}
      <section className={styles.agenda} aria-label="Live agenda">
        <div className={styles.header}>
          <div className={styles.light} aria-hidden="true">
            <img alt="" className="w-full dark:hidden" width={1460} height={400} src={day} />
            <img alt="" className="hidden w-full dark:block" width={1460} height={400} src={night} />
          </div>
          <div className="max-w-[51%]">
            <div className={styles.clock} aria-live="polite">
              <CalendarDays aria-hidden="true" className="size-3.5" />
              {range}
            </div>
            <h3 className={styles.title}>{data.heading || "Agenda"}</h3>
          </div>
        </div>
        <div className={styles.events}>
          {activities.map(({ start, end, label }, index) => {
            const Icon = /\b(?:coffee|tea|break|lunch)\b/i.test(label) ? Coffee
              : /\b(?:read|reading|book|study)\b/i.test(label) ? BookOpen
              : index === activities.length - 1 ? MessagesSquare : Lightbulb;
            return (
              <label key={index} className={styles.event}>
                <span className="text-[13px] font-medium tabular-nums">{time(start)}</span>
                <span className={styles.icon}><Icon className="size-4" aria-hidden="true" /></span>
                <span className={cn("min-w-0 font-medium [overflow-wrap:anywhere]", done[index] && "text-muted-foreground line-through")}>
                  {label}
                </span>
                <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                  {end !== undefined && end - start + " min"}
                </span>
                <Checkbox className="size-4.5 rounded-full border-border-strong" checked={!!done[index]}
                  onCheckedChange={checked => setDone(previous => {
                    const next = previous.slice();
                    next[index] = checked === true;
                    return next;
                  })} />
              </label>
            );
          })}
        </div>
        {lengths.length > 1 && (
          <div className={styles.summary}>
            <RadioGroup aria-label="Meeting length" className={styles.lengths}
              value={String(length ?? "original")}
              onValueChange={value => setLength(value === "original" ? undefined : Number(value))}>
              {lengths.map(value => (
                <RadioCard className={styles.length} key={value ?? "original"} value={String(value ?? "original")}>
                  {lengthLabel(value ?? total)}
                </RadioCard>
              ))}
            </RadioGroup>
            {length && <span className="text-xs text-muted-foreground">Adjusted locally</span>}
          </div>
        )}
      </section>
    </ReadingView>
  );
}
