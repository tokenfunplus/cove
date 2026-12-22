import { appSteps } from "./task-capabilities";
import { taskSteps, type TaskStep, type PersonalSkill } from "@cove/api-contract";

export type Scope = { conversationId: string; projectId?: string };
export type Recipe = Omit<PersonalSkill, "id" | "revision">;
export const labels: Record<TaskStep, string> = {
  ocr: "Read an image or PDF",
  transcribe: "Transcribe audio",
  translate: "Translate to Chinese",
  summarize: "Summarize",
  todos: "Extract tasks",
  recall: "Find related chats and memories",
  flashcard: "Make a study card",
  custom: "Use my instructions",
  receipt: "Record a receipt",
  reading: "Save for reading",
  calendar: "Plan an event",
  japanese: "Save a Japanese card",
  calculate: "Compare prices",
  memory: "Save a memory",
  draft: "Review draft",
  cutout: "Remove background",
  illustrate: "Generate an image",
};

export const templates: Recipe[] = [
  { name: "File a receipt", trigger: "receipt", instruction: "", steps: ["receipt"] },
  {
    name: "Reading notes",
    trigger: "English article",
    instruction: "",
    steps: ["translate", "summarize", "reading"],
  },
  {
    name: "Meeting follow-up",
    trigger: "meeting recording",
    instruction: "",
    steps: ["transcribe", "summarize", "recall", "todos", "calendar"],
  },
  { name: "Study Japanese", trigger: "Japanese words", instruction: "", steps: ["flashcard", "japanese"] },
];

export const destinations: TaskStep[] = [
  ...appSteps,
  "memory",
  "draft",
  "cutout",
  "illustrate",
];
export function validSteps(steps: TaskStep[]) {
  return (
    steps.length > 0 &&
    steps.length <= 8 &&
    steps.every(
      (s, i) =>
        taskSteps.includes(s) &&
        (!destinations.includes(s) || i === steps.length - 1) &&
        (i === 0 || (s !== "ocr" && s !== "transcribe")),
    )
  );
}

export function recipeFromFile(raw: string): Recipe {
  const value = JSON.parse(raw);
  if (
    value?.format !== "cove.skill/1" ||
    typeof value.name !== "string" ||
    !value.name.trim() ||
    value.name.length > 80 ||
    typeof value.trigger !== "string" ||
    !value.trigger.trim() ||
    value.trigger.length > 120 ||
    typeof value.instruction !== "string" ||
    value.instruction.length > 1000 ||
    !Array.isArray(value.steps) ||
    !validSteps(value.steps) ||
    (value.steps.includes("custom") && !value.instruction.trim())
  ) {
    throw new Error("Check the skill file and its steps.");
  }
  return { name: value.name, trigger: value.trigger, instruction: value.instruction, steps: value.steps };
}

export function exportRecipe({ name, trigger, instruction, steps }: Recipe) {
  return JSON.stringify({ format: "cove.skill/1", name, trigger, instruction, steps }, null, 2);
}

export function matchesTrigger(text: string, skill: Recipe) {
  const trigger = skill.trigger.trim().toLowerCase();
  if (!trigger || decline.test(text) || discussesAction(text)) return false;
  if (
    /^(english (?:technical )?article|\u82f1\u6587(?:\u6280\u672f)?\u6587\u7ae0)$/.test(trigger) &&
    text.length > 160 &&
    (text.match(/[a-z]/gi)?.length ?? 0) > text.length * 0.55
  )
    return true;
  if (/^[a-z0-9 ]+$/.test(trigger))
    return (" " + text.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ").includes(" " + trigger + " ");
  return text.toLowerCase().includes(trigger);
}

const decline =
  /\b(?:never|do not|don['’]t|without|no need|stop suggesting|what is|explain|why|how does)\b|\u4e0d\u60f3|\u4e0d\u8981|\u4e0d\u7528|\u4e0d\u5fc5|\u4e0d\u9700\u8981|\u522b\u5e2e|\u522b\u518d|\u522b\u8bb0|\u65e0\u9700|\u7981\u6b62|\u5982\u4f55|\u4e3a\u4ec0\u4e48|\u4ec0\u4e48\u610f\u601d|\u4ec0\u4e48\u662f|\u6587\u6848|\u6309\u94ae/i;

// Quoted instructions and pasted code are content, not requests to run a task.
function discussesAction(text: string) {
  return (
    text.includes("\x60\x60\x60") ||
    (/["“”\u300c\u300d\x60]|'[^']+'/.test(text) &&
      /\b(?:translate|rephrase|label|wording|phrase|meaning|reply|respond|said|asked)\b|\u7ffb\u8bd1|\u6539\u5199|\u8fd9\u53e5\u8bdd|\u8fd9\u4e2a\u8bcd|\u600e\u4e48\u56de|\u56de\u590d|\u56de\u7b54|\u56de\u5e94|\u4ed6\u8bf4|\u5979\u8bf4|\u540c\u4e8b\u8bf4/i.test(
        text,
      ))
  );
}
const receipt =
  /\u5c0f\u7968|\u53d1\u7968|\u8bb0\u8d26|\u8bb0\u4e00\u7b14|\u6253\u8f66\u8d39|\u5b9e\u4ed8|\u8ba2\u5355\u91d1\u989d|\u5408\u8ba1|\u6536\u6b3e\u65b9|receipt|invoice|paid total|amount paid/i;
const expenseRequest =
  /(?:\u6253\u8f66\u8d39?|\u8f66\u8d39|\u5496\u5561|\u5348\u9910|\u665a\u9910|\u65e9\u9910|\u5916\u5356)\s*\d+(?:\.\d+)?(?:\u5143|\u5757)?[\uff0c, ]*(?:\u5e2e\u6211)?\u8bb0\u4e00\u4e0b|\u8bb0\u4e2a\u8d26|\u8bb0\u4e00\u4e0b(?:\u8fd9\u7b14)?(?:\u8d39\u7528|\u5f00\u9500|\u652f\u51fa)|\u8bb0\u4e0b\u8fd9\u7b14|\u8bb0\u4e0b.{0,12}(?:\u8d39|\u5143|\u5757)|\b(?:log|record|save|add) (?:an? |this |my )?(?:expense|receipt|purchase|payment)\b/i;
const politeReceipt =
  /(?:\u80fd\u4e0d\u80fd|\u80fd|\u53ef\u4ee5|\u9ebb\u70e6)(?:\u8bf7)?\u5e2e\u6211(?:\u8bb0\u4e00\u7b14|\u8bb0\u4e2a\u8d26|\u8bb0\u8d26)(?:\u5417|\u4e48)?[\uff1f?\u3002!\uff01\s]*$/;
const spokenExpense =
  /^(?:\u6211)?(?:\u6628\u5929|\u6628\u665a|\u4eca\u5929|\u524d\u5929)(?:\u6211)?(?:\u5728|\u5750|\u7528|\u53bb)?[^\uff0c\u3002\uff01\uff1f\n]{0,24}(?:\u6253\u8f66|\u4e70\u5496\u5561|\u5403\u996d|\u82b1\u4e86|\u4ed8\u4e86|\u6d88\u8d39\u4e86?)\s*(?:\u82b1\u4e86|\u4ed8\u4e86|\u82b1\u8d39)?\s*\d+(?:\.\d+)?\s*(?:\u5143|\u5757\u94b1?)[\u3002\uff01]?$|^I paid (?:USD|EUR|CNY|GBP) \d+(?:\.\d+)? at [\w .&'-]{1,42} (?:today|yesterday)[.!]?$/i;
const study =
  /\u65e5\u8bed|\u65e5\u6587|\u590d\u4e60\u5361|\u5355\u8bcd\u672c|[\u3041-\u30ff]{2,}|\b(?:flashcards?|japanese)\b/i;
const calendar =
  /\u5468\u4f1a|\u4f8b\u4f1a|\u6668\u4f1a|\u65e9\u4f1a|\u65e5\u7a0b|\u5f00\u4f1a|\u4f1a\u8bae|\u5b89\u6392\u5230|\u63d0\u9192\u6211|\u65e5\u5386|\u7ea6\u89c1|\b(?:schedule|meeting|calendar|appointment)\b/i;
const cancelledMeeting =
  /\u53d6\u6d88|\u4e0d\u5f00\u4e86|\u5f00\u5b8c\u4e86|\u7ed3\u675f\u4e86|\u5df2\u5b89\u6392|\u5df2\u7ecf\u5b89\u6392|\b(?:cancelled|canceled|already scheduled)\b/i;
const reading =
  /\u7a0d\u540e\u8bfb|\u7a0d\u540e\u9605\u8bfb|\u6536\u85cf|\u9605\u8bfb\u6e05\u5355|\u9605\u8bfb\u6536\u85cf|\u9605\u8bfb\u7b14\u8bb0|read later|reading list|save for reading|bookmark|save .{0,120}article/i;
const recall =
  /\u8fd8\u8bb0\u5f97|\u4e4b\u524d.{0,12}(?:\u8ba8\u8bba|\u8bf4\u8fc7|\u804a\u8fc7)|\u4e0a\u6b21|\u4e0a\u4e2a\u6708.{0,8}\u8ba8\u8bba|\u6309\u6211(?:\u5e38\u7528|\u5e73\u5e38)|\u641c.{0,120}\u5386\u53f2|previous chat|last time|do you remember|my usual/i;
const audio =
  /\u5f55\u97f3|\u97f3\u9891|\u8bed\u97f3\u8f6c|\u8f6c\u5199|transcrib|voice memo|recording|audio file/i;

// Teaching only proposes a recipe. The user reviews its trigger and saves it.
export function proposedRecipe(input: string): Recipe | undefined {
  const text = input.trim();
  if (text.length > 1000 || decline.test(text) || discussesAction(text)) return;
  const trigger =
    text.match(
      /^(?:\u4ee5\u540e|\u4e0b\u6b21|\u6bcf\u6b21|\u4eca\u540e)(?:\u5f53)?\u6211?(?:\u518d)?(?:\u7ed9\u4f60)?(?:\u6536\u5230|\u53d1\u7ed9\u4f60|\u53d1\u6765|\u53d1\u9001|\u53d1|\u7c98\u8d34|\u8f93\u5165|\u63d0\u4f9b|\u4e0a\u4f20|\u8d34|\u8bf4)(.{1,60}?)(?:\u7684\u65f6\u5019|\u65f6|\u5c31|\uff0c|,|\u3002)/,
    )?.[1] ??
    text.match(
      /^(?:whenever|every time|next time|when) I (?:share|send|paste|say|type|upload) (?:an? )?([^,]{1,60}),/i,
    )?.[1];
  if (!trigger?.trim()) return;
  const steps = compile(text);
  return {
    name: trigger.trim(),
    trigger: trigger.trim(),
    instruction: text,
    steps: steps.length === 1 && steps[0] === "draft" ? ["custom", "draft"] : steps,
  };
}

// A topic in a message is weaker evidence than a request. Keep the full
// planner available through Tasks even when no prompt belongs in Chat.
export function inlineIntent(text: string, image: boolean, step?: TaskStep) {
  const draft = text.trim();
  if (discussesAction(draft) || /^https?:\/\/\S+$/i.test(draft)) return "none";
  if (decline.test(draft) && step !== "recall") return "none";
  if (image) return "show";
  if (/\u6211\u8fd8\u8bb0\u5f97|\u6211\u8bb0\u5f97(?:\u4e0a\u6b21|\u4e4b\u524d)|\bI remember\b/i.test(draft))
    return "none";
  // A question about a past discussion is a recall request even when
  // it also mentions a meeting or a purchase.
  if (step === "recall") {
    return /\u8fd8\u8bb0\u5f97|\u804a\u5230|\u804a\u8fc7|\u8ba8\u8bba|\u8bf4\u8fc7|\u63d0\u8fc7|\u4e4b\u524d.{0,12}\u8bf4|\u641c.{0,120}\u5386\u53f2|\u6309\u6211(?:\u5e38\u7528|\u5e73\u5e38)|(?:\u67e5|\u627e|\u56de\u987e|\u56de\u5fc6).{0,12}\u4e0a\u6b21|\b(?:do you remember|previous chat|my usual)\b|\b(?:what|why|where|recall|find)\b.{0,90}\blast time\b/i.test(
      draft,
    )
      ? "show"
      : "none";
  }
  if (step === "receipt" && politeReceipt.test(draft)) return "show";
  if (
    (calendar.test(draft) || receipt.test(draft) || expenseRequest.test(draft)) &&
    /[?\uff1f]|[\u5417\u5462\u561b][\u3002\uff0c\uff01!\s]*$|\u503c\u4e0d\u503c|\u600e\u4e48\u770b|\u600e\u4e48|\u80fd\u4e0d\u80fd|\u662f\u5426|\u5e2e\u6211(?:\u5199|\u5206\u6790|\u51c6\u5907|\u60f3|\u7ffb\u8bd1|\u6da6\u8272)|\u7ffb\u8bd1[\uff1a:]|(?:\u505a|\u5199|\u5f00\u53d1|\u8bbe\u8ba1).{0,18}(?:\u7a0b\u5e8f|\u5e94\u7528|\u8f6f\u4ef6|\u7cfb\u7edf|\u5de5\u5177)|\b(?:translate|rewrite|analyze|explain|how do|help me prepare|write a)\b/i.test(
      draft,
    )
  )
    return "none";
  if (
    step === "calendar" &&
    !/\u5b89\u6392|\u6dfb\u52a0\u65e5\u7a0b|\u52a0\u5165\u65e5\u5386|\u6392\u4e00\u4e0b|\u63d0\u9192\u6211|\u6539\u5230|\u6539\u4e3a|\u63a8\u8fdf|\u63d0\u524d|[\u4e00\u4e8c\u4e24\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\d]\u70b9|\d[:\uff1a]\d\d|\b(?:move|reschedule|schedule)\b/i.test(
      draft,
    )
  )
    return "none";
  if (step === "receipt") {
    if (
      expenseRequest.test(draft) ||
      /\u8bb0\u4e00\u7b14|\u8bb0\u4e00\u4e0b|(?:^|\u5e2e\u6211|\u8bf7|\u5206\u7c7b|[\uff0c,\u3002\uff01\s])\u8bb0\u8d26(?:$|[\uff0c,\u3002\uff01\uff1a:\s])|(?:\u5546\u6237|\u6536\u6b3e\u65b9|merchant|vendor)\s*[:\uff1a]|\b(?:save|log|record|file)\b/i.test(
        draft,
      )
    )
      return "show";
    return /\u8bb0\u8d26/.test(draft) ? "none" : "quiet";
  }
  return "show";
}

export function suggestPlan(text: string, image: boolean, quick: boolean): TaskStep[] {
  if (!text.trim() && image) return ["ocr"];
  if (!text.trim() || text.length > 60000 || discussesAction(text) || /(?:^|\s)@|^\/|^\x60/.test(text))
    return [];
  if (cancelledMeeting.test(text) && calendar.test(text)) return [];
  if (decline.test(text))
    return recall.test(text) && /\u4e3a\u4ec0\u4e48|\bwhy\b/i.test(text) ? ["recall", "draft"] : [];
  const recipe = proposedRecipe(text);
  if (recipe) return recipe.steps;
  if (
    politeReceipt.test(text) &&
    !/\u5982\u679c|\u5047\u8bbe|\u7ffb\u8bd1|\u600e\u4e48|\u662f\u5426|\u6ca1(?:\u6709)?(?:\u8bb0\u8d26|\u82b1|\u4ed8|\u6d88\u8d39)/.test(
      text,
    )
  )
    return ["receipt"];
  const spoken = spokenExpense.test(text.trim());
  if (
    (spoken || receipt.test(text) || expenseRequest.test(text)) &&
    /[\uff1f?]|\u600e\u4e48|\u8be5\u4e0d\u8be5|\u662f\u5426|\u80fd\u4e0d\u80fd|\u5982\u679c|\u5047\u8bbe|\u6ca1(?:\u6709)?(?:\u8bb0\u8d26|\u82b1|\u4ed8|\u6d88\u8d39)|\u4e0d\u662f|\u5e76\u975e|\b(?:how (?:do|to|can)|if I|example|didn't|did not)\b/i.test(
      text,
    )
  )
    return [];
  if (
    expenseRequest.test(text) ||
    spoken ||
    (receipt.test(text) &&
      (image ||
        /\u8bb0\u8d26|\u8bb0\u4e00\u7b14|\u5b9e\u4ed8|paid total|log .{0,120}receipt|save .{0,120}receipt/i.test(
          text,
        )))
  )
    return ["receipt"];
  if (
    (image || quick) &&
    /(?:\u5408\u8ba1|\u603b\u8ba1|\btotal\b)\s{0,8}[:\uff1a]?\s{0,8}(?:[¥\uffe5$€]|CNY|RMB|USD|EUR|JPY|GBP)?\s{0,8}\d/i.test(
      text,
    )
  )
    return ["receipt"];
  if (audio.test(text) && calendar.test(text)) return [...templates[2].steps];
  if (recall.test(text)) return ["recall", "draft"];
  if (reading.test(text) && /\u7ffb\u8bd1|\u603b\u7ed3|summariz|translat/i.test(text)) return compile(text);
  if (
    study.test(text) &&
    /\u590d\u4e60\u65e5\u8bed|\u5355\u8bcd\u672c|\u590d\u4e60\u5361|\u5236\u4f5c.{0,120}\u5361|save .{0,120}flashcard|study japanese/i.test(
      text,
    )
  )
    return ["japanese"];
  if (/\u6bd4\u4ef7|\u6bd4\u8f83\u4ef7\u683c|compare prices/i.test(text)) return ["calculate"];
  if (
    /(?:\u660e\u5929|\u4eca\u5929|\u540e\u5929|\u660e\u665a|\u4eca\u665a|(?:\u4e0b\u4e0b|\u672c|\u8fd9|\u4e0b)\u4e2a?(?:\u5468|\u661f\u671f|\u793c\u62dc)[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u65e5\u5929]).{0,120}(?:\u5468\u4f1a|\u6668\u4f1a|\u4f8b\u4f1a|\u65e9\u4f1a|\u5f00\u4f1a|\u4f1a\u8bae)|\u5b89\u6392.{0,120}(?:\u5468\u4f1a|\u4f8b\u4f1a|\u4f1a\u8bae)|\u52a0\u5165\u65e5\u5386|\u6dfb\u52a0\u65e5\u7a0b|\u6392\u4e00\u4e0b\u65e5\u7a0b|schedule (?:an? )?(?:weekly )?meeting/i.test(
      text,
    ) ||
    (calendar.test(text) &&
      /\u6539\u5230|\u6539\u4e3a|\u63a8\u8fdf\u5230|\u63d0\u524d\u5230|\b(?:move|reschedule)\b/i.test(text))
  )
    return ["calendar"];
  if (reading.test(text) && /\u6536\u85cf|\u7a0d\u540e\u8bfb|read later|bookmark|save/i.test(text))
    return ["reading"];
  if (image || quick) {
    if (/\u62a0\u56fe|\u53bb\u80cc\u666f|\u79fb\u9664\u80cc\u666f|remove .{0,120}background/i.test(text))
      return ["cutout"];
    if (study.test(text)) return ["japanese"];
    if (calendar.test(text)) return ["calendar"];
    if (reading.test(text) || /^https?:\/\//.test(text)) return ["reading"];
    if ((text.match(/[$¥\uffe5€]\s*\d|\d\u5143/g)?.length ?? 0) >= 2) return ["calculate"];
  }
  return [];
}

// Natural language only selects steps from this closed vocabulary. The
// generated preview remains editable and never invokes an app by itself.
export function compile(text: string, image = false): TaskStep[] {
  if (discussesAction(text) || (calendar.test(text) && cancelledMeeting.test(text))) return ["draft"];
  if (decline.test(text))
    return recall.test(text) && /\u4e3a\u4ec0\u4e48|\bwhy\b/i.test(text) ? ["recall", "draft"] : ["draft"];
  const start: TaskStep[] = audio.test(text)
    ? ["transcribe"]
    : /\bocr\b|\u8bc6\u522b\u6587\u5b57|\u626b\u63cf\u6587\u4ef6/i.test(text)
      ? ["ocr"]
      : [];
  const steps: [TaskStep, RegExp][] = [
    ["translate", /\u7ffb\u8bd1|\u8bd1\u6210\u4e2d\u6587|translat/i],
    [
      "summarize",
      /\u63d0\u70bc\u91cd\u70b9|\u6458\u8981|\u603b\u7ed3|\u7eaa\u8981|\u8981\u70b9|\u63d0\u53d6\u91cd\u70b9|summar|key points/i,
    ],
    ["recall", recall],
    ["todos", /\u5f85\u529e|\u884c\u52a8\u9879|\u8ddf\u8fdb|action items|to-?dos?|follow[ -]?up/i],
    ["flashcard", /\u5236\u4f5c.{0,120}\u5361|\u751f\u6210.{0,120}\u5361|make .{0,120}flashcard/i],
  ];
  const mid = steps
    .map(([id, re]) => ({ id, pos: text.search(re) }))
    .filter((item) => item.pos >= 0)
    .sort((a, b) => a.pos - b.pos)
    .map((item) => item.id);
  if (
    calendar.test(text) &&
    start.includes("transcribe") &&
    mid.every((id) => id === "todos" || id === "summarize" || id === "recall")
  )
    return [...templates[2].steps];
  const end: TaskStep =
    receipt.test(text) || expenseRequest.test(text) || spokenExpense.test(text.trim())
      ? "receipt"
      : reading.test(text)
        ? "reading"
        : study.test(text)
          ? "japanese"
          : calendar.test(text)
            ? "calendar"
            : /\u62a0\u56fe|\u53bb\u80cc\u666f|remove .{0,120}background/i.test(text)
              ? "cutout"
              : /\u751f\u6210\u56fe\u7247|\u753b\u4e00|generate .{0,120}image/i.test(text)
                ? "illustrate"
                : /\u6bd4\u4ef7|\u6bd4\u8f83\u4ef7\u683c|\u7b97\u4e00\u4e0b|compare prices|calculate/i.test(
                      text,
                    )
                  ? "calculate"
                  : /\u8bb0\u4f4f|save .{0,120}memory/i.test(text)
                    ? "memory"
                    : "draft";
  if (!start.length && !mid.length && end === "draft" && image && !text.trim()) return ["ocr", "draft"];
  return [...start, ...mid, end];
}

export function recallTerms(input: string) {
  const query = input.trim();
  const clean = query
    .toLowerCase()
    .replace(
      /\u4e0a\u4e2a\u6708|\u4e4b\u524d|\u4e0a\u6b21|\u90a3\u4e2a|\u540e\u6765|\u600e\u4e48|\u4e3a\u4ec0\u4e48|\u6ca1\u6709|\u6211\u4eec|\u6211\u60f3|\u8ba8\u8bba\u8fc7?|\u804a\u8fc7|\u8fd8\u8bb0\u5f97|\u8bf4\u8fc7|\u4e00\u4e0b|\u80fd\u5426|\u6765\u7740|\u6709\u5173|\u5173\u4e8e|\u5f53\u65f6|\u6700\u7ec8|\u65b9\u6848|\u8fd9\u4e2a|\u7684|\u5417|\u8bf7|\u5e2e\u6211/g,
      " ",
    )
    .replace(
      /\b(about|remember|last|time|discussed|what|when|why|where|with|from|did|that|this|the|you|was|for|chat|previous|our|my|and|are|can|have|could|would|your)\b/g,
      " ",
    );
  const parts = clean.match(/[\p{L}\p{N}][\p{L}\p{N}._-]+/gu) ?? [];
  const terms = new Set([query, ...parts]);
  for (const word of parts) {
    if (/\p{Script=Han}/u.test(word) && word.length > 3) {
      for (let i = 0; i + 1 < word.length && i < 8; i += 2) terms.add(word.slice(i, i + 2));
    }
  }
  return [...terms].filter((term) => term && Array.from(term).length <= 160).slice(0, 6);
}
