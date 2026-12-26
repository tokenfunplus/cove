import { Combobox, ComboboxInput, ComboboxOption, ComboboxOptions } from "@headlessui/react";
import { ArrowUpRight, Search } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { SettingsSection } from "./settings-navigation";

export type SettingDestination = {
  section: SettingsSection;
  label: string;
  terms: string;
  anchor?: string;
};

// Search only navigation labels and synonyms. Never index form values.
const destinations: SettingDestination[] = [
  { section: "general", label: "Theme", terms: "appearance light dark system", anchor: "theme" },
  { section: "general", label: "Workspace skin", terms: "appearance colors continuum blueprint studio grove dune lagoon", anchor: "skin" },
  { section: "general", label: "Language", terms: "english interface", anchor: "language" },
  { section: "general", label: "Cove Intent", terms: "offline local suggestions skills memory app model install download update uninstall", anchor: "intent-model" },
  { section: "general", label: "App suggestions", terms: "mini apps chat", anchor: "suggestions" },
  { section: "general", label: "Chat appearance", terms: "reading width narrow standard wide answer font size response text small medium large sans serif mono my messages bubbles tinted mint neutral visual replies follow up follow-up suggestions background plain mist dots motion animations", anchor: "chat-appearance" },
  { section: "general", label: "System Prompt", terms: "instructions chat defaults", anchor: "prompt" },
  { section: "general", label: "Model parameters", terms: "temperature top p tokens max defaults", anchor: "parameters" },
  { section: "general", label: "Chrome extension", terms: "browser pair pairing code revoke access", anchor: "chrome" },
  { section: "provider", label: "Providers and API keys", terms: "connection endpoint model account test local server ollama lm studio llama.cpp gguf" },
  { section: "local-models", label: "Local models and speech", terms: "install discover download offline voice audio image documents" },
  { section: "network", label: "Download proxy", terms: "http socks connection" },
  { section: "web-search", label: "Web search and limits", terms: "provider api key internet results depth" },
  { section: "chat-data", label: "Export conversations", terms: "history backup json markdown", anchor: "export" },
  { section: "chat-data", label: "Clear chat data", terms: "history delete remove library", anchor: "clear" },
];

export function SettingsSearch({ sections, navigate }: {
  sections: { id: SettingsSection; label: string }[];
  navigate: (destination: SettingDestination) => void;
}) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase().split(/\s+/);
  const labels = new Map(sections.map(section => [section.id, section.label]));
  const matches = destinations.filter(item => {
    const text = [labels.get(item.section), item.label, item.terms].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
  return (
    <Combobox immediate value={null} onChange={(item: SettingDestination | null) => {
      // Finish the option's pointer handler before scheduling destination focus.
      if (item) queueMicrotask(() => navigate(item));
    }} onClose={() => setQuery("")}>
      <div className="ml-auto min-w-0 flex-1 sm:relative sm:max-w-72">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <ComboboxInput as={Input} data-settings-search="" aria-label="Search settings" placeholder="Search settings"
            autoComplete="off" spellCheck={false}
            className="h-9 rounded-lg bg-muted/60 pl-9 text-[13px] max-sm:text-xs"
            displayValue={() => ""} onChange={event => setQuery(event.target.value)} />
        </div>
        <ComboboxOptions modal={false}
          className="absolute inset-x-3 top-full z-30 max-h-[min(360px,50dvh)] overflow-y-auto overscroll-contain rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-popover outline-none sm:inset-x-auto sm:right-0 sm:mt-2 sm:w-86">
          {matches.map(item => (
            <ComboboxOption key={item.label} value={item}
              className="group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] data-focus:bg-accent data-focus:text-primary">
              <span className="font-medium">{item.label}</span>
              <span className="ml-auto text-right text-xs text-muted-foreground group-data-focus:text-primary">{labels.get(item.section)}</span>
              <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 opacity-0 group-data-focus:opacity-100" />
            </ComboboxOption>
          ))}
          {!matches.length && <p role="status" className="px-3 py-4 text-sm text-muted-foreground">No matching settings</p>}
        </ComboboxOptions>
      </div>
    </Combobox>
  );
}
