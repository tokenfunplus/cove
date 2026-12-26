import { useEffect } from "react";
import { registerSharingReview } from "@/api/client";
import { useConfirmation } from "./use-confirmation";

export function SharingReview() {
  const { ask, dialog } = useConfirmation();
  useEffect(() => registerSharingReview((description, signal) => ask({
    title: "Review sharing",
    description,
    confirmLabel: "Approve and send",
    focusCancel: true,
  }, signal)), [ask]);
  return dialog ?? null;
}
