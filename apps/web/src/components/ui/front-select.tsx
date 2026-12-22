import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { primitivesStyles } from "@/styles/primitives";
import { cn } from "@/lib/utils";
import { useId } from "react";
import { SearchableSelect, type FrontSelectProps } from "./searchable-select";

export { filterFrontSelectOptions, type FrontSelectOption } from "./searchable-select";

export function FrontSelect(props: FrontSelectProps) {
  return props.searchable ? <SearchableSelect {...props} /> : <ChoiceSelect {...props} />;
}

function ChoiceSelect({
  id,
  label,
  ariaLabel,
  "aria-describedby": describedBy,
  placeholder = "-",
  options,
  value,
  onValueChange,
  disabled = false,
  className = "",
  panelClassName = "",
  optionClassName = "",
}: FrontSelectProps) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  let emptyValue = `__cove-empty-${triggerId}`;
  while (options.some(option => option.value === emptyValue)) emptyValue += "_";
  const encodeValue = (optionValue: string) => optionValue === "" ? emptyValue : optionValue;
  return (
    <Select value={encodeValue(value)} onValueChange={next => onValueChange(next === emptyValue ? "" : next)} disabled={disabled}>
      <div className={primitivesStyles.fieldSelect}>
        {label ? (
          <label
            htmlFor={triggerId}
            className={primitivesStyles.fieldSelect_label}
          >
            {label}
          </label>
        ) : null}
        <SelectTrigger
          id={triggerId}
          data-value={value}
          aria-label={ariaLabel ?? (typeof label === "string" ? label : undefined)}
          aria-describedby={describedBy}
          className={cn(primitivesStyles.fieldSelect_trigger, className)}
        >
          <SelectValue placeholder={placeholder}>
            {options.find((option) => option.value === value)?.selectedLabel ??
              options.find((option) => option.value === value)?.label ??
              placeholder}
          </SelectValue>
        </SelectTrigger>
        <SelectContent
          className={cn(
            "z-[140] max-h-[min(360px,50dvh)] max-w-[calc(100vw-28px)]",
            panelClassName,
          )}
        >
          {options.map((option) => (
            <SelectItem
              className={optionClassName}
              key={option.value}
              data-value={option.value}
              value={encodeValue(option.value)}
              disabled={option.disabled}
            >
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </div>
    </Select>
  );
}
