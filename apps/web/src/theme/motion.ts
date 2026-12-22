// Evaluate at the time of the action so preference changes apply immediately.
export function reduceChatMotion() {
  return typeof window === "undefined" ||
    document.documentElement.dataset.chatMotion === "off" ||
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
