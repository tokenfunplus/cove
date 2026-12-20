import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function LoadingStatus({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      role="status"
      aria-atomic="true"
      className={cn("inline-flex min-w-0 items-center gap-2 py-1 text-sm text-muted-foreground", className)}
    >
      <span
        aria-hidden="true"
        className="size-3.5 shrink-0 rounded-full border-2 border-primary/30 border-t-primary motion-safe:animate-spin"
      />
      {children}
    </span>
  );
}
