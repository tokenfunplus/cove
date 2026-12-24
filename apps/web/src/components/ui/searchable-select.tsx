import { primitivesStyles } from "@/styles/primitives";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Combobox,
  ComboboxButton,
  ComboboxInput,
  ComboboxOption,
  ComboboxOptions,
} from "@headlessui/react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useId, useRef, useState, type ComponentProps, type ReactNode } from "react";

export type FrontSelectOption = {
  value: string;
  label: ReactNode;
  group?: string;
  hidden?: boolean;
  selectedLabel?: ReactNode;
  displayLabel?: string;
  keywords?: string | readonly string[];
  disabled?: boolean;
  action?: ReactNode;
  groupIcon?: ReactNode;
};

function optionSearchText(option: FrontSelectOption): string {
  const keywords =
    typeof option.keywords === "string"
      ? [option.keywords]
      : (option.keywords ?? []);
  return [
    option.value,
    typeof option.label === "string" ? option.label : "",
    ...keywords,
  ]
    .join(" ")
    .toLocaleLowerCase();
}

export function filterFrontSelectOptions(
  options: readonly FrontSelectOption[],
  query: string,
): FrontSelectOption[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return options.filter((option) => !option.hidden);
  return options.filter(
    (option) =>
      !option.hidden && optionSearchText(option).includes(normalizedQuery),
  );
}

export type FrontSelectProps = {
  id?: string;
  label?: ReactNode;
  ariaLabel?: string;
  "aria-describedby"?: string;
  placeholder?: ReactNode;
  options: readonly FrontSelectOption[];
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  panelClassName?: string;
  optionClassName?: string;
  notice?: ReactNode;
  panelSearchRef?: ComponentProps<typeof Input>["ref"];
  panel?: (controls: {
    search: ReactNode;
    count: number;
    close: () => void;
  }) => { header: ReactNode; footer?: ReactNode };
};

// Headless UI owns focus and positioning on the whole popup. Keep buttons
// outside the listbox and point the combobox at just its selectable options.
function ActionPanel({ role: _role, "aria-labelledby": _label, ...props }: ComponentProps<"div">) {
  return <div {...props} />;
}

function ActionInput(props: ComponentProps<typeof Input>) {
  const id = props["aria-controls"];
  return (
    <Input
      {...props}
      aria-controls={id && id + "-list"}
      onClick={(event) => {
        props.onClick?.(event);
        // After selection the input retains focus, so another click won't trigger immediate opening.
        if (!event.defaultPrevented && event.currentTarget.getAttribute("aria-expanded") === "false") {
          sendComboboxKey(event.currentTarget, "ArrowDown");
        }
      }}
    />
  );
}

function sendComboboxKey(input: HTMLInputElement, key: string) {
  input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

function ActionToggle(props: ComponentProps<typeof Button>) {
  const id = props["aria-controls"];
  return <Button {...props} aria-controls={id && id + "-list"} />;
}

function SelectRows({
  listId,
  searchPlaceholder,
  options,
  children,
}: {
  listId?: string;
  searchPlaceholder: string;
  options: FrontSelectOption[];
  children: ReactNode;
}) {
  if (!listId) return children;
  // Subgrid keeps each action aligned to its option even when the model
  // details wrap. Actions stay siblings of the listbox for assistive tech.
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_auto]"
      style={{ gridTemplateRows: "repeat(" + Math.max(options.length, 1) + ", auto)" }}
    >
      <div role="listbox" id={listId} aria-label={searchPlaceholder} className="row-span-full grid grid-rows-subgrid">
        {children}
      </div>
      {options.map((option, index) => (
        <div
          key={option.value}
          className={cn(
            "col-start-2 flex items-center",
            option.group && options[index - 1]?.group !== option.group && "pt-7",
          )}
        >
          {option.action}
        </div>
      ))}
    </div>
  );
}

export function SearchableSelect({
  id,
  label,
  ariaLabel,
  "aria-describedby": describedBy,
  placeholder = "-",
  options,
  value,
  onValueChange,
  disabled = false,
  searchPlaceholder = "Search models",
  emptyText = "No matching models",
  className = "",
  panelClassName = "",
  optionClassName = "",
  notice,
  panel,
  panelSearchRef,
}: FrontSelectProps) {
  const [query, setQuery] = useState("");
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const panelId = generatedId + "-popup";
  const filteredOptions = filterFrontSelectOptions(options, query);
  function close() {
    if (!input.current) return;
    // Restore the combobox before dismissing. Focusing it after closing would
    // immediately reopen it, including when tabbing away from the panel.
    input.current.focus({ preventScroll: true });
    sendComboboxKey(input.current, "Escape");
  }
  const controls = panel?.({
    close,
    count: filteredOptions.length,
    search: (
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          ref={panelSearchRef}
          role="searchbox"
          className="h-9 rounded-xl bg-popover pl-9 text-xs"
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          aria-controls={panelId + "-list"}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onMouseDown={event => event.stopPropagation()}
          onChange={event => {
            setQuery(event.target.value);
            if (input.current) input.current.value = event.target.value;
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || !input.current) return;
            if (["Enter", "ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(event.key)) {
              // Delegate navigation to the existing combobox so there is only
              // one active option and one path for committing a selection.
              event.preventDefault();
              event.stopPropagation();
              input.current.focus({ preventScroll: true });
              sendComboboxKey(input.current, event.key);
            }
          }}
        />
      </div>
    ),
  });
  return (
    <Combobox
      value={value}
      onChange={(nextValue) => {
        if (nextValue === null) return;
        // Restore focus while the panel is open. Refocusing after it unmounts
        // would trigger immediate opening again when the search field had focus.
        if (panel && popup.current?.contains(document.activeElement)) {
          input.current?.focus({ preventScroll: true });
        }
        onValueChange(nextValue);
      }}
      disabled={disabled}
      onClose={() => setQuery("")}
      immediate
    >
      <div
        className={cn(
          primitivesStyles.frontSelect,
          "front-select--searchable",
        )}
      >
        {label ? (
          <label htmlFor={triggerId} className={primitivesStyles.fieldSelect_label}>
            {label}
          </label>
        ) : null}
        <div className={primitivesStyles.frontSelect_inputShell}>
          <span
            className={primitivesStyles.frontSelect_selectedValue}
            aria-hidden="true"
          >
            {(() => {
              const option = options.find((item) => item.value === value);
              return option?.selectedLabel ?? option?.label;
            })()}
          </span>
          <Search
            aria-hidden="true"
            className={primitivesStyles.frontSelect_searchIcon}
            size={13}
            strokeWidth={1.8}
          />
          <ComboboxInput
            as={panel ? ActionInput : Input}
            ref={input}
            aria-keyshortcuts={panel ? "F6" : undefined}
            onKeyDown={(event) => {
              if (panel && event.key === "F6" && popup.current) {
                event.preventDefault();
                popup.current.querySelector("input")?.focus();
              }
            }}
            id={triggerId}
            aria-label={ariaLabel ?? (typeof label === "string" ? label : undefined)}
            aria-describedby={describedBy}
            autoComplete="off"
            spellCheck={false}
            className={cn(
              primitivesStyles.frontSelect_input,
              `front-select__input ${className}`,
            )}
            displayValue={(selectedValue: string) => {
              const option = options.find(
                (candidate) => candidate.value === selectedValue,
              );
              if (!option) return "";
              if (option.displayLabel) return option.displayLabel;
              return typeof option.label === "string"
                ? option.label
                : option.value;
            }}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              typeof placeholder === "string"
                ? placeholder
                : searchPlaceholder
            }
          />
          <ComboboxButton
            as={panel ? ActionToggle : Button}
            variant="ghost"
            aria-label={searchPlaceholder}
            className={primitivesStyles.frontSelect_toggle}
          >
            <ChevronDown aria-hidden="true" size={14} strokeWidth={1.8} />
          </ComboboxButton>
        </div>
        <ComboboxOptions
          as={panel ? ActionPanel : "div"}
          ref={popup}
          id={panel ? panelId : undefined}
          onKeyDown={(event) => {
            if (!panel || event.nativeEvent.isComposing) return;
            if (event.key === "Tab") {
              // Tab out of the portal from the trigger's place in the form.
              const controls = event.currentTarget.querySelectorAll("input:enabled, button:enabled");
              if (event.target === controls[event.shiftKey ? 0 : controls.length - 1]) close();
            }
            if (event.key === "Escape" || event.key === "F6") {
              event.preventDefault();
              event.stopPropagation();
              if (event.key === "Escape") close();
              else input.current?.focus({ preventScroll: true });
            }
          }}
          anchor="bottom start"
          portal
          className={cn(
            primitivesStyles.frontSelect_options,
            `front-select__options front-select__options--searchable ${panelClassName}`,
          )}
        >
          {controls ? controls.header : (
            <div className={primitivesStyles.frontSelect_optionsHeading} aria-hidden="true">
              <span>{searchPlaceholder}</span>
              <span className="tabular-nums">{filteredOptions.length}</span>
            </div>
          )}
          {notice ? (
            <p className="px-3 pb-2 text-[10px] leading-relaxed text-muted-foreground">
              {notice}
            </p>
          ) : null}
          <SelectRows
            listId={panel ? panelId + "-list" : undefined}
            searchPlaceholder={searchPlaceholder}
            options={filteredOptions}
          >
            {filteredOptions.length > 0 ? (
              filteredOptions.map((option, index) => (
                <div key={option.value} role="presentation">
                  {option.group &&
                    filteredOptions[index - 1]?.group !== option.group && (
                      <p
                        className={panel
                          ? "flex h-7 items-center gap-1.5 px-3 text-[10px] font-semibold tracking-wide text-muted-foreground"
                          : "px-3 pt-2 pb-1 text-[10px] font-semibold text-muted-foreground"}
                        aria-hidden="true"
                      >
                        {option.groupIcon}
                        {option.group}
                      </p>
                    )}
                  <ComboboxOption
                    className={cn(
                      primitivesStyles.frontSelect_option,
                      `front-select__option ${optionClassName}`,
                    )}
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                  >
                    {({ selected }) => (
                      <>
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          {option.label}
                        </span>
                        <Check
                          aria-hidden="true"
                          size={14}
                          className={cn(
                            "shrink-0 text-primary",
                            !selected && "invisible",
                          )}
                        />
                      </>
                    )}
                  </ComboboxOption>
                </div>
              ))
            ) : (
              <p className={primitivesStyles.frontSelect_empty}>{emptyText}</p>
            )}
          </SelectRows>
          {controls?.footer}
        </ComboboxOptions>
      </div>
    </Combobox>
  );
}
