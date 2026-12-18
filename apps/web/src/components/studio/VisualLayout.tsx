import type { VisualLayout } from "@cove/api-contract";
import type { ReactNode } from "react";
import { Tabs } from "radix-ui";
import { ChevronLeft, ChevronRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import type { Edits } from "@/lib/chat/visual-runtime";

export function Pages({
  node,
  edit,
  change,
  children,
}: {
  node: VisualLayout;
  edit?: Edits;
  change: (edit: Edits) => void;
  children: ReactNode[];
}) {
  const page = edit?.page ?? 0;
  const go = (page: number) => change({ page });
  const total = children.length;
  const list = node.children;
  if (node.type === "Accordion") {
    const open = edit?.expanded ?? [0];
    return (
      <div className="divide-y rounded-xl border bg-card">
        {list.map((n, i) => (
          <Disclosure
            key={n.id}
            open={open.includes(i)}
            onOpenChange={(v) =>
              change({ expanded: v ? [...open, i] : open.filter((x) => x !== i) })
            }
          >
            <DisclosureTrigger className="px-4 py-3 text-sm font-semibold hover:bg-muted/50">
              {n.title}
            </DisclosureTrigger>
            <DisclosureContent className="p-4 pt-0">{children[i]}</DisclosureContent>
          </Disclosure>
        ))}
      </div>
    );
  }
  if (node.type === "Tabs")
    return (
      <Tabs.Root value={String(page)} onValueChange={(v) => go(Number(v))} className="space-y-3">
        <Tabs.List
          aria-label={node.title ?? "Views"}
          className="flex flex-wrap gap-1 rounded-xl bg-muted p-1"
        >
          {list.map((n, i) => (
            <Tabs.Trigger key={n.id} value={String(i)} asChild>
              <Button
                size="sm"
                variant="plain"
                className="h-auto min-h-8 min-w-0 flex-1 whitespace-normal rounded-lg text-muted-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm"
              >
                {n.title}
              </Button>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {list.map((n, i) => (
          <Tabs.Content key={n.id} forceMount hidden={i !== page} value={String(i)}>
            {children[i]}
          </Tabs.Content>
        ))}
      </Tabs.Root>
    );
  const step = node.type === "Stepper";
  return (
    <section aria-label={node.title ?? node.type} className="rounded-2xl border bg-card">
      <div className="flex items-center justify-between gap-3 p-4 pb-2">
        <div aria-live="polite" className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">
            {step ? "Step" : "Card"} {page + 1} of {total}
          </p>
          <h4 className="mt-1 text-base font-semibold">{list[page].title}</h4>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={"Previous " + (step ? "step" : "card")}
            disabled={step && page === 0}
            onClick={() => go((page - 1 + total) % total)}
          >
            <ChevronLeft />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={"Next " + (step ? "step" : "card")}
            disabled={step && page === total - 1}
            onClick={() => go((page + 1) % total)}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div className="flex items-center gap-1 px-4">
        {list.map((n, i) => (
          <Button
            key={n.id}
            variant="plain"
            size="none"
            className="group flex h-6 min-w-0 flex-1 items-center"
            aria-label={"Show " + n.title}
            aria-current={page === i ? "step" : undefined}
            onClick={() => go(i)}
          >
            {step && page > i ? <Check className="mr-1 size-3 text-primary" /> : null}
            <span
              className={
                "h-1 w-full rounded-full group-hover:bg-primary/60 " +
                (i === page || (step && i < page) ? "bg-primary" : "bg-muted")
              }
            />
          </Button>
        ))}
      </div>
      {children.map((child, i) => (
        <div hidden={page !== i} key={list[i].id} className="px-4 pt-1 pb-4">
          {child}
        </div>
      ))}
    </section>
  );
}
