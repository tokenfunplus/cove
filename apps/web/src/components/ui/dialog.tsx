import { useWorkspaceActive } from "@/lib/workspace-active";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  createContext,
  useContext,
  useRef,
  type ComponentProps,
  type ElementType,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

const DialogContext = createContext<{
  returnFocus: { current: HTMLElement | null };
  label?: string;
} | null>(null);

// Portaled confirmations must cover both App pickers and their study dialogs.
// Other dialogs retain the layer defined by their existing presentation recipe.
const dialogLayers = { app: 100, study: 110, confirmation: 130 } as const;

/** shadcn/Radix primitives with Cove's controlled dialog composition. */
export function Dialog({
  open,
  onClose,
  className,
  label,
  layer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  className?: string;
  label?: string;
  layer?: keyof typeof dialogLayers;
  children: ReactNode;
}) {
  const active = useWorkspaceActive();
  const returnFocus = useRef<HTMLElement | null>(null);
  return (
    <DialogPrimitive.Root
      open={active && open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContext.Provider value={{ returnFocus, label }}>
        <DialogPrimitive.Portal>
          <div
            data-slot="dialog-portal"
            data-dialog-layer={layer}
            className={className}
            style={layer ? { zIndex: dialogLayers[layer] } : undefined}
          >
            {children}
          </div>
        </DialogPrimitive.Portal>
      </DialogContext.Provider>
    </DialogPrimitive.Root>
  );
}

export function DialogOverlay({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-0 bg-overlay backdrop-blur-[7px] duration-[var(--panel-motion)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
        className,
      )}
      {...props}
    />
  );
}

export function DialogContent({
  className,
  as: Tag,
  children,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onInteractOutside,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { as?: ElementType }) {
  const active = useWorkspaceActive();
  const context = useContext(DialogContext);
  const content = (
    <>
      {context?.label ? (
        <DialogPrimitive.Title className="sr-only">
          {context.label}
        </DialogPrimitive.Title>
      ) : null}
      {children}
    </>
  );
  return (
    <DialogPrimitive.Content
      data-slot="dialog-content"
      aria-describedby={undefined}
      asChild={Boolean(Tag)}
      className={cn(
        "relative z-50 rounded-[var(--panel-radius)] border border-border bg-card text-card-foreground shadow-popover outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 duration-[var(--panel-motion)]",
        className,
      )}
      onInteractOutside={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest("[data-headlessui-portal]")
        )
          event.preventDefault();
        onInteractOutside?.(event);
      }}
      onOpenAutoFocus={(event) => {
        if (context)
          context.returnFocus.current =
            document.activeElement as HTMLElement | null;
        onOpenAutoFocus?.(event);
      }}
      onCloseAutoFocus={(event) => {
        if (!active) { event.preventDefault(); return; }
        onCloseAutoFocus?.(event);
        if (
          !event.defaultPrevented &&
          context?.returnFocus.current?.isConnected
        ) {
          event.preventDefault();
          context.returnFocus.current.focus();
        }
      }}
      {...props}
    >
      {Tag ? <Tag>{content}</Tag> : content}
    </DialogPrimitive.Content>
  );
}

export function DialogTitle({
  className,
  as: Tag,
  children,
  ...props
}: ComponentProps<typeof DialogPrimitive.Title> & { as?: ElementType }) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      asChild={Boolean(Tag)}
      className={cn("text-[length:var(--panel-title)] leading-snug font-semibold tracking-tight", className)}
      {...props}
    >
      {Tag ? <Tag>{children}</Tag> : children}
    </DialogPrimitive.Title>
  );
}
