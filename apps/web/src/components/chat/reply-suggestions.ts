import {
  BookOpen, Braces, CheckCheck, CircleHelp, CodeXml, GitCompareArrows,
  Lightbulb, ListChecks, Mail, MessageCircle, PenLine, Scale, Shuffle,
  TextQuote, Timer, Utensils,
} from "lucide-react";
import type { FollowUp } from "./FollowUpChips";

// Match locally against the visible request and answer. Nothing is sent for suggestions.
export function isLetterRequest(prompt: string) {
  return /\b(?:letter|email|invitation|postcard|welcome note)\b|\u90ae\u4ef6|\u4fe1\u4ef6|\u9080\u8bf7\u51fd|\u660e\u4fe1\u7247|\u6b22\u8fce\u8bcd/iu.test(prompt);
}

const shorten = {
  label: "Make it shorter",
  prompt: "Make this shorter while keeping its voice and the important details.",
  icon: PenLine,
};
const example = {
  label: "Give an example",
  prompt: "Walk me through a concrete example of this, one step at a time.",
  icon: Lightbulb,
};
const checklist = {
  label: "Make a checklist",
  prompt: "Turn this into a checklist in the order I should do things.",
  icon: ListChecks,
};

export function suggestFollowUps(prompt: string, answer: string): FollowUp[] {
  const request = prompt.trim().slice(0, 1200);
  const text = answer.trim().slice(0, 4000);
  if (!request || text.length < 42) return [];
  if (/^\x60{3}[a-z\d+-]+/im.test(text) ||
      /\b(?:debug|refactor|function|code|script|query|sql)\b|\u4ee3\u7801|\u8c03\u8bd5|\u51fd\u6570/iu.test(request)) {
    return [
      { label: "Add tests", prompt: "Write a small test for the main case and one for an edge case.", icon: CodeXml },
      { label: "Find edge cases", prompt: "Which inputs might break this? Show a small example for each.", icon: Braces },
    ];
  }
  if (isLetterRequest(request)) {
    return [
      shorten,
      { label: "Add a subject line", prompt: "Suggest three short subject lines that match the tone of this message.", icon: Mail },
    ];
  }
  if (/\b(?:compare|versus|trade-offs?|vs|which should|pros and cons)\b|\u5bf9\u6bd4|\u6bd4\u8f83|\u4f18\u7f3a\u70b9/iu.test(request)) {
    return [
      { label: "Compare side by side", prompt: "Put the most important differences in a concise side-by-side table.", icon: GitCompareArrows },
      { label: "Help me choose", prompt: "Ask me the two questions that would most change your recommendation.", icon: Scale },
    ];
  }
  if (/\b(?:recipe|cook|ingredients)\b|\u98df\u8c31|\u83dc\u8c31/iu.test(request)) {
    return [
      { label: "Shopping list", prompt: "Make a shopping list with quantities, grouped by grocery aisle.", icon: Utensils },
      { label: "Prep timeline", prompt: "Lay out the prep and cooking steps in order, including what can be done ahead.", icon: Timer },
    ];
  }
  if (/\b(?:plan|itinerary|schedule|steps|agenda|meeting|roadmap)\b|\u8ba1\u5212|\u65e5\u7a0b|\u884c\u7a0b|\u6b65\u9aa4|\u4f1a\u8bae/iu.test(request)) {
    return [
      checklist,
      { label: "Estimate time", prompt: "Estimate how long each part will take and flag what can be shortened.", icon: Timer },
    ];
  }
  if (/\b(?:ideas?|names?|brainstorm|titles?|suggestions?)\b|\u521b\u610f|\u8d77\u540d|\u53d6\u540d|\u70b9\u5b50|\u7075\u611f/iu.test(request)) {
    return [
      { label: "Try a new angle", prompt: "Give me three alternatives that take a distinctly different approach.", icon: Shuffle },
      { label: "Pick a favorite", prompt: "Which one would you pick, and what makes it stand out?", icon: CheckCheck },
    ];
  }
  if (/\b(?:rewrite|polish|write|draft|edit|rephrase)\b|\u6da6\u8272|\u6539\u5199|\u5199\u4e00/iu.test(request)) {
    return [shorten, { label: "Change the tone", prompt: "Make this more conversational while keeping the facts intact.", icon: MessageCircle }];
  }
  if (/\b(?:explain|teach|learn|why|how does|understand)\b|\u89e3\u91ca|\u4e3a\u4ec0\u4e48|\u7406\u89e3|\u5b66\u4e60/iu.test(request)) {
    return [example, { label: "Quiz me", prompt: "Ask me one question to check my understanding. Wait for me to answer before explaining.", icon: CircleHelp }];
  }
  if (/\b(?:summari[sz]e|summary|recap)\b|\u603b\u7ed3|\u6458\u8981/iu.test(request)) {
    return [checklist, { label: "What’s missing?", prompt: "Which important questions does the source leave unanswered?", icon: BookOpen }];
  }
  if (text.length < 480) return [];
  return [{ label: "Key takeaways", prompt: "Summarize the three things most worth remembering.", icon: TextQuote }, example];
}
