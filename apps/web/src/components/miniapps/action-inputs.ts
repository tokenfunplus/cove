import type { MiniAppAction, MiniAppFields } from "@cove/api-contract";
import { validDate } from "@/lib/calendar-date";

export function actionInputsComplete(action: MiniAppAction, inputs: MiniAppFields) {
  return Object.entries(inputs).every(([key, value]) => {
    if (typeof value !== "string") return true;
    if (!value.trim()) return action.defaults?.[key] === "";
    return action.inputs?.[key] !== "date" || validDate(value);
  });
}
