import type { Ref } from "react";
import { cn } from "@/lib/utils";

export function VideoPreview({ ref, label, mirror, className }: {
  ref: Ref<HTMLVideoElement>;
  label: string;
  mirror?: boolean;
  className?: string;
}) {
  return <video ref={ref} data-slot="video-preview" aria-label={label} muted playsInline
    disablePictureInPicture className={cn("size-full object-contain", mirror && "-scale-x-100", className)} />;
}
