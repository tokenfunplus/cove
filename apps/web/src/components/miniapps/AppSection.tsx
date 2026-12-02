import type { ReactNode } from "react";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";

export function AppSection({ id, className, expanded, open, onOpenChange, title, foldedTitle = title, children }: {
  id?: string;
  className: string;
  expanded: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  foldedTitle?: string;
  children: ReactNode;
}) {
  if (expanded) return <section id={id} className={className}><h3 className="font-semibold">{title}</h3>{children}</section>;
  return (
    <Disclosure id={id} className={className} open={open} onOpenChange={onOpenChange}>
      <DisclosureTrigger className="font-semibold">{foldedTitle}</DisclosureTrigger>
      <DisclosureContent className="space-y-3">{children}</DisclosureContent>
    </Disclosure>
  );
}
