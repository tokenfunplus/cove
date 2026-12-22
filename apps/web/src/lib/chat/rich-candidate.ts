const creative = /\b(?:brainstorm|naming|taglines?|slogans?|name (?:our|my|this)|(?:name|title) ideas|(?:ideas?|names?|titles?) for|what (?:should|could|can) (?:we|i) call)\b|\u8d77\u540d|\u53d6\u540d|\u547d\u540d|\u521b\u610f|\u70b9\u5b50/iu;
const suggest = /\b(?:suggest|propose|invent|generate|give (?:us|me)|come up with|create|write|recommend)\b|[\u5e2e\u60f3\u7ed9\u8d77\u53d6\u5199]|\u63a8\u8350/iu;
const subjects = /\b(?:names?|titles?|concepts?|ideas?)\b(?! of\b)|\u540d\u5b57|\u6807\u9898|\u540d\u79f0/iu;
const planning = /\b(?:plan|planning|agenda|schedule|itinerary|timetable|routine|workshop|session|meeting|timeline)\b|\u65e5\u7a0b|\u8bae\u7a0b|\u884c\u7a0b|\u8ba1\u5212|\u89c4\u5212|\u5b89\u6392|\u6d41\u7a0b|\u65f6\u95f4\u8868/iu;

export function richCandidate(body: string, prompt?: string) {
  if (!prompt || body.length > 4096 || !body.includes("\n")) return;
  const request = prompt.slice(0, 1024);
  const allowAgenda = planning.test(request);
  const allowIdeas = creative.test(request) || (suggest.test(request) && subjects.test(request));
  if (!allowAgenda && !allowIdeas) return;
  return { allowAgenda, allowIdeas };
}
