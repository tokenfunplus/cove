# Use Tailwind recipes and shadcn primitives

Cove uses MedBox's Tailwind 4 and editable shadcn/Radix component pattern for the Chat Surface. Shared controls live in `components/ui`; Button and Select follow the local MedBox implementations. Input, Textarea, Badge, and controlled Dialog primitives use the same semantic tokens and `cn` utility. `components.json` records the shadcn configuration.

## Presentation ownership

- Tailwind utilities express layout, spacing, typography, states, and responsive behavior. Related slot recipes live in `src/styles/*.ts` so domain components remain readable. `String.raw` preserves escaped selector markers in the few recipes that style nested legacy markup.
- Component styles use semantic tokens such as `bg-card`, `text-foreground`, `border-border`, and `bg-primary`. Palette values, the base radius, elevation, and motion timing live in `theme/tokens.css`. Light and dark themes share the same component recipes.
- CSS is reserved for theme tokens, Tailwind theme registration, base typography/accessibility rules, and shared keyframes/reduced-motion handling. New component-specific CSS selectors are avoided.
- Existing Headless UI menus and searchable Combobox behavior remain behind their current adapters. Their fields and triggers use shared controls. Standard Select and all modal mechanics use Radix. This keeps keyboard/search behavior within the visual refactor's scope. The Dialog adapter accommodates the retained Combobox portal without treating a model choice as an outside dismissal.
- Settings Combobox portals stay inside the Radix modal's scroll boundary, outside the clipped visual panel. Anchored lists set Headless UI's `--anchor-max-height` so its inline positioning preserves the intended viewport-relative height limit.
- Dialogs preserve controlled open state, accessible titles, Escape handling, focus containment, and focus restoration. Settings tabs retain their existing mounted forms and support arrow/Home/End navigation.

## Skin extension

A new palette can override semantic variables under a skin selector while continuing to supply light and dark values. Components do not need palette-specific branches. Change `--radius` to scale rounded surfaces and controls, and the elevation variables to tune shadows. Add new semantic roles to the token file and Tailwind theme registration before using them in components; avoid literal palette colors in recipes.

The Continuum illustration exception below is superseded by [ADR-0093](0093-center-chat-controls-on-the-composer.md).

Motion is limited to surface entrances, hover/press feedback, sidebar changes, and status indicators, with one decorative exception. The Continuum welcome illustration slowly folds while it is visible. It shows a still pose when the user prefers reduced motion. Streaming answer text remains stable. Reduced motion disables repeated and entrance animation and removes smooth scrolling.

## Consequences

This replaces the legacy global component stylesheet referenced in ADR-0019. API hooks, persistence formats, inference protocols, and generation ownership remain governed by their existing decisions. Visual acceptance and the final capability regression gate are separate from this architectural decision.

## Shared interaction controls

Domain components use shared UI adapters for visible controls. Native element rendering stays inside the generic controls; semantic document markup remains ordinary HTML. Checkbox, Slider, RadioGroup/RadioCard, Progress, and Disclosure use the installed Radix primitives. FileInput centralizes the hidden OS-picker input, with shared Button triggers. Existing Button, Input, Textarea, Select, and searchable FrontSelect adapters are reused throughout settings, Projects, Chat, Debate, and verification reports.

Disclosures expose a keyboard-operable button with expanded state and a controlled content region. Closed content remains mounted but hidden so report work and unsaved local input survive folding. Streaming reasoning retains its explicit controlled lifecycle. Styling uses primitive slots and `data-state` instead of native details/summary selectors.

FrontSelect maps an empty domain value through a collision-free internal option identity, allowing automatic model preferences without leaking sentinel values into settings. Long voice lists use its searchable adapter. Custom controls retain labels, disabled states, focus indicators, keyboard navigation, and modal Escape/focus restoration. Shared interaction tests cover these contracts.

Browser App and Mini App host screens follow the same control boundary. Navigation and downloads use semantic links, and local audio playback uses shared buttons and sliders. The standalone Browser App view uses one compact toolbar, with version details and import actions in its overflow menu. Installed apps retain ownership of the content inside their frames.
