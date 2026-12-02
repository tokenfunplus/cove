import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function TextLink({ className, ...props }: ComponentProps<"a">) {
  return <a data-slot="link" className={cn("rounded-sm focus-visible:outline-2 focus-visible:outline-ring", className)} {...props} />;
}
