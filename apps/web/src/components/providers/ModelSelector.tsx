import type { ComponentProps } from "react";
import { ModelSelectorView } from "./ModelSelectorView";
import { ModelPicker } from "./ModelPicker";
import { FrontSelect } from "@/components/ui/front-select";
import { AddModelMenu } from "./AddModelMenu";

const controls = { ModelPicker, FrontSelect, AddModelMenu };

export function ModelSelector(props: Omit<ComponentProps<typeof ModelSelectorView>, "controls">) {
  return <ModelSelectorView {...props} controls={controls} />;
}
