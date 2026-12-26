import { useQuery } from "@tanstack/react-query";
import { localModelKey } from "@/api/queryKeys";
import { getLocalModels } from "@/api/local-models";
import { localFileTools, isLocalFileTool, recentFileTool, type LocalFileTool } from "@/lib/local-file-tools";
import { LocalFileToolsDialog } from "@/components/settings/LocalTools";
import { welcomeStyles } from "@/styles/welcome";
import { SkinIllustration } from "@/components/chat/SkinIllustration";
import { useStudio } from "../studio/StudioContext";
import { useSkin } from "@/theme/skin";
import { Button } from "@/components/ui/button";
import { CoveMark } from "@/components/ui/CoveMark";
import {
  AudioLines, ScanText, Scissors,
  MapPinned,
  ChartColumn,
  Calculator,
  PanelsTopLeft,
  Workflow,
  Orbit,
  History,
  ChefHat,
  BookOpen,
  Scale,
  ChartPie,
  Columns2,
  FileText,
  PenLine,
  Sparkles,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useState } from "react";
import { Postmark } from "./Postmark";
import tides from "@/assets/idea-tides.webp";
import edition from "@/assets/idea-edition.webp";
import day from "@/assets/lighthouse-day.webp";
import night from "@/assets/lighthouse-night.webp";
import { type ApplicationCopy } from "@/messages";

export function ConversationWelcome({ copy }: { copy: ApplicationCopy }) {
  return (
    <div className={welcomeStyles.conversationWelcome}>
      <WelcomeHeading title={copy.welcomeTitle} />
    </div>
  );
}

export function WelcomeHeading({ title }: { title: string }) {
  const skin = useSkin();
  return (
    <div className="@container/welcome">
      <div className={welcomeStyles.heading}>
        <div aria-hidden="true" className={welcomeStyles.artwork}>
          {skin === "grove" ? (
            <div className="mx-auto size-14">
              <CoveMark />
            </div>
          ) : (
            <SkinIllustration skin={skin} />
          )}
        </div>
        <h2 className={welcomeStyles.conversationWelcome_title}>{title}</h2>
      </div>
    </div>
  );
}

export function SuggestedPrompts({
  copy,
  onSelect,
  onCompare,
  onLocalText,
  onExplore,
  visualDSL,
}: {
  visualDSL?: boolean;
  copy: ApplicationCopy;
  onSelect: (value: "summarize" | "polish") => void;
  onLocalText?: (text: string) => void;
  onCompare?: () => void;
  onExplore?: (prompt: string, topic: string) => void;
}) {
  const studio = useStudio();
  return (
    <section className={welcomeStyles.conversationSuggestions} aria-label={copy.suggested}>
      {onLocalText
        ? <LocalStarters copy={copy} onSelect={onSelect} useText={onLocalText} />
        : <WritingStarters copy={copy} onSelect={onSelect} />}
      {onCompare && (
        <Button
          variant="outline"
          className={welcomeStyles.suggest}
          type="button"
          onClick={onCompare}
          title={copy.suggest03Detail}
        >
          <Columns2 aria-hidden="true" />
          {copy.suggest03Title}
        </Button>
      )}
      {onExplore ? <VisualStarters onExplore={onExplore} visualDSL={visualDSL} /> : studio && (
        <Button type="button" variant="outline" className={welcomeStyles.suggest} onClick={() => studio.open("recent")}>
          <History aria-hidden="true" />Recent work
        </Button>
      )}
    </section>
  );
}

type WritingProps = Pick<Parameters<typeof SuggestedPrompts>[0], "copy" | "onSelect">;

function WritingStarters({ copy, onSelect, count = 2 }: WritingProps & { count?: number }) {
  return <>
    {count > 0 && <Button variant="outline" className={welcomeStyles.suggest} type="button"
      onClick={() => onSelect("summarize")} title={copy.suggest01Detail}>
      <FileText aria-hidden="true" />{copy.suggest01Title}
    </Button>}
    {count > 1 && <Button variant="outline" className={welcomeStyles.suggest} type="button"
      onClick={() => onSelect("polish")} title={copy.suggest02Detail}>
      <PenLine aria-hidden="true" />{copy.suggest02Title}
    </Button>}
  </>;
}

function LocalStarters({ useText, ...writing }: WritingProps & { useText: (text: string) => void }) {
  // Read installation status without invalidating the active provider catalog.
  const query = useQuery({queryKey: localModelKey, queryFn: ({signal}) => getLocalModels(signal),
    staleTime: 15000, retry: false, refetchOnWindowFocus: false});
  const [tool, show] = useState<LocalFileTool>();
  const last = recentFileTool();
  const ready = new Set((query.data ?? []).flatMap(m =>
    m.state === "installed" && m.runtime_ready && isLocalFileTool(m.role) ? [m.role] : []));
  const choices = [...ready].sort((a,b) => Number(b === last) - Number(a === last)).slice(0,2);
  return <>
    <WritingStarters {...writing} count={2 - choices.length} />
    {choices.map(id => {
      const Icon = {transcription: AudioLines, ocr: ScanText, background_removal: Scissors}[id];
      return <Button key={id} variant="outline" className={welcomeStyles.suggest} type="button"
        aria-label={localFileTools[id].title + " on this Mac"} onClick={() => show(id)}><Icon aria-hidden="true" />{localFileTools[id].title}</Button>;
    })}
    {tool && <LocalFileToolsDialog tool={tool} onClose={() => show(undefined)}
      onUseText={text => { useText(text); return true; }} />}
  </>;
}

const starters = [
  {
    preview: (
      <span className="relative block h-10 w-14 shrink-0" aria-hidden="true">
        <img
          alt=""
          src={tides}
          className="absolute left-1 h-9 -rotate-12 rounded-[3px] shadow-sm"
        />
        <img
          alt=""
          src={edition}
          className="absolute top-1 right-1 h-9 rotate-12 rounded-[3px] shadow-sm"
        />
      </span>
    ),
    label: "Brainstorm names",
    visualPrompt:
      "Suggest three names for our seaside reading club. Let me explore the ideas and pick a favorite.",
    topic: "our seaside reading club",
    prompt:
      "Suggest three names for our seaside reading club. Use a numbered Markdown list with a short bold name, a dash and one sentence per idea.",
  },
  {
    preview: (
      <span className="block h-10 w-14 shrink-0 overflow-hidden rounded-lg bg-accent/75">
        <img alt="" src={day} className="size-full object-cover object-[26%] dark:hidden" />
        <img alt="" src={night} className="hidden size-full object-cover object-[26%] dark:block" />
      </span>
    ),
    label: "Plan an agenda",
    visualPrompt:
      "Plan a one-hour meeting for a team workshop starting at 9 AM. Create an adjustable agenda with three activities.",
    topic: "a team workshop",
    prompt:
      "Plan a one-hour meeting for a team workshop starting at 9 AM. Use a short heading and a Markdown list of three activities, each starting with a time range like 9:00–9:10.",
  },
  {
    preview: (
      <span className="h-10 w-14 shrink-0 text-success">
        <Postmark className="size-full" />
      </span>
    ),
    label: "Write a welcome letter",
    visualPrompt:
      "Write a warm letter welcoming volunteers to the neighborhood garden. Use a letter card.",
    topic: "the neighborhood garden",
    prompt:
      "Write a short welcome letter to new volunteers at the neighborhood garden. Make it warm, with a vivid detail and a simple invitation.",
  },
  {
    preview: <ChartPie className="h-9 w-14 shrink-0 text-primary" />,
    label: "Explore a budget",
    visualPrompt:
      "Create an interactive budget for a weekend on the coast. Use four categories in USD. Link a spending limit slider to the budget and show the remaining amount, a chart and a way to fit the plan to the limit.",
    topic: "a weekend on the coast",
    prompt:
      "Create a budget for a weekend on the coast. Give a short introduction and a Markdown table with Category and Cost. Use four rows with whole dollar amounts and omit the total row.",
  },
  {
    preview: <Calculator className="text-primary" />,
    label: "Model a price",
    topic: "a print studio",
    visualPrompt:
      "Estimate a booking at a print studio. Let me change the hourly rate and hours with sliders and choose standard or 20% member pricing. Show the fee, savings and total in USD as live formulas. Use illustrative rates.",
    prompt:
      "Compare standard and 20% member pricing at a print studio. Give a Markdown table with example booking lengths, cost and savings in USD.",
  },
  {
    preview: <PanelsTopLeft className="text-teal-600" />,
    label: "Compare scenarios",
    topic: "a bike commute",
    visualPrompt:
      "Model the weekly time for a bike commute. Use sliders for commuting days and one-way minutes. Calculate round-trip minutes per week and hours per month with live formulas. Assume four weeks per month.",
    prompt:
      "Compare weekly and monthly travel time for a bike commute. Use a Markdown table for 2, 3 and 5 round trips per week at 20 minutes each way. Assume four weeks per month.",
  },
  {
    preview: <MapPinned className="h-8 w-14 shrink-0 text-teal-600" />,
    label: "Build an itinerary",
    visualPrompt:
      "Plan two days in Kyoto with three stops each day. Let me rearrange or remove stops in an interactive itinerary.",
    topic: "two days in Kyoto",
    prompt:
      "Build an itinerary for two days in Kyoto. Give one Markdown table with Day, Time, Activity and Area. Use three stops each day, one row per stop, and repeat the day on every row.",
  },
  {
    preview: <Scale className="h-8 w-14 shrink-0 text-primary" />,
    label: "Weigh options",
    visualPrompt:
      "Compare three weekend getaways in an interactive decision matrix with adjustable weights for cost, travel time and variety. Use illustrative numbers.",
    topic: "three weekend getaways",
    prompt:
      "Compare three weekend getaways in a decision matrix. Return one Markdown table with Place, Cost ($), Travel time (hours), and Variety (1 to 10). Give illustrative numeric values, using plain numbers only in the last three columns.",
  },
  {
    preview: <ChefHat className="h-8 w-14 shrink-0 text-amber-600" />,
    label: "Scale a recipe",
    visualPrompt:
      "Make a recipe for lemon pancakes with an interactive ingredient scaler and simple instructions.",
    topic: "lemon pancakes",
    prompt:
      "Give a recipe for lemon pancakes. Put all ingredients in one Markdown table with Ingredient, Amount and Unit. Use plain numbers for Amount. Write the steps below.",
  },
  {
    preview: <BookOpen className="h-8 w-14 shrink-0 text-indigo-500" />,
    label: "Make study cards",
    visualPrompt:
      "Create an interactive deck of five flashcards about the night sky. Keep each answer under 120 characters.",
    topic: "the night sky",
    prompt:
      "Create five flashcards about the night sky in one Markdown table with Question and Answer. Keep each answer under 120 characters.",
  },
  {
    preview: <ChartColumn className="text-primary" />,
    label: "Chart the data",
    topic: "sunshine hours",
    visualPrompt:
      "Compare sunshine hours for four cities in winter and summer. Use clearly labeled sample data. Put a line chart and a radar chart in separate tabs with the same data.",
    prompt:
      "Compare sunshine hours for four cities in winter and summer using one Markdown table with numeric sample data.",
  },
  {
    preview: <History className="text-teal-600" />,
    label: "Explore a timeline",
    topic: "space exploration",
    visualPrompt: "Build an interactive timeline of six milestones in space exploration.",
    prompt:
      "Give a timeline of six milestones in space exploration using a Markdown table with Year and Event.",
  },
  {
    preview: <Workflow className="text-indigo-500" />,
    label: "Trace a flow",
    topic: "a search engine",
    visualPrompt:
      "Draw an interactive flow diagram of a search engine. Show how indexing connects to search.",
    prompt:
      "Show the flow of data in a search engine with short lines of steps separated by arrows like Source → Index → Search.",
  },
  {
    preview: <Orbit className="text-amber-600" />,
    label: "Run a simulation",
    topic: "projectile motion",
    visualPrompt:
      "Teach me projectile motion with an interactive simulation. Link the speed and angle to the range and peak height.",
    prompt: "Explain projectile motion on level ground with no air resistance.",
  },
];

function VisualStarters({
  onExplore,
  visualDSL,
}: {
  visualDSL?: boolean;
  onExplore: (prompt: string, topic: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={welcomeStyles.suggest}>
          <Sparkles aria-hidden="true" />
          Explore
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Explore visual replies"
        align="center"
        className="w-[min(552px,calc(100vw-24px))] max-h-[min(410px,60dvh,var(--radix-popover-content-available-height))] overflow-y-auto overscroll-contain p-1.5"
      >
        <p className="px-2.5 pt-1.5 pb-1 text-xs text-muted-foreground">
          Pick an example to edit before sending.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2">
          {starters.map(({ preview, label, topic, prompt, visualPrompt }) => (
            <Button
              key={label}
              type="button"
              variant="ghost"
              size="none"
              className={welcomeStyles.example}
              onClick={() => {
                setOpen(false);
                onExplore(visualDSL ? visualPrompt : prompt, topic);
              }}
            >
              <span className="grid h-10 w-14 shrink-0 place-items-center rounded-lg [&>svg.lucide]:size-6 [&:has(>svg.lucide)]:bg-primary/5">
                {preview}
              </span>
              <span>
                {label}
                <span className="block text-xs font-normal text-muted-foreground">{topic}</span>
              </span>
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
