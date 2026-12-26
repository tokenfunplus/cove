import { settingsStyles } from "@/styles/settings";
import { cn } from "@/lib/utils";
import { CoveMark } from "@/components/ui/CoveMark";
import { Button } from "@/components/ui/button";
import { type ApplicationCopy, englishConversationCopy } from "@/messages";
import {
  Dialog,
  DialogOverlay,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Cpu, Database, Globe, Network, Settings2, SlidersHorizontal, X } from "lucide-react";
import { localModelsCopy } from "@/messages/local-models";
import { Portal } from "@headlessui/react";
import { Children, isValidElement, cloneElement, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SettingsSearch, type SettingDestination } from "./SettingsSearch";

import { ServerModelHint, SettingsNavigation, type SettingsSection as SettingsDialogSection } from "./settings-navigation";

export function SettingsDialog({
  open,
  initialSection,
  onSectionChange,
  onClose,
  children,
  copy = englishConversationCopy,
}: {
  open: boolean;
  initialSection?: SettingsDialogSection;
  onSectionChange?: (section: SettingsDialogSection) => void;
  onClose: () => void;
  children: ReactNode;
  copy?: ApplicationCopy;
}) {
  const popoverTarget = useRef<HTMLDivElement>(null);
  function focusActiveTab() {
    const tab = popoverTarget.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    tab?.focus({ preventScroll: true });
    return Boolean(tab);
  }
  return (
    <Dialog
      className={cn(settingsStyles.settingsDialog, "settings-dialog--nearai")}
      open={open}
      onClose={onClose}
    >
      <DialogOverlay className={settingsStyles.settingsDialog_backdrop} />
      <div className={settingsStyles.settingsDialog_viewport}>
        <DialogContent
          ref={popoverTarget}
          className={settingsStyles.settingsDialog_layer}
          onOpenAutoFocus={event => {
            if (focusActiveTab()) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            // Radix handles Escape before the nested Combobox receives it.
            if (popoverTarget.current?.querySelector('[data-settings-search][aria-expanded="true"]')) {
              event.preventDefault();
              focusActiveTab();
              return;
            }
            const toggle = popoverTarget.current?.querySelector<HTMLButtonElement>(
              '.front-select__toggle[aria-expanded="true"]',
            );
            if (toggle) {
              event.preventDefault();
              toggle.click();
            }
          }}
        >
          {/* Keep popovers inside the modal's scroll lock, outside its clipped panel. */}
          <Portal.Group target={popoverTarget}>
            <div className={settingsStyles.settingsDialog_panel}>
              <SettingsDialogContent
                initialSection={initialSection}
                onSectionChange={onSectionChange}
                copy={copy}
                onClose={onClose}
                title={<DialogTitle as="h2">{copy.settings}</DialogTitle>}
              >
                {children}
              </SettingsDialogContent>
            </div>
          </Portal.Group>
        </DialogContent>
      </div>
    </Dialog>
  );
}

export function SettingsDialogContent({
  children,
  onClose = () => {},
  copy = englishConversationCopy,
  title,
  initialSection = "general",
  onSectionChange,
}: {
  children: ReactNode;
  onClose?: () => void;
  copy?: ApplicationCopy;
  title?: ReactNode;
  initialSection?: SettingsDialogSection;
  onSectionChange?: (section: SettingsDialogSection) => void;
}) {
  const heading = title ?? <h2>{copy.settings}</h2>;
  // Keep visited forms mounted for the lifetime of this dialog so switching
  // sections preserves drafts without starting requests for unopened panels.
  const [{ activeSection, visited }, setNavigation] = useState(() => ({
    activeSection: initialSection,
    visited: new Set([initialSection]),
  }));
  function setActiveSection(section: SettingsDialogSection) {
    setNavigation(current => current.activeSection === section ? current : {
      activeSection: section,
      visited: current.visited.has(section) ? current.visited : new Set(current.visited).add(section),
    });
  }
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => setActiveSection(initialSection), [initialSection]);
  useLayoutEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [activeSection]);
  const sections = [
    { id: "general" as const, icon: SlidersHorizontal, label: copy.general, hint: "Appearance, chat, Chrome" },
    { id: "provider" as const, icon: Settings2, label: copy.providerSettings, hint: "Connections and keys" },
    { id: "local-models" as const, icon: Cpu, label: localModelsCopy.navigation, hint: "Local models and speech" },
    { id: "network" as const, icon: Network, label: "Network", hint: "Download proxy" },
    { id: "web-search" as const, icon: Globe, label: "Web search", hint: "Search provider and limits" },
    { id: "chat-data" as const, icon: Database, label: copy.chatData, hint: "Export or clear history" },
  ];
  const [serverModelName, setServerModelName] = useState<string>();
  function selectSection(section: SettingsDialogSection, serverModel?: string) {
    setServerModelName(serverModel);
    setActiveSection(section);
    onSectionChange?.(section);
  }
  const [destination, setDestination] = useState<SettingDestination>();
  function jumpTo(item: SettingDestination) {
    selectSection(item.section);
    setDestination({ ...item });
  }
  useLayoutEffect(() => {
    if (!destination) return;
    const { section, anchor } = destination;
    // Wait for the new section to mount and the combobox to return focus.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(focusDestination);
    });
    function focusDestination() {
      setDestination(undefined);
      const focused = document.activeElement;
      if (focused && focused !== document.body && !focused.matches("[data-settings-search], [role=option]")) return;
      const root = contentRef.current;
      if (!root || root.dataset.activeSettingsSection !== section) return;
      const target = anchor && root.querySelector<HTMLElement>(`[data-setting="${anchor}"]`);
      if (target) {
        target.focus({ preventScroll: true });
        target.scrollIntoView?.({ block: "center" });
      } else {
        root.scrollTop = 0;
        tabRefs.current[sections.findIndex(item => item.id === section)]?.focus();
      }
    }
    return () => cancelAnimationFrame(frame);
  }, [destination]);
  return (
    <>
      <header className={settingsStyles.settingsDialog_header}>
        <span aria-hidden="true" className={settingsStyles.settingsDialog_mark}>
          <CoveMark />
        </span>
        {heading}
        <SettingsSearch sections={sections} navigate={jumpTo} />
        <Button
          variant="ghost"
          size="icon"
          aria-label={copy.closeSettings}
          className={settingsStyles.settingsDialog_close}
          onClick={onClose}
        >
          <X size={17} aria-hidden="true" />
        </Button>
      </header>
      <div className={settingsStyles.settingsDialog_content}>
        <nav
          aria-label={copy.settingsSections}
          className={settingsStyles.settingsDialog_navigation}
          role="tablist"
        >
          {sections.map((section, index) => (
            <Button
              variant="ghost"
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              tabIndex={activeSection === section.id ? 0 : -1}
              onKeyDown={(event) => {
                // The compact tab list has two rows of three buttons.
                const row = window.matchMedia?.("(width < 48rem)").matches ? 3 : 1;
                const offset = event.key === "ArrowDown" ? row
                  : event.key === "ArrowUp" ? -row
                  : event.key === "ArrowRight" ? 1
                  : event.key === "ArrowLeft" ? -1 : 0;
                if (!offset && event.key !== "Home" && event.key !== "End")
                  return;
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? sections.length - 1
                      : (index + offset + sections.length) % sections.length;
                selectSection(sections[next].id);
                tabRefs.current[next]?.focus();
              }}
              id={`settings-tab-${section.id}`}
              aria-controls={`settings-${section.id}`}
              aria-selected={activeSection === section.id}
              key={section.id}
              onClick={() => selectSection(section.id)}
              role="tab"
              aria-label={section.label}
              type="button"
            >
              <section.icon size={16} aria-hidden="true" />
              <span className="min-w-0 md:grid md:gap-0.5 md:text-left">
                <span className={section.id === "provider" ? "hidden md:inline" : undefined}>{section.label}</span>
                {section.id === "provider" && <span className="md:hidden">{copy.providers}</span>}
                <span className="hidden text-[11px] font-normal leading-4 text-muted-foreground md:block">{section.hint}</span>
              </span>
            </Button>
          ))}
        </nav>
        <div
          ref={contentRef}
          className={settingsStyles.settingsDialog_sections}
          data-active-settings-section={activeSection}
        >
          <SettingsNavigation.Provider value={(section, modelName) => {
            selectSection(section, modelName);
            tabRefs.current[sections.findIndex(item => item.id === section)]?.focus();
          }}><ServerModelHint.Provider value={serverModelName}>{Children.map(children, child => {
            if (!isValidElement<{
              "data-settings-section"?: SettingsDialogSection;
              children?: ReactNode;
              hidden?: boolean;
              inert?: boolean;
            }>(child)) return child;
            const section = child.props["data-settings-section"];
            if (!section) return child;
            const inactive = section !== activeSection;
            return cloneElement(child, {
              hidden: inactive,
              inert: inactive,
              children: visited.has(section) ? child.props.children : null,
            });
          })}</ServerModelHint.Provider></SettingsNavigation.Provider>
        </div>
      </div>
    </>
  );
}
