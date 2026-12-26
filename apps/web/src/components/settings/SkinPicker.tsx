import { RadioGroup, RadioCard } from "@/components/ui/radio-group";
import { SkinIllustration } from "@/components/chat/SkinIllustration";
import { CoveMark } from "@/components/ui/CoveMark";
import day from "@/assets/lighthouse-day.webp";
import night from "@/assets/lighthouse-night.webp";
import { Check } from "lucide-react";
import { selectSkin, skins, useSkin } from "@/theme/skin";

export function SkinPicker() {
  const current = useSkin();
  return (
    <fieldset className="border-b border-border pb-5">
      <legend className="mb-3 text-[13px] font-semibold">Workspace skin</legend>
      <RadioGroup aria-label="Workspace skin" name="workspace-skin" value={current} onValueChange={value=>selectSkin(value as typeof current)} className="grid-cols-2 sm:grid-cols-3">
        {skins.map((skin) => (
          <RadioCard key={skin.id} value={skin.id} aria-label={skin.name} aria-describedby={`skin-${skin.id}-detail`}
            className="flex min-w-0 flex-col rounded-xl p-2.5 hover:border-primary/50 data-[state=checked]:bg-accent/40 data-[state=checked]:ring-1 data-[state=checked]:ring-primary">
              <span
                data-skin={skin.id}
                aria-hidden="true"
                className="mb-2 flex h-16 w-full items-center justify-center overflow-hidden rounded-lg bg-sidebar text-primary [&>svg]:h-14"
              >
                {skin.id === "continuum" ? (
                  <>
                    <img src={day} alt="" className="h-12 max-w-none dark:hidden" />
                    <img src={night} alt="" className="hidden h-12 max-w-none dark:block" />
                  </>
                ) : skin.id === "grove" ? (
                  <span className="size-9"><CoveMark /></span>
                ) : (
                  <SkinIllustration skin={skin.id} />
                )}
              </span>
              <span className="flex w-full items-center justify-between gap-1 text-xs font-semibold">
                {skin.name}
                {skin.id === current && <Check aria-hidden="true" className="size-4 rounded-full bg-primary p-0.5 text-primary-foreground" />}
              </span>
              <span id={`skin-${skin.id}-detail`} className="block pt-1 text-[11px] leading-snug text-muted-foreground">
                {skin.detail}
              </span>
          </RadioCard>
        ))}
      </RadioGroup>
    </fieldset>
  );
}
