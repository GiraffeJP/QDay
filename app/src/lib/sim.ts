/** registrar-sim 的 HTTP base：開發走 Vite proxy（/registrar-sim），
 *  compose 環境由 VITE_SIM_URL 指向服務名（見 compose.yaml）。 */
export const SIM_BASE = (import.meta.env.VITE_SIM_URL as string | undefined) ?? "/registrar-sim";
