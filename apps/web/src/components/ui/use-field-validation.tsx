import { useId, useState, type ComponentProps } from "react";

// Keep form constraints and keyboard submission, but present errors inline.
export function useFieldValidation<T extends HTMLInputElement | HTMLTextAreaElement>(
  props: Pick<ComponentProps<"input">, "aria-invalid" | "aria-describedby"> & {
    onInvalid?: React.FormEventHandler<T>;
    onInput?: React.FormEventHandler<T>;
  },
) {
  const id = useId();
  const [message, setMessage] = useState("");
  return {
    events: {
      "aria-invalid": message ? true : props["aria-invalid"],
      "aria-describedby": message ? [props["aria-describedby"], id].filter(Boolean).join(" ") : props["aria-describedby"],
      onInvalid(event: React.FormEvent<T>) {
        props.onInvalid?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        const field = event.currentTarget;
        setMessage(field.validationMessage);
        if (!field.form || field.form.querySelector("input:invalid, textarea:invalid, select:invalid") === field) field.focus();
      },
      onInput(event: React.FormEvent<T>) {
        if (message) setMessage(event.currentTarget.validationMessage);
        props.onInput?.(event);
      },
    },
    error: message && <span role="alert" className="text-xs text-destructive" id={id}>{message}</span>,
  };
}
