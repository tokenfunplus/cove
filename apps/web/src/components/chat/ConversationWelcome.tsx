import { welcomeStyles } from "@/styles/welcome";
import { SkinIllustration } from "@/components/chat/SkinIllustration";
import { useSkin } from "@/theme/skin";
import { Button } from "@/components/ui/button";
import { CoveMark } from "@/components/ui/CoveMark";
import { Columns2, FileText, PenLine, Sparkles } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useState } from "react";
import { Postmark } from "./Postmark";
import tides from "@/assets/idea-tides.webp";
import edition from "@/assets/idea-edition.webp";
import day from "@/assets/lighthouse-day.webp";
import night from "@/assets/lighthouse-night.webp";
import { type ApplicationCopy } from "@/messages";

export function ConversationWelcome({ copy }: { copy: ApplicationCopy }) {
  const skin = useSkin();
  return (
    <div className={welcomeStyles.conversationWelcome}>
      {skin === "grove" ? (
        <div className="mx-auto size-14" aria-hidden="true"><CoveMark /></div>
      ) : (
        <SkinIllustration skin={skin} />
      )}
      <h2 className={welcomeStyles.conversationWelcome_title}>
        {copy.welcomeTitle}
      </h2>
    </div>
  );
}

export function SuggestedPrompts({
  copy,
  onSelect,
  onCompare,
  onExplore,
}: {
  copy: ApplicationCopy;
  onSelect: (value: "summarize" | "polish") => void;
  onCompare?: () => void;
  onExplore?: (prompt: string, topic: string) => void;
}) {
  return (
    <section className={welcomeStyles.conversationSuggestions} aria-label={copy.suggested}>
      <Button variant="outline" className={welcomeStyles.suggest} type="button"
        onClick={() => onSelect("summarize")} title={copy.suggest01Detail}>
        <FileText aria-hidden="true" />{copy.suggest01Title}
      </Button>
      <Button variant="outline" className={welcomeStyles.suggest} type="button"
        onClick={() => onSelect("polish")} title={copy.suggest02Detail}>
        <PenLine aria-hidden="true" />{copy.suggest02Title}
      </Button>
      {onCompare && (
        <Button variant="outline" className={welcomeStyles.suggest} type="button"
          onClick={onCompare} title={copy.suggest03Detail}>
          <Columns2 aria-hidden="true" />{copy.suggest03Title}
        </Button>
      )}
      {onExplore && <VisualStarters onExplore={onExplore} />}
    </section>
  );
}

const starters = [
  {
    preview: (
      <span className="relative block h-10 w-14 shrink-0" aria-hidden="true">
        <img alt="" src={tides} className="absolute left-1 h-9 -rotate-12 rounded-[3px] shadow-sm" />
        <img alt="" src={edition} className="absolute top-1 right-1 h-9 rotate-12 rounded-[3px] shadow-sm" />
      </span>
    ),
    label: "Brainstorm names",
    topic: "our seaside reading club",
    prompt: "Suggest three names for our seaside reading club. Use a numbered Markdown list with a short bold name, a dash and one sentence per idea.",
  },
  {
    preview: (
      <span className="block h-10 w-14 shrink-0 overflow-hidden rounded-lg bg-accent/75">
        <img alt="" src={day} className="size-full object-cover object-[26%] dark:hidden" />
        <img alt="" src={night} className="hidden size-full object-cover object-[26%] dark:block" />
      </span>
    ),
    label: "Plan an agenda",
    topic: "a team workshop",
    prompt: "Plan a one-hour meeting for a team workshop starting at 9 AM. Use a short heading and a Markdown list of three activities, each starting with a time range like 9:00–9:10.",
  },
  {
    preview: <span className="h-10 w-14 shrink-0 text-success"><Postmark className="size-full" /></span>,
    label: "Write a welcome letter",
    topic: "the neighborhood garden",
    prompt: "Write a short welcome letter to new volunteers at the neighborhood garden. Make it warm, with a vivid detail and a simple invitation.",
  },
];

function VisualStarters({ onExplore }: { onExplore: (prompt: string, topic: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={welcomeStyles.suggest}>
          <Sparkles aria-hidden="true" />Explore
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Explore visual replies" align="center" className="w-[min(320px,calc(100vw-24px))] p-1.5">
        <p className="px-2.5 pt-1.5 pb-1 text-xs text-muted-foreground">
          Pick an example to edit before sending.
        </p>
        {starters.map(({ preview, label, topic, prompt }) => (
          <Button
            key={label}
            type="button"
            variant="ghost"
            size="none"
            className={welcomeStyles.example}
            onClick={() => {
              setOpen(false);
              onExplore(prompt, topic);
            }}
          >
            {preview}
            <span>
              {label}
              <span className="block text-xs font-normal text-muted-foreground">{topic}</span>
            </span>
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
