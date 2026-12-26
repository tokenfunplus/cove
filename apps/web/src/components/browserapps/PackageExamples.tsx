import { useState } from "react";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { FrontSelect } from "@/components/ui/front-select";
import type { ImportPreview } from "@/api/browser-apps";

export function PackageExamples({ examples }: { examples: NonNullable<ImportPreview["examples"]> }) {
  const [index, setIndex] = useState("0");
  const current = examples[Number(index)];
  if (!current) return null;
  return (
    <Disclosure className="rounded-xl border p-3 text-sm">
      <DisclosureTrigger className="font-medium">Preview sample data</DisclosureTrigger>
      <DisclosureContent className="space-y-2 pt-3">
        <p className="text-xs text-muted-foreground">Examples from this package. No app code runs in this preview.</p>
        {examples.length > 1 ? <FrontSelect
          label="Sample"
          value={index}
          onValueChange={setIndex}
          options={examples.map(({ title }, i) => ({ label: title, value: String(i) }))}
        /> : <strong>{current.title}</strong>}
        <p className="max-h-40 overflow-y-auto rounded-lg bg-muted p-3 whitespace-pre-wrap wrap-anywhere" dir="auto">{current.text}</p>
      </DisclosureContent>
    </Disclosure>
  );
}
