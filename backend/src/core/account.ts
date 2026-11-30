// Borrar la cuenta (issue #117). Borra, en este orden, todo lo del usuario y
// después el usuario de Supabase Auth:
// 1. cada portfolio con delete_portfolio (lotes, operaciones, ventas, fotos,
//    alertas e insights), como el usuario: RLS garantiza que son suyos;
// 2. sus suscripciones de Web Push;
// 3. el usuario de Auth, con la service_role (el único paso que la necesita).
// Si algo falla antes del paso 3, el usuario sigue existiendo y puede
// reintentar: no queda una cuenta sin datos a medias que no se pueda borrar.

import { z } from "zod";
import type { PortfolioStore } from "./portfolios";
import { internalError, invalidRequest, mapRpcError, type Outcome } from "./rpc";

export interface AccountDeps {
  portfolios: PortfolioStore;
  // Id del usuario del token; null si el token no es válido.
  currentUserId(): Promise<string | null>;
  deletePushSubscriptions(): Promise<void>;
  // Con la service_role; null si no está configurada.
  deleteAuthUser: ((userId: string) => Promise<void>) | null;
  onError: (error: unknown) => void;
}

// Hay que escribir BORRAR: el borrado no se puede deshacer.
const bodySchema = z.object({ confirm: z.literal("BORRAR", { message: 'Para confirmar mandá { "confirm": "BORRAR" }' }) }).strict();

const MESSAGES = { notFound: "La cuenta no existe", internal: "No se pudo borrar la cuenta" };

export async function deleteAccount(body: unknown, deps: AccountDeps): Promise<Outcome<null>> {
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return invalidRequest("Falta la confirmación", parsed.error);
  if (!deps.deleteAuthUser) return internalError("El borrado de cuentas no está disponible");

  try {
    const userId = await deps.currentUserId();
    if (!userId) return { status: 401, body: { error: "unauthorized", message: "La sesión no es válida" } };

    const portfolios = await deps.portfolios.listPortfolios();
    if (portfolios.error) return mapRpcError(portfolios.error, MESSAGES, deps.onError);
    for (const p of portfolios.data) {
      const deleted = await deps.portfolios.deletePortfolio(p.id);
      if (deleted.error) return mapRpcError(deleted.error, MESSAGES, deps.onError);
    }

    await deps.deletePushSubscriptions();
    await deps.deleteAuthUser(userId);
    return { status: 204, body: null };
  } catch (error) {
    deps.onError(error);
    return internalError(MESSAGES.internal);
  }
}
