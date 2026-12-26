import { useLiveTarget } from "@/hooks/chat/use-live-stream";
import { useRetainedTurn } from "@/hooks/chat/use-retained-turn";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { Checkbox } from "@/components/ui/checkbox";
import { useState, useContext } from "react";
import { Shuffle, Square, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModelBrandIcon, modelBrand } from "@/components/providers/ModelBrandIcon";
import { comparisonStyles as styles } from "@/styles/comparison";
import { MarkdownMessage } from "../chat/MarkdownMessage";
import { AnswerToolsContext } from "../chat/AnswerActions";
import { splitReasoning } from "@/lib/chat/reasoning";
import { ArenaBreakdown } from "./ArenaBreakdown";
import { FrontSelect } from "@/components/ui/front-select";
import { tasks, recordMatch } from "./arena-results";
import { useActiveChat, useStudio } from "./StudioContext";
import type { Reply } from "../chat/ModelComparison";

import { ArenaContext, arenaName, BlindToggle, shuffleReplies } from "./ArenaState";
export { useArenaState, ArenaContext, BlindToggle, shuffleReplies } from "./ArenaState";

export function Ranking({ byTask = false }: { byTask?: boolean } = {}) {
  const arena = useContext(ArenaContext)!;
  const counts = new Map<string, number>();
  for (const { name } of arena.choices.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
  const rows = [...counts].sort((a, b) => b[1] - a[1]);
  const [confirm, setConfirm] = useState(false);
  const [breakdown, setBreakdown] = useState(byTask);
  return (
    <div className="min-h-0 space-y-4 overflow-auto p-0.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          <Trophy size={16} className="text-primary" aria-hidden="true" />
          Personal picks
        </h3>
        <BlindToggle compact />
      </div>
      {!rows.length && (
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-muted-foreground">
          Your first blind pick will appear here.
        </p>
      )}
      {rows.length > 0 && <>
        <Disclosure open={breakdown} onOpenChange={setBreakdown}>
          <DisclosureTrigger className="font-medium">Compare by task</DisclosureTrigger>
          <DisclosureContent className="pt-3">{breakdown && <ArenaBreakdown />}</DisclosureContent>
        </Disclosure>
        <h4 className="text-xs font-medium text-muted-foreground">All picks</h4>
      </>}
      {rows.map(([name, count]) => {
        const modelId = name.split(" · ", 1)[0];
        return (
          <div key={name} className="space-y-2">
            <div className="flex items-center gap-2">
              <ModelBrandIcon modelId={modelId} className="size-5" />
              <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {count} {count === 1 ? "pick" : "picks"}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div
                className="h-full rounded-full bg-primary data-[brand=anthropic]:bg-orange-500 data-[brand=google]:bg-blue-500 data-[brand=openai]:bg-teal-500"
                data-brand={modelBrand(modelId)}
                style={{ width: (100 * count) / rows[0][1] + "%" }}
              />
            </div>
          </div>
        );
      })}
      <p className="border-t pt-4 text-[13px] leading-relaxed text-muted-foreground">
        Select two or more models in Compare. Blind comparison shuffles their replies until you
        vote or reveal. Delivery details stay visible. Voting leaves the next turn unchanged.
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {arena.sessionOnly
          ? "Storage unavailable. Changes may last only in this window."
          : "Picks, task labels, candidates and available metrics stay in this browser separately from history. No response text is saved."}
      </p>
      {!!rows.length && (
        <Button
          variant="outline"
          onClick={() => {
            if (confirm) arena.reset();
            setConfirm(!confirm);
          }}
        >
          {confirm ? "Confirm reset" : "Reset picks"}
        </Button>
      )}
    </div>
  );
}
function eligible(reply: Reply) {
  const { phase, answer, verification } = reply.card;
  return (
    phase === "completed" &&
    !!answer &&
    verification?.status !== "failed" &&
    verification?.status !== "pending" &&
    !!splitReasoning(answer.body).answer.trim()
  );
}

function BlindText({ card }: { card: Reply["card"] }) {
  const target = useLiveTarget(card.targetId);
  const text = splitReasoning(target?.assistantBody ?? card.body, true).answer;
  return text ? <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{text}</p> : null;
}

export function BlindReplies({
  replies,
  round,
  terminal,
  onPick,
  stop,
}: {
  replies: Reply[];
  round: string;
  terminal: boolean;
  onPick?: (position: number) => void;
  stop?: (id: string) => void;
}) {
  const arena = useContext(ArenaContext)!;
  const w = useActiveChat();
  const [task, setTask] = useState<string>(tasks[0]);
  const ordered = shuffleReplies(replies, round, arena.salt);
  const canVote = terminal && ordered.filter(eligible).length > 1;
  return (
    <>
      <div className={styles.modelComparisonGrid_cards}>
        {ordered.map((reply, index) => {
          const { card, cancelId } = reply;
          const complete = eligible(reply);
          const active =
            !terminal &&
            ["pending", "verifying_environment", "streaming", "verifying_response"].includes(
              card.phase,
            );
          const text = splitReasoning(card.body, !complete).answer;
          const failed = card.verification?.status === "failed";
          const letter = String.fromCharCode(index + 65);
          const label = "Answer " + letter;
          return (
            <article
              key={reply.key}
              className={styles.replySurface}
              aria-label={label}
              data-generation-target={card.targetId}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2.5 text-sm font-semibold">
                  <span className={styles.answerLetter} aria-hidden="true">{letter}</span>
                  {label}
                </h3>
                {active && stop && cancelId && (
                  <Button
                    size="xs"
                    variant="outline"
                    aria-label={"Stop " + label}
                    onClick={() => stop(cancelId)}
                  >
                    <Square /> Stop
                  </Button>
                )}
              </div>
              <div className={styles.modelAnswerCard_body}>
                {complete ? (
                  <MarkdownMessage content={text} />
                ) : (
                  <>
                    {card.phase === "streaming" && !failed && <BlindText card={card} />}
                    <p
                      role="status"
                      className={failed ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
                    >
                      {failed
                        ? "Verification failed"
                        : terminal && card.phase === "completed"
                          ? "No eligible reply"
                          : card.phase.replaceAll("_", " ")}
                      {terminal ? " · Reveal for details" : "…"}
                    </p>
                  </>
                )}
              </div>
              {canVote && complete && (
                <div className={styles.modelAnswerCard_actions}>
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full rounded-lg text-xs text-primary hover:text-primary pointer-coarse:min-h-11"
                    onClick={() => {
                      arena.reveal(round, reply, recordMatch(reply, replies.filter(eligible), task, w?.catalogs ?? {}));
                      onPick?.(reply.position);
                    }}
                  >
                    <Trophy aria-hidden="true" />
                    Pick {label}
                  </Button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {canVote && <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <span>Task for this vote</span>
        <FrontSelect ariaLabel="Task for this vote" className="h-8 w-40" value={task} onValueChange={setTask}
          options={tasks.map(t => ({value:t, label:t}))}/>
      </div>}
      <p className="mt-3 flex items-center gap-2 text-xs leading-relaxed text-muted-foreground">
        <Shuffle className="size-3.5 shrink-0" aria-hidden="true" />
        {terminal && !canVote
          ? "Voting requires two complete replies. Reveal models to review the results."
          : "Voting reveals the models. Choose a reply for your next turn separately."}
      </p>
    </>
  );
}
export function comparisonRequest(answers: { name: string; text: string }[], challenge: boolean) {
  return [
    challenge
      ? "Challenge this answer. Identify unsupported claims, give a counterexample and suggest a correction."
      : "Compare these answers. Separate shared points, disagreements and claims that need checking. Attribute each point and do not treat agreement as evidence.",
    ...answers.map((answer, i) => "Answer " + (i + 1) + " (" + answer.name + ")\n" + answer.text),
  ].join("\n\n");
}
// A blank line inside fenced code is part of the passage.
export function comparisonPassages(text: string) {
  const passages: string[] = [];
  let lines: string[] = [];
  let fence: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (!fence && !line.trim()) {
      if (lines.length) passages.push(lines.join("\n"));
      lines = [];
      continue;
    }
    lines.push(line);
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (!marker) continue;
    if (!fence) fence = marker;
    else if (marker.startsWith(fence) && line.trim() === marker) fence = undefined;
  }
  if (lines.length) passages.push(lines.join("\n"));
  return passages;
}

export function ArenaActions({ replies, blind }: { replies: Reply[]; blind: boolean }) {
  const studio = useStudio();
  const tools = useContext(AnswerToolsContext);
  const arena = useContext(ArenaContext);
  const [mode, choose] = useState<"combine" | "challenge" | "diff">();
  const [attribute, setAttribute] = useState(false);
  const [parts, pick] = useState(new Set<string>());
  const [comparing, compare] = useState(false);
  useRetainedTurn(parts.size > 0);
  // Preserve unsaved passage choices across a change of view, without exposing them in Arena.
  if (blind || !studio || !tools?.append || !arena) return null;
  const saved = replies.flatMap((reply) =>
    reply.card.answer && eligible(reply)
      ? [
          {
            source: reply.card.answer,
            name: arenaName(reply),
            text: splitReasoning(reply.card.answer.body).answer,
          },
        ]
      : [],
  );
  if (saved.length < 2) return null;
  const fragments =
    mode === "combine"
      ? saved.flatMap(({ text, name, source }) =>
          comparisonPassages(text)
            .slice(0, 100)
            .map((part, i) => ({ id: source.messageId + "-" + i, part, name, source })),
        )
      : [];
  const chosen = fragments.filter(f => parts.has(f.id));
  const selected = saved.flatMap(({ name, source }) => {
    const text = chosen.filter(f => f.source === source).map(f => f.part).join("\n\n");
    return text ? [{ name, text }] : [];
  });
  const joined = chosen
    .map((f) => (attribute ? f.name + "\n" + f.part : f.part))
    .join("\n\n");
  return (
    <div className="mt-2 space-y-2">
      <div role="group" aria-label="Compare replies" className="flex flex-wrap gap-1">
        {([
          ["diff", "Differences"],
          ["combine", "Best of both"],
          ["challenge", "Challenge"],
        ] as const).map(([value, label]) => (
          <Button key={value} size="xs" variant="ghost" className="min-h-8 rounded-lg text-muted-foreground aria-expanded:text-primary pointer-coarse:min-h-10"
            aria-expanded={mode === value} onClick={() => choose(mode === value ? undefined : value)}>
            {label}
          </Button>
        ))}
      </div>
      {mode === "diff" && <TextDifferences answers={saved} draft={studio.appendDraft} />}
      {mode === "challenge" && (
        <div className="space-y-2 rounded-xl border p-3 text-xs">
          <p>Choose a reply to quote. Pick a different recipient beside Send before submitting.</p>
          {saved.map((answer) => (
            <Button
              className="mr-1 max-w-full"
              size="xs"
              variant="outline"
              disabled={!studio.appendDraft}
              key={answer.source.messageId}
              onClick={() => {
                studio.appendDraft?.(comparisonRequest([answer], true));
                choose(undefined);
              }}
            >
              <span className="truncate">{answer.name}</span>
            </Button>
          ))}
        </div>
      )}
      {mode === "combine" && (
        <div className="rounded-2xl border bg-card p-3">
          <p className="mb-2 text-xs text-muted-foreground">
            Select passages to add to your canvas. Choose from two or more replies to compare selections here.
          </p>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {fragments.map((f) => (
              <label
                key={f.id}
                className="flex cursor-pointer items-start gap-2 rounded-lg p-2 text-sm hover:bg-muted has-[[aria-checked=true]]:bg-primary/5"
              >
                <Checkbox
                  className="mt-1"
                  checked={parts.has(f.id)}
                  onCheckedChange={() => {
                    const next = new Set(parts);
                    if (!next.delete(f.id)) next.add(f.id);
                    pick(next);
                  }}
                />
                <span className="min-w-0 whitespace-pre-wrap break-words">
                  <span className="mb-1 block text-xs font-medium text-primary">{f.name}</span>
                  {f.part}
                </span>
              </label>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox
                checked={attribute}
                onCheckedChange={(value) => setAttribute(value === true)}
              />
              Include model names
            </label>
            <span>{joined.length.toLocaleString()} characters · First 100 passages per reply</span>
            <Button size="sm" variant="outline" disabled={selected.length < 2}
              aria-expanded={comparing && selected.length > 1}
              onClick={() => compare(!comparing)}>
              Compare passages
            </Button>
            <Button
              size="sm"
              disabled={!joined || joined.length > 120000 || tools.busy}
              onClick={() => {
                if (!tools.append?.(chosen[0].source, joined)) return;
                pick(new Set());
                compare(false);
                choose(undefined);
              }}
            >
              Add to canvas
            </Button>
          </div>
          {comparing && selected.length > 1 && (
            <div className="mt-3" role="region" aria-label="Selected passage differences">
              <TextDifferences answers={selected} draft={studio.appendDraft} selectedOnly />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Flag matching wording with different figures. Never infer which answer is correct.
export function figureChecks(paragraphs: string[][]) {
  const byPattern = new Map<string, Map<number, { line: string; numbers: string } | null>>();
  paragraphs.forEach((parts, index) => {
    for (const part of parts.slice(0, 100)) {
      if (part.length > 1200 || /[\x60~]/.test(part)) continue;
      for (const line of part.split("\n").slice(0, 12)) {
        if (line.length > 240) continue;
        const figures: string[] = [];
        const key = line
          .trim()
          .replace(/^(?:[-*+]|\d+[.)])\s+/, "")
          .toLowerCase()
          .replace(/\s+/g, " ")
          .replace(/[+-]?\d+(?:[,.]\d+)*/g, (value) => {
            figures.push(value);
            return "#";
          });
        if (!figures.length || !/\p{L}/u.test(key)) continue;
        const entries = byPattern.get(key) ?? new Map();
        const numbers = figures.join("|");
        if (!entries.has(index)) entries.set(index, { line, numbers });
        else if (entries.get(index)?.numbers !== numbers) entries.set(index, null);
        byPattern.set(key, entries);
      }
    }
  });
  const checks: { index: number; line: string }[][] = [];
  for (const entries of byPattern.values()) {
    const values = new Set<string>();
    const rows = Array.from(entries).flatMap(([index, v]) => {
      if (!v) return [];
      values.add(v.numbers);
      return [{ index, line: v.line }];
    });
    if (values.size > 1) checks.push(rows);
    if (checks.length >= 4) break;
  }
  return checks;
}

function TextDifferences({
  answers,
  draft,
  selectedOnly,
}: {
  selectedOnly?: boolean;
  answers: { name: string; text: string }[];
  draft?: (text: string) => void;
}) {
  const paragraphs = answers.map((answer) => comparisonPassages(answer.text).map((p) => p.trim()));
  const others = paragraphs.slice(1).map((parts) => new Set(parts));
  const common = new Set(paragraphs[0].filter((part) => others.every((set) => set.has(part))));
  const checks = figureChecks(paragraphs);
  return (
    <div className="space-y-3 rounded-xl border bg-card p-3 text-xs">
      {!!checks.length && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-400/10 p-3 space-y-2">
          <strong>Check figures</strong>
          <p>Similar wording, different numbers. Verify against the original sources.</p>
          <div className="max-h-36 overflow-auto space-y-2">
            {checks.map((rows, i) => (
              <div key={i} className="space-y-1 border-t pt-2">
                {rows.map(({ index, line }) => (
                  <p key={index} className="break-words">
                    <b className="mr-2">{answers[index].name}</b>
                    {line}
                  </p>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
      {!!common.size && (
        <Disclosure>
          <DisclosureTrigger className="hover:underline text-primary font-medium">
            Shared passages ({common.size})
          </DisclosureTrigger>
          <DisclosureContent className="max-h-40 space-y-2 overflow-auto">
            {[...common].slice(0, 100).map((text, i) => (
              <p key={i} className="pt-2 whitespace-pre-wrap break-words">
                {text}
              </p>
            ))}
            {common.size > 100 && <p>Showing the first 100 shared passages.</p>}
          </DisclosureContent>
        </Disclosure>
      )}
      <p className="leading-relaxed text-muted-foreground">
        {selectedOnly
          ? "Only selected passages are compared and included in the draft."
          : "Local text comparison · Up to 100 differences per reply. Draft differences includes the full replies."}
      </p>
      <div className="grid max-h-64 gap-3 overflow-y-auto @min-[620px]/comparison:grid-cols-2">
        {answers.map((a, i) => (
          <div key={i} className="min-w-0">
            <strong className="break-all text-primary">{a.name}</strong>
            {paragraphs[i].every(part => common.has(part)) && (
              <p className="mt-2 text-muted-foreground">All passages match.</p>
            )}
            {paragraphs[i]
              .filter((part) => !common.has(part))
              .slice(0, 100)
              .map((part, j) => (
                <p
                  key={j}
                  className="mt-2 whitespace-pre-wrap break-words border-l-2 border-primary/25 pl-2 leading-relaxed"
                >
                  {part}
                </p>
              ))}
          </div>
        ))}
      </div>
      <Button
        size="sm"
        variant="outline"
        disabled={!draft}
        onClick={() => draft?.(comparisonRequest(answers, false))}
      >
        Draft differences
      </Button>
    </div>
  );
}
