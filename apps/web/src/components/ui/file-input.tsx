import { useEffect, useRef, type ComponentProps } from "react";
import { Button } from "./button";
import { cn } from "@/lib/utils";

// File selection still uses the OS picker; visible triggers use the shared Button.
export function FileInput({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return <input type="file" data-slot="file-input" tabIndex={-1} className={cn("sr-only", className)} {...props} />;
}

export function FilePicker({ label, buttonLabel, disabled, onPickerCancel, ...props }: Omit<ComponentProps<typeof FileInput>, "ref" | "aria-label"> & {
  label: string;
  buttonLabel: string;
  onPickerCancel?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const node = input.current;
    if (!node || !onPickerCancel) return;
    node.addEventListener("cancel", onPickerCancel);
    return () => node.removeEventListener("cancel", onPickerCancel);
  }, [onPickerCancel]);
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="w-fit" disabled={disabled} onClick={() => input.current?.click()}>
        {buttonLabel}
      </Button>
      <FileInput ref={input} aria-label={label} disabled={disabled} {...props} />
    </>
  );
}
