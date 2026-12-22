import type { TaskStep } from "@cove/api-contract";
import type { BrowserApp } from "@/api/browser-apps";

// A reviewed action has an explicit wire format. Panel suggestions can use
// free-form manifest examples, but only these contracts may receive fields.
function capability(spec: {
  name: string;
  action: string;
  hint: string;
  required: Record<string, number>;
  optional?: Record<string, number>;
  opensEditor?: boolean;
}) {
  const limits: Record<string, number> = { ...spec.required, ...spec.optional };
  return { ...spec, limits, required: Object.keys(spec.required) };
}

export const targets = {
  receipt: capability({
    name: "Expense tracking",
    action: "receipt.add",
    hint: "Save a reviewed expense with its merchant, date, amount and currency.",
    required: { merchant: 120, date: 10, amount: 16, currency: 3 },
    optional: { category: 70, notes: 600 },
  }),
  reading: capability({
    name: "Reading list",
    action: "inbox.add",
    hint: "Save a link, excerpt and notes for later.",
    required: { title: 180 },
    optional: { url: 1000, passage: 2400, note: 3000 },
  }),
  calendar: capability({
    name: "Calendar",
    action: "schedule.prepare",
    hint: "Review an event in an app or download a calendar file.",
    required: { title: 96, date: 10, time: 5, minutes: 3 },
    opensEditor: true,
  }),
  japanese: capability({
    name: "Study cards",
    action: "review.addQuestion",
    hint: "Save a question and an answer to practice later.",
    required: { question: 4096, answer: 4096 },
  }),
  calculate: capability({
    name: "Calculations",
    action: "sheets.prepare",
    hint: "Prepare an editable calculation. Generating a result in the app may use a separate model request.",
    required: { description: 2000 },
    opensEditor: true,
  }),
};

export type Destination = keyof typeof targets;
export const appSteps = Object.keys(targets) as Destination[];
export function isDestination(step: TaskStep): step is Destination {
  return Object.hasOwn(targets, step);
}
export const fieldLimit = (step: Destination, key: string) => targets[step].limits[key];

export function declaredAction(app: BrowserApp, step: Destination) {
  return app.manifest.actions?.find((action) => action.name === targets[step].action);
}

// Reviewed payloads include empty optional fields. Never silently discard
// part of an edit to make an incompatible declaration fit.
export function acceptsTask(app: BrowserApp, step: Destination) {
  if (!app.enabled) return false;
  const { required, limits } = targets[step];
  const schema = declaredAction(app, step)?.inputSchema;
  if (!schema || schema.type !== "object" || !schema.properties) return false;
  if (schema.required?.some((key) => !required.includes(key))) return false;
  return Object.entries(limits).every(([key, limit]) => {
    const field = schema.properties[key];
    const min = ["date", "time", "currency"].includes(key) ? limit : required.includes(key) ? 1 : 0;
    return (
      field?.type === "string" &&
      !field.enum &&
      (field.minLength ?? 0) <= min &&
      (field.maxLength ?? Infinity) >= limit
    );
  });
}

export function readyCopies(apps: BrowserApp[], step: Destination) {
  return apps.filter((app) => acceptsTask(app, step));
}
