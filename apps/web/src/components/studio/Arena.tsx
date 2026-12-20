import { useLiveTarget } from "@/hooks/chat/use-live-stream";
import { useRetainedTurn } from "@/hooks/chat/use-retained-turn";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { Checkbox } from "@/components/ui/checkbox";
import { useState, useContext, createContext, useEffect, useCallback } from "react";
import { Eye, Shuffle, Square, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarkdownMessage } from "../chat/MarkdownMessage";
import { AnswerToolsContext } from "../chat/AnswerActions";
import { splitReasoning } from "@/lib/chat/reasoning";
import { useStudio } from "./StudioContext";
import type { Reply } from "../chat/ModelComparison";

const prefix = "cove.arena.vote.";
function votes() {
  const result = new Map<string, string>();
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const value = localStorage.getItem(key);
      if (value) result.set(key.slice(prefix.length), value);
    }
  } catch {
    /* Voting can still work in memory. */
  }
  return result;
}
export function useArenaState() {
  const [blind, setBlind] = useState(false);
  const [revealed, setRevealed] = useState(new Set<string>());
  const [choices, setChoices] = useState(votes);
  const [sessionOnly, limited] = useState(false);
  const [salt] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]);
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (!e.key || e.key.startsWith(prefix)) setChoices(votes());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function reveal(key: string, winner?: string) {
    setRevealed((prev) => new Set(prev).add(key));
    if (!winner) return;
    setChoices((prev) => new Map(prev).set(key, winner));
    try {
      localStorage.setItem(prefix + key, winner);
    } catch {
      limited(true);
    }
  }
  function reset() {
    try {
      for (const key of choices.keys()) localStorage.removeItem(prefix + key);
    } catch {
      limited(true);
    }
    setChoices(new Map());
  }
  return {
    blind,
    setBlind,
    reveal,
    revealed,
    choices,
    reset,
    sessionOnly,
    salt,
    hidden: useCallback(
      (key: string) => blind && !revealed.has(key) && !choices.has(key),
      [blind, revealed, choices],
    ),
  };
}
export const ArenaContext = createContext<ReturnType<typeof useArenaState> | undefined>(undefined);
export function BlindToggle() {
  const arena = useContext(ArenaContext);
  return arena ? (
    <label className="mb-3 flex cursor-pointer items-center gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
      <Shuffle size={15} className="text-primary" />
      Blind comparison
      <Checkbox
        className="ml-auto"
        checked={arena.blind}
        onCheckedChange={(value) => arena.setBlind(value === true)}
      />
    </label>
  ) : null;
}
export function Ranking() {
  const arena = useContext(ArenaContext)!;
  const counts = new Map<string, number>();
  for (const name of arena.choices.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
  const rows = [...counts].sort((a, b) => b[1] - a[1]);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-4 overflow-auto text-sm">
      <BlindToggle />
      <p className="leading-relaxed text-muted-foreground">
        Select two or more models in Compare. Read shuffled replies as A, B and more until you vote
        or reveal. Delivery details remain visible. Voting leaves the next turn unchanged.
      </p>
      <h3 className="flex items-center gap-2 font-semibold">
        <Trophy size={16} className="text-primary" />
        Personal picks
      </h3>
      {!rows.length && (
        <p className="text-muted-foreground">Your first blind pick will appear here.</p>
      )}
      {rows.map(([name, count]) => (
        <div key={name}>
          <div className="mb-2 flex justify-between gap-3">
            <span className="break-all">{name}</span>
            <strong>{count}</strong>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: (100 * count) / rows[0][1] + "%" }}
            />
          </div>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        {arena.sessionOnly
          ? "Storage unavailable. Changes may last only in this window."
          : "Picks are stored in this browser separately from history. No response text is saved."}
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
function name(reply: Reply) {
  return reply.card.modelId + " · " + (reply.card.providerName || reply.providerId);
}
// A per-window seed keeps labels stable across the live to saved handoff.
export function shuffleReplies<T>(input: T[], key: string, salt: number) {
  const output = [...input];
  let seed = salt;
  for (let i = 0; i < key.length; i++) seed = Math.imul(seed ^ key.charCodeAt(i), 16777619);
  for (let i = output.length - 1; i > 0; i--) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const j = Math.floor((seed / 4294967296) * (i + 1));
    [output[i], output[j]] = [output[j], output[i]];
  }
  return output;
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
  stop,
}: {
  replies: Reply[];
  round: string;
  terminal: boolean;
  stop?: (id: string) => void;
}) {
  const arena = useContext(ArenaContext)!;
  const ordered = shuffleReplies(replies, round, arena.salt);
  const canVote = terminal && ordered.filter(eligible).length > 1;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-1 text-sm font-medium">
        <span className="flex items-center gap-2">
          <Shuffle size={16} className="text-primary" />
          Blind comparison
        </span>
        <Button size="xs" variant="ghost" onClick={() => arena.reveal(round)}>
          <Eye />
          Reveal models
        </Button>
      </div>
      <div className="model-comparison-grid__cards grid gap-3 @min-[620px]/comparison:grid-cols-2">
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
          const label = "Answer " + String.fromCharCode(index + 65);
          return (
            <article
              key={reply.key}
              className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-popover p-4 shadow-xs"
              aria-label={label}
              data-generation-target={card.targetId}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-primary">{label}</h3>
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
              {complete ? (
                <MarkdownMessage content={text} />
              ) : (
                <>
                  {card.phase === "streaming" && !failed && <BlindText card={card} />}
                  <p
                    role="status"
                    className={
                      failed ? "text-sm text-destructive" : "text-sm text-muted-foreground"
                    }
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
              {canVote && complete && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-auto"
                  onClick={() => arena.reveal(round, name(reply))}
                >
                  Pick {label}
                </Button>
              )}
            </article>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {terminal && !canVote
          ? "Voting requires two complete replies. Reveal models to review the results."
          : "Vote to reveal. Choose your next context separately."}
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

export function ArenaActions({ replies, round }: { replies: Reply[]; round: string }) {
  const studio = useStudio();
  const tools = useContext(AnswerToolsContext);
  const arena = useContext(ArenaContext);
  const [mode, choose] = useState<"combine" | "challenge" | "diff">();
  const [attribute, setAttribute] = useState(false);
  const [parts, pick] = useState(new Set<string>());
  useRetainedTurn(parts.size > 0);
  if (!studio || !tools?.append || !arena) return null;
  const saved = replies.flatMap((reply) =>
    reply.card.answer && eligible(reply)
      ? [
          {
            source: reply.card.answer,
            name: name(reply),
            text: splitReasoning(reply.card.answer.body).answer,
          },
        ]
      : [],
  );
  if (saved.length < 2) return null;
  const winner = arena.choices.get(round);
  const fragments =
    mode === "combine"
      ? saved.flatMap(({ text, name, source }) =>
          comparisonPassages(text)
            .slice(0, 100)
            .map((part, i) => ({ id: source.messageId + "-" + i, part, name })),
        )
      : [];
  const joined = fragments
    .filter((f) => parts.has(f.id))
    .map((f) => (attribute ? f.name + "\n" + f.part : f.part))
    .join("\n\n");
  return (
    <div className="mt-2 space-y-2">
      {arena.revealed.has(round) && (
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          {shuffleReplies(replies, round, arena.salt).map((r, i) => (
            <span key={r.key} className="max-w-full break-all rounded-lg bg-muted px-2 py-1.5">
              <b className="mr-1 text-primary">{String.fromCharCode(65 + i)}</b>
              {name(r)}
            </span>
          ))}
        </div>
      )}
      {winner && <p className="break-all text-xs font-medium text-primary">Your pick · {winner}</p>}
      <div className="flex flex-wrap gap-1">
        <Button
          size="xs"
          variant="outline"
          aria-expanded={mode === "combine"}
          onClick={() => choose(mode === "combine" ? undefined : "combine")}
        >
          Best of both
        </Button>
        <Button
          size="xs"
          variant="ghost"
          aria-expanded={mode === "diff"}
          onClick={() => choose(mode === "diff" ? undefined : "diff")}
        >
          Differences
        </Button>
        <Button
          size="xs"
          variant="ghost"
          aria-expanded={mode === "challenge"}
          onClick={() => choose(mode === "challenge" ? undefined : "challenge")}
        >
          Challenge
        </Button>
        <Button size="xs" variant="ghost" onClick={() => studio.open("arena")}>
          <Trophy />
          Picks
        </Button>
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
            <Button
              size="sm"
              disabled={!joined || joined.length > 120000 || tools.busy}
              onClick={() => {
                if (!tools.append?.(saved[0].source, joined)) return;
                pick(new Set());
                choose(undefined);
              }}
            >
              Add to canvas
            </Button>
          </div>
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
}: {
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
        Local text comparison · Up to 100 differences per reply. Ask a model to check the meaning by
        reviewing the draft with all replies.
      </p>
      <div className="max-h-64 space-y-3 overflow-y-auto">
        {answers.map((a, i) => (
          <div key={i}>
            <strong className="break-all text-primary">{a.name}</strong>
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
