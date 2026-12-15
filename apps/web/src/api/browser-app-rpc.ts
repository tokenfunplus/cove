import { serviceRule } from "@/lib/browser-app-contract";

// This encoder is shared by every privileged forwarding caller. App-controlled
// objects may never add aliases of the host's operation or generation fields.
export function browserAppRequest(
  generation: number,
  method: string,
  params: Record<string, unknown>,
  revision?: number,
) {
  const rule = serviceRule(method);
  if (!rule)
    throw new Error("Unsupported app operation");
  if (!params || typeof params !== "object" || Array.isArray(params))
    throw new Error("Invalid app request parameters");
  for (const key of Object.keys(params)) {
    if (!rule.fields.includes(key))
      throw new Error("Unexpected app request parameter: " + key);
  }
  const reviewed = rule.revision === "always" || (rule.revision === "role" && params.role !== undefined);
  return { ...params, generation, method, ...(reviewed && revision !== undefined && { revision }) };
}
