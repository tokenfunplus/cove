import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { RadioCard, RadioGroup } from "@/components/ui/radio-group";
import {
  chatChoices,
  defaultChatAppearance,
  setChatAppearance,
  useChatAppearance,
} from "@/theme/chat-appearance";
import { cn } from "@/lib/utils";

const fields = [
  ["font", "Answer font"],
  ["size", "Answer size"],
  ["width", "Reading width"],
  ["bubble", "My messages"],
  ["background", "Background"],
] as const;

const enhancements = [
  ["motion", "Chat motion", "Animate the harbor, attachments and composer when motion is allowed."],
  ["visualReplies", "Visual replies", "Request interactive layouts from supported models and enhance compatible Markdown replies."],
  ["followUpSuggestions", "Follow-up suggestions", "Offer prompts you can edit before sending."],
] as const;

export function ChatAppearanceSettings() {
  const appearance = useChatAppearance();
  const summary = fields.map(([field]) => appearance[field]).join(" · ");

  return (
    <Disclosure className="@container border-b">
      <DisclosureTrigger type="button" data-setting="chat-appearance" aria-label="Chat appearance"
        className="min-h-12 gap-2 py-3 text-[13px] font-semibold">
        Chat appearance
        <span className="ml-auto hidden truncate text-xs font-normal text-muted-foreground capitalize @min-[470px]:inline">
          {summary}
        </span>
      </DisclosureTrigger>
      <DisclosureContent className="pb-4">
        <div aria-label="Chat preview" role="group"
          className="rounded-xl border bg-card p-3 [background-image:var(--chat-pattern,none)] [background-size:var(--chat-pattern-size,auto)]">
          <div className={cn("mx-auto grid gap-1.5 text-[13px] leading-5",
            appearance.width === "narrow" && "@min-[450px]:max-w-[66%]",
            appearance.width === "standard" && "@min-[450px]:max-w-[83%]")}>
            <p className="justify-self-end rounded-xl rounded-br-sm bg-(--chat-bubble) px-3 py-1.5">
              Give me an opening line.
            </p>
            <p className="[font-family:var(--chat-font)] [font-size:var(--chat-answer-size)] leading-[1.65]">At dawn, the bay was still as glass.</p>
          </div>
        </div>
        <div className="my-4 grid gap-3 @min-[530px]:grid-cols-2 @min-[530px]:gap-x-5">
          {fields.map(([field, label]) => (
            <div key={field}>
              <p className="mb-1.5 text-xs font-medium">{label}</p>
              <RadioGroup aria-label={label} value={appearance[field]}
                className="grid-cols-3 gap-1 rounded-xl border bg-muted/60 p-1"
                onValueChange={value => setChatAppearance({ [field]: value })}>
                {chatChoices[field].map(choice => (
                  <RadioCard
                    key={choice}
                    value={choice}
                    className={cn(
                      "min-h-8 min-w-0 border-transparent px-0 py-1 text-center text-xs text-muted-foreground hover:text-foreground pointer-coarse:min-h-11",
                      "data-[state=checked]:border-primary/25 data-[state=checked]:bg-popover data-[state=checked]:font-semibold data-[state=checked]:text-primary data-[state=checked]:shadow-xs",
                      choice === "serif" && "font-serif text-sm",
                      choice === "mono" && "font-mono",
                    )}
                  >
                    {choice[0].toUpperCase() + choice.slice(1)}
                  </RadioCard>
                ))}
              </RadioGroup>
            </div>
          ))}
        </div>
        {enhancements.map(([field, label, detail]) => (
          <div key={field} className="flex items-center justify-between gap-3 py-2">
            <label htmlFor={field} className="flex-1 cursor-pointer text-[13px] font-semibold">
              {label}
              <span className="block text-xs font-normal leading-5 text-muted-foreground" id={field + "-detail"}>
                {detail}
              </span>
            </label>
            <Checkbox id={field} aria-label={label} aria-describedby={field + "-detail"} className="size-5"
              checked={appearance[field]} onCheckedChange={checked => setChatAppearance({ [field]: checked === true })} />
          </div>
        ))}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <p className="text-xs text-muted-foreground">Changes apply immediately in this browser.</p>
          <Button variant="ghost" size="xs" type="button" className="text-xs text-primary"
            onClick={() => setChatAppearance(defaultChatAppearance)}>Reset chat appearance</Button>
        </div>
      </DisclosureContent>
    </Disclosure>
  );
}
