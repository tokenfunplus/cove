import type { ComponentProps } from "react";
import { ModelSelectorView } from "./ModelSelectorView";
import { lazyPanel } from "@/components/ui/lazy-panel";

const ModelPicker = lazyPanel(
  "model picker",
  async () => (await import("./ModelPicker")).ModelPicker,
  undefined,
  ({ value, placeholder }) => (
    <span aria-busy="true" className="inline-flex h-8 w-[clamp(132px,16vw,188px)] items-center text-xs text-muted-foreground">
      <span className="truncate">{value || placeholder}</span>
    </span>
  ),
);
const FrontSelect = lazyPanel(
  "connections",
  async () => (await import("@/components/ui/front-select")).FrontSelect,
);
const AddModelMenu = lazyPanel(
  "available models",
  async () => (await import("./AddModelMenu")).AddModelMenu,
);

const controls = {
  ModelPicker, FrontSelect, AddModelMenu,
  preloadComparison() {
    void ModelPicker.preload();
    void FrontSelect.preload();
    void AddModelMenu.preload();
  },
};

export function ModelSelector(props: Omit<ComponentProps<typeof ModelSelectorView>, "controls">) {
  return <ModelSelectorView {...props} controls={controls} />;
}
