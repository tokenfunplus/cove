export function installGrants(
  capabilities: string[],
  previous?: { declared?: string[]; grants: string[] },
) {
  // Existing copies keep only grants still declared. A new declarative
  // copy starts with its own local record operations and nothing external.
  return capabilities.filter(capability => previous
    ? previous.grants.includes(capability) && (previous.declared?.includes(capability) ?? true)
    : capability === "records.query" || capability === "records.commit",
  );
}
