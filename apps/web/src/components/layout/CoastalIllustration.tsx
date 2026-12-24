import day from "@/assets/lighthouse-day.webp";
import night from "@/assets/lighthouse-night.webp";
import { cn } from "@/lib/utils";

export function CoastalIllustration({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none flex select-none items-center [mask-image:linear-gradient(to_right,transparent,black_14%,black_86%,transparent)]",
        className,
      )}
    >
      <img src={day} alt="" width={1460} height={400} className="size-full object-contain dark:hidden" />
      <img src={night} alt="" width={1460} height={400} className="hidden size-full object-contain dark:block" />
    </div>
  );
}
