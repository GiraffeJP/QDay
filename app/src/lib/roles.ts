import type { RoleName } from "@fund/shared";
import { ROLES } from "@fund/shared";

export interface Role {
  name: RoleName;
  address: string;
}

/** demo 角色清單。真錢包連接或 burner keys 屬實作期決定
 *  （doc/layout.md〈命名與既定選擇〉）；稽核者免登入，不在此列。 */
export function listRoles(): Role[] {
  // TODO: 從 VITE_DEMO_ROLES 或錢包讀地址
  return ROLES.map((name) => ({ name, address: "" }));
}
