/** HTTP base of registrar-sim: in development through the Vite proxy (/registrar-sim);
 *  under Docker Compose VITE_SIM_URL points at the service name (see compose.yaml). */
export const SIM_BASE = (import.meta.env.VITE_SIM_URL as string | undefined) ?? "/registrar-sim";
