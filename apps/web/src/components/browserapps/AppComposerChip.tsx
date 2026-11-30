import { useQuery } from "@tanstack/react-query";
import { browserApps } from "@/api/browser-apps";
import { Button } from "@/components/ui/button";

export function AppComposerChip({
  id,
  open,
}: {
  id: string;
  open: () => void;
}) {
  const apps = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    staleTime: 30_000,
  });
  const name = apps.data?.apps.find((app) => app.id === id)?.name ?? "App";
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <Button variant="outline" size="xs" onClick={open}>
        @{name}
      </Button>
      <span>
        Only reference text you add to the draft is shared with your model.
      </span>
    </div>
  );
}
