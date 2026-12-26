import { X } from "lucide-react";
import { useRef, type ComponentProps } from "react";
import { Button } from "./button";
import { Input } from "./input";
import { cn } from "@/lib/utils";

type SearchProps = Pick<ComponentProps<typeof Input>, "autoFocus" | "className" | "maxLength" | "placeholder"> & {
  label: string;
  value: string;
  onValueChange: (text: string) => void;
};

export function SearchField({ label, value, onValueChange, className, ...props }: SearchProps) {
  const field = useRef<HTMLInputElement>(null);
  function clear() {
    onValueChange("");
    field.current?.focus();
  }
  return (
    <div className="relative w-full min-w-0">
      <Input {...props} ref={field} type="text" inputMode="search" autoComplete="off" role="searchbox"
        className={cn("pr-10", className)} value={value} aria-label={label}
        onChange={event => onValueChange(event.target.value)}
        onKeyDown={event => {
          if (value && event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            clear();
          }
        }} />
      {value && (
        <Button type="button" variant="ghost" size="icon-sm" className="absolute top-1/2 right-1 -translate-y-1/2"
          aria-label={"Clear " + label.toLowerCase()} onClick={clear}><X /></Button>
      )}
    </div>
  );
}
