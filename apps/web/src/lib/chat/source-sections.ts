import type { AttachmentSnapshot } from "@cove/api-contract";

export function hasSection(doc: AttachmentSnapshot, id: string) {
  if (!doc.deferred) return doc.sections.some(item => item.id === id);
  if (!/^[LP][1-9]\d*$/.test(id)) return false;
  const n = Number(id.slice(1));
  return doc.section_ranges?.some(([first, last]) =>
    first[0] === id[0] && last[0] === id[0] &&
    Number(first.slice(1)) <= n && n <= Number(last.slice(1))) ?? false;
}
