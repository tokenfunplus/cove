import type { GenerationBatch } from "@cove/api-contract";

// This observer is opt-in. Only numeric observations and fixed categories
// reach storage. Pending batch identities are scoped to this window.
const key = "cove.quality.v1";
const day = 86_400_000;
export const checks = [
  "Local extraction", "Citation matches source", "Restore across versions",
  "Wattline", "Petal Press", "Same Angle", "Cue Room", "Next Basket",
] as const;
export const outcomes = ["Completed", "Incorrect result", "Blocked", "Abandoned", "Missing follow-up"] as const;
type Check = typeof checks[number];
type Outcome = typeof outcomes[number];
type Trial = { task: Check; outcome: Outcome; day: number; seconds: number };
export type Study = {
  started: number; stopped?: number; firstReplyMs?: number;
  comparisons: number; continued: number; trials: Trial[];
};
const pending = new Map<string, { previous?: string; started: number }>();
const comparisons = new Map<string, number>();
const positive = (v: number) => Number.isSafeInteger(v) && v >= 0;

export function readStudy(): Study | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 120000) return;
    const s: Study = JSON.parse(raw);
    if (!positive(s.started) || !positive(s.comparisons) || !positive(s.continued) ||
      s.continued > s.comparisons || !positive(s.firstReplyMs ?? 0) || !positive(s.stopped ?? 0) ||
      !Array.isArray(s.trials) || s.trials.length > 500 || !s.trials.every(t =>
        checks.includes(t.task) && outcomes.includes(t.outcome) &&
        positive(t.seconds) && t.seconds <= 86400 && positive(t.day))) return;
    return s;
  } catch { return; }
}

function write(study?: Study) {
  try {
    if (study) localStorage.setItem(key, JSON.stringify(study));
    else localStorage.removeItem(key);
    window.dispatchEvent(new Event("cove-quality"));
    return true;
  } catch { return false; }
}

export function changeStudy(action: "start" | "stop" | "delete") {
  pending.clear();
  comparisons.clear();
  const current = readStudy();
  if (action === "delete") return write();
  if (action === "stop") return !!current && write({ ...current, stopped: Date.now() });
  return !current && write({ started: Date.now(), comparisons: 0, continued: 0, trials: [] });
}

export function addTrial(task: Check, outcome: Outcome, seconds: number) {
  const study = readStudy();
  if (!study || study.stopped || study.trials.length >= 500 || !positive(seconds) || seconds > 86400) return false;
  const offset = Math.max(0, Math.floor((Date.now() - study.started) / day));
  return write({ ...study, trials: [...study.trials, { task, outcome, seconds, day: offset }] });
}

export function trialResults(study: Study) {
  return checks.flatMap(task => {
    const rows = study.trials.filter(t => t.task === task);
    if (!rows.length) return [];
    const completed = rows.filter(t => t.outcome === "Completed");
    const first = completed[0]?.day;
    return [{
      task, total: rows.length, completed: completed.length,
      meanSeconds: completed.length ? Math.round(completed.reduce((n,t) => n+t.seconds,0)/completed.length) : undefined,
      repeated: first != null && completed.some(t => t.day > first && t.day <= first + 7),
      missing: rows.filter(t => t.outcome === "Missing follow-up").length,
    }];
  });
}

export function observeSubmission(id: string, previous?: string) {
  const study = readStudy();
  if (!study || study.stopped) return;
  if (pending.size > 64) pending.clear();
  pending.set(id, { started: study.started, previous });
}

export function observeReply(batch?: GenerationBatch) {
  if (!batch || batch.state === "pending" || batch.state === "streaming") return;
  const submission = pending.get(batch.id);
  if (!submission) return;
  pending.delete(batch.id);
  const study = readStudy();
  if (!study || study.stopped || study.started !== submission.started) return;
  const completed = batch.targets.filter(t => t.generation.state === "completed" && t.generation.assistant_message_id);
  if (!completed.length) return;
  study.firstReplyMs ??= Math.max(0, Date.now() - study.started);
  if (submission.previous && comparisons.get(submission.previous) === study.started) {
    comparisons.delete(submission.previous);
    study.continued++;
  }
  if (completed.length >= 2) {
    comparisons.set(batch.id, study.started);
    study.comparisons++;
  }
  write(study);
}
