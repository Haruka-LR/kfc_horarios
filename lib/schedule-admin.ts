import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import {
  getPermissionsForAccess,
  isAppRole,
  type AppRole,
  type EffectiveAccessRole,
  type PermissionMap,
} from "./rbac";

export type LinkedEmployeeSummary = {
  id: string;
  fullName: string;
  role: string | null;
};

export type AuthenticatedContext = {
  user: User;
  adminClient: SupabaseClient;
  appRole: AppRole;
  effectiveRole: EffectiveAccessRole;
  isBootstrapAdmin: boolean;
  linkedEmployee: LinkedEmployeeSummary | null;
  permissions: PermissionMap;
  schemaReady: boolean;
};

type AuthContextResult =
  | { ok: true; context: AuthenticatedContext }
  | { ok: false; response: Response };

type AuthorizationResult =
  | { authorized: true; user: User; adminClient: SupabaseClient; context: AuthenticatedContext }
  | { authorized: false; response: Response };

export function getBootstrapAdminEmails(): string[] {
  return (
    process.env.SCHEDULE_ADMIN_EMAILS?.split(",")
      .map((email) => email.trim().toLocaleLowerCase("en-US"))
      .filter(Boolean) ?? []
  );
}

export function isEmailBootstrapAdmin(email: string | null | undefined, emailConfirmed: boolean): boolean {
  if (!email || !emailConfirmed) return false;
  return getBootstrapAdminEmails().includes(email.toLocaleLowerCase("en-US"));
}

function getMetadataFullName(user: User): string | null {
  const value = user.user_metadata?.full_name;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function resolveAuthenticatedContext(request: Request): Promise<AuthContextResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !publishableKey || !serviceRoleKey) {
    return {
      ok: false,
      response: Response.json(
        { error: "Falta configurar las claves de Supabase en el entorno del servidor." },
        { status: 503 },
      ),
    };
  }

  const authorization = request.headers.get("authorization") ?? "";
  const token = /^Bearer\s+([^\s]+)$/i.exec(authorization)?.[1];
  if (!token) {
    return {
      ok: false,
      response: Response.json({ error: "Inicia sesión para continuar." }, { status: 401 }),
    };
  }

  const authClient = createClient(url, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await authClient.auth.getUser(token);
  if (userError || !userData.user) {
    return {
      ok: false,
      response: Response.json(
        { error: "La sesión no es válida o expiró. Inicia sesión de nuevo." },
        { status: 401 },
      ),
    };
  }

  const user = userData.user;
  const emailConfirmed = Boolean(user.email_confirmed_at);
  const isBootstrapAdmin = isEmailBootstrapAdmin(user.email, emailConfirmed);

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let appRole: AppRole = isBootstrapAdmin ? "admin" : "employee";
  let schemaReady = true;

  const { data: existingProfile, error: profileError } = await adminClient
    .from("user_profiles")
    .select("user_id, app_role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) {
    // Si aún no se ejecuta la migración de user_profiles, evitamos romper la app y usamos el fallback de bootstrap.
    if (profileError.code === "42P01" || profileError.code === "PGRST205") {
      schemaReady = false;
    } else {
      return {
        ok: false,
        response: Response.json(
          { error: `No se pudo consultar el perfil de acceso: ${profileError.message}` },
          { status: 500 },
        ),
      };
    }
  } else {
    const metadataFullName = getMetadataFullName(user);
    const normalizedEmail = user.email?.toLocaleLowerCase("en-US") ?? null;

    if (!existingProfile) {
      const { error: insertError } = await adminClient.from("user_profiles").insert({
        user_id: user.id,
        email: normalizedEmail,
        full_name: metadataFullName,
        app_role: appRole,
      });
      if (insertError) {
        return {
          ok: false,
          response: Response.json(
            { error: `No se pudo inicializar el perfil de usuario: ${insertError.message}` },
            { status: 500 },
          ),
        };
      }
    } else {
      const storedRole = isAppRole(existingProfile.app_role) ? existingProfile.app_role : "employee";
      appRole = isBootstrapAdmin ? "admin" : storedRole;

      if (isBootstrapAdmin && storedRole !== "admin") {
        await adminClient
          .from("user_profiles")
          .update({
            app_role: "admin",
            email: normalizedEmail,
            updated_at: new Date().toISOString(),
          })
          .eq("user_id", user.id);
      }
    }
  }

  let linkedEmployee: LinkedEmployeeSummary | null = null;
  const { data: linkedRow, error: linkedError } = await adminClient
    .from("employees")
    .select("id, full_name, role")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (linkedError) {
    if (linkedError.code === "42501" || linkedError.code === "42P01" || linkedError.code === "PGRST205") {
      schemaReady = false;
    } else {
      return {
        ok: false,
        response: Response.json(
          { error: `No se pudo consultar el empleado vinculado: ${linkedError.message}` },
          { status: 500 },
        ),
      };
    }
  } else if (linkedRow) {
    linkedEmployee = {
      id: linkedRow.id,
      fullName: linkedRow.full_name,
      role: linkedRow.role ?? null,
    };
  }

  const { effectiveRole, permissions } = getPermissionsForAccess(appRole, Boolean(linkedEmployee));

  return {
    ok: true,
    context: {
      user,
      adminClient,
      appRole,
      effectiveRole,
      isBootstrapAdmin,
      linkedEmployee,
      permissions,
      schemaReady,
    },
  };
}

export async function authorizeScheduleAdmin(request: Request): Promise<AuthorizationResult> {
  const result = await resolveAuthenticatedContext(request);
  if (!result.ok) return { authorized: false, response: result.response };

  const { context } = result;
  if (!context.user.email_confirmed_at) {
    return {
      authorized: false,
      response: Response.json({ error: "Confirma tu correo antes de cargar horarios." }, { status: 403 }),
    };
  }

  if (!context.permissions.publish_schedules) {
    return {
      authorized: false,
      response: Response.json({ error: "Tu cuenta no está autorizada para publicar horarios." }, { status: 403 }),
    };
  }

  return {
    authorized: true,
    user: context.user,
    adminClient: context.adminClient,
    context,
  };
}

export async function authorizeSystemAdmin(request: Request): Promise<AuthorizationResult> {
  const result = await resolveAuthenticatedContext(request);
  if (!result.ok) return { authorized: false, response: result.response };

  const { context } = result;
  if (!context.user.email_confirmed_at) {
    return {
      authorized: false,
      response: Response.json({ error: "Confirma tu correo antes de administrar usuarios." }, { status: 403 }),
    };
  }

  if (!context.permissions.manage_users) {
    return {
      authorized: false,
      response: Response.json(
        { error: "Solo un administrador puede gestionar usuarios, roles y vinculaciones." },
        { status: 403 },
      ),
    };
  }

  return {
    authorized: true,
    user: context.user,
    adminClient: context.adminClient,
    context,
  };
}

export async function authorizeCouponManager(request: Request): Promise<AuthorizationResult> {
  const result = await resolveAuthenticatedContext(request);
  if (!result.ok) return { authorized: false, response: result.response };

  const { context } = result;
  if (!context.user.email_confirmed_at) {
    return {
      authorized: false,
      response: Response.json({ error: "Confirma tu correo antes de administrar cupones." }, { status: 403 }),
    };
  }

  if (!context.permissions.manage_coupons) {
    return {
      authorized: false,
      response: Response.json({ error: "Tu cuenta no está autorizada para administrar cupones." }, { status: 403 }),
    };
  }

  return {
    authorized: true,
    user: context.user,
    adminClient: context.adminClient,
    context,
  };
}
