export function installGrants(
  capabilities: string[],
  previous?: { declared?: string[]; grants: string[] },
) {
  return capabilities.filter(capability =>
    !previous || previous.grants.includes(capability) ||
    (previous.declared !== undefined && !previous.declared.includes(capability)),
  );
}
