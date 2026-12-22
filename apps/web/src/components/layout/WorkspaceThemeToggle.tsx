import { Moon, Sun } from "lucide-react";
import type { ThemePreference } from "@cove/api-contract";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ApplicationCopy } from "@/messages";
import { resolvedThemePreference } from "@/theme/theme";

export function WorkspaceThemeToggle({
  theme = "system",
  appearance,
  onToggleTheme,
  copy,
  className,
}: {
  theme?: ThemePreference;
  appearance?: "light" | "dark";
  onToggleTheme: () => void;
  copy: ApplicationCopy;
  className?: string;
}) {
  const dark = (appearance ?? resolvedThemePreference(theme)) === "dark";
  const Icon = dark ? Sun : Moon;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={copy.toggleTheme}
      title={copy.toggleTheme}
      data-theme-preference={theme}
      className={cn("theme-btn", className)}
      onClick={onToggleTheme}
    >
      <Icon aria-hidden="true" className={dark ? "ic-sun" : "ic-moon"} strokeWidth={1.8} />
    </Button>
  );
}
