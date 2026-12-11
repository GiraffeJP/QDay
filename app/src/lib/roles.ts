import type { RoleName } from "@fund/shared";
import { ROLES } from "@fund/shared";

export interface Role {
  name: RoleName;
  address: string;
}

/** Demo roles. Whether to connect a real wallet or use burner keys is an implementation choice
 *  (doc/layout.md, Naming and settled choices); the auditor needs no sign-in and is not listed. */
export function listRoles(): Role[] {
  // TODO: read addresses from VITE_DEMO_ROLES or the wallet
  return ROLES.map((name) => ({ name, address: "" }));
}
