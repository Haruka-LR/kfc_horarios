import { isAppRole, resolveEffectiveRole, type AppRole } from "@/lib/rbac";
import { authorizeSystemAdmin, isEmailBootstrapAdmin } from "@/lib/schedule-admin";

type AdminPatchBody =
  | { action: "update_role"; userId: string; appRole: string }
  | { action: "link_employee"; userId: string; employeeId: string }
  | { action: "unlink_employee"; employeeId: string }
  | { action: "update_employee_role"; employeeId: string; role: string | null };

export async function GET(request: Request) {
  const authorization = await authorizeSystemAdmin(request);
  if (!authorization.authorized) return authorization.response;

  const { adminClient } = authorization;
  if (!authorization.context.schemaReady) {
    return Response.json(
      {
        error:
          "Falta ejecutar la actualización de supabase/schema.sql en Supabase para habilitar user_profiles y políticas RLS.",
      },
      { status: 409 },
    );
  }

  const [authUsersResult, profilesResult, employeesResult] = await Promise.all([
    adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    adminClient.from("user_profiles").select("user_id, email, full_name, app_role"),
    adminClient.from("employees").select("id, auth_user_id, full_name, role, created_at").order("full_name"),
  ]);

  if (authUsersResult.error) {
    return Response.json(
      { error: `No se pudieron listar las cuentas de Supabase Auth: ${authUsersResult.error.message}` },
      { status: 500 },
    );
  }
  if (profilesResult.error) {
    return Response.json(
      { error: `No se pudieron consultar los perfiles de rol: ${profilesResult.error.message}` },
      { status: 500 },
    );
  }
  if (employeesResult.error) {
    return Response.json(
      { error: `No se pudo consultar la lista de empleados: ${employeesResult.error.message}` },
      { status: 500 },
    );
  }

  const profilesByUserId = new Map(
    (profilesResult.data ?? []).map((profile) => [profile.user_id, profile]),
  );
  const employeeByAuthUserId = new Map(
    (employeesResult.data ?? [])
      .filter((employee) => Boolean(employee.auth_user_id))
      .map((employee) => [employee.auth_user_id as string, employee]),
  );

  const users = (authUsersResult.data.users ?? [])
    .map((authUser) => {
      const profile = profilesByUserId.get(authUser.id);
      const emailConfirmed = Boolean(authUser.email_confirmed_at);
      const isBootstrapAdmin = isEmailBootstrapAdmin(authUser.email, emailConfirmed);
      const storedRole = profile && isAppRole(profile.app_role) ? profile.app_role : "employee";
      const appRole: AppRole = isBootstrapAdmin ? "admin" : storedRole;
      const linkedEmployee = employeeByAuthUserId.get(authUser.id) ?? null;
      const effectiveRole = resolveEffectiveRole(appRole, Boolean(linkedEmployee));
      const metadataName =
        typeof authUser.user_metadata?.full_name === "string"
          ? authUser.user_metadata.full_name.trim() || null
          : null;

      return {
        userId: authUser.id,
        email: authUser.email ?? profile?.email ?? null,
        fullName: metadataName ?? profile?.full_name ?? null,
        emailConfirmed,
        appRole,
        effectiveRole,
        isBootstrapAdmin,
        linkedEmployee: linkedEmployee
          ? {
              id: linkedEmployee.id,
              fullName: linkedEmployee.full_name,
              role: linkedEmployee.role ?? null,
            }
          : null,
        createdAt: authUser.created_at,
      };
    })
    .sort((a, b) => (a.email ?? "").localeCompare(b.email ?? "", "es-MX"));

  const employees = (employeesResult.data ?? []).map((employee) => ({
    id: employee.id,
    fullName: employee.full_name,
    role: employee.role ?? null,
    authUserId: employee.auth_user_id ?? null,
  }));

  return Response.json({ users, employees });
}

export async function PATCH(request: Request) {
  const authorization = await authorizeSystemAdmin(request);
  if (!authorization.authorized) return authorization.response;

  if (!authorization.context.schemaReady) {
    return Response.json(
      { error: "Ejecuta primero la actualización de supabase/schema.sql en Supabase." },
      { status: 409 },
    );
  }

  let body: AdminPatchBody;
  try {
    body = (await request.json()) as AdminPatchBody;
  } catch {
    return Response.json({ error: "El cuerpo de la petición no es JSON válido." }, { status: 400 });
  }

  const { adminClient, user: currentAdmin } = authorization;

  if (body.action === "update_role") {
    if (!body.userId || !isAppRole(body.appRole)) {
      return Response.json({ error: "Usuario o rol inválido." }, { status: 400 });
    }
    if (body.userId === currentAdmin.id && body.appRole !== "admin") {
      return Response.json(
        { error: "No puedes quitarte tu propio rol de administrador desde esta vista." },
        { status: 400 },
      );
    }

    const { data: targetAuthUser, error: targetUserError } = await adminClient.auth.admin.getUserById(body.userId);
    if (targetUserError || !targetAuthUser.user) {
      return Response.json({ error: "La cuenta seleccionada no existe en Supabase Auth." }, { status: 404 });
    }

    const targetIsBootstrap = isEmailBootstrapAdmin(
      targetAuthUser.user.email,
      Boolean(targetAuthUser.user.email_confirmed_at),
    );
    if (targetIsBootstrap && body.appRole !== "admin") {
      return Response.json(
        {
          error:
            "Este correo está configurado en SCHEDULE_ADMIN_EMAILS y siempre conserva rol Administrador.",
        },
        { status: 409 },
      );
    }

    const metadataName =
      typeof targetAuthUser.user.user_metadata?.full_name === "string"
        ? targetAuthUser.user.user_metadata.full_name.trim() || null
        : null;

    const { error: upsertError } = await adminClient.from("user_profiles").upsert(
      {
        user_id: body.userId,
        email: targetAuthUser.user.email?.toLocaleLowerCase("en-US") ?? null,
        full_name: metadataName,
        app_role: body.appRole,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );

    if (upsertError) {
      return Response.json({ error: `No se pudo actualizar el rol: ${upsertError.message}` }, { status: 500 });
    }

    return Response.json({ ok: true });
  }

  if (body.action === "link_employee") {
    if (!body.userId || !body.employeeId) {
      return Response.json({ error: "Selecciona una cuenta y un registro de empleado." }, { status: 400 });
    }

    const { data: targetUser, error: userLookupError } = await adminClient.auth.admin.getUserById(body.userId);
    if (userLookupError || !targetUser.user) {
      return Response.json({ error: "La cuenta seleccionada no existe." }, { status: 404 });
    }

    const { data: employee, error: employeeError } = await adminClient
      .from("employees")
      .select("id, auth_user_id, full_name")
      .eq("id", body.employeeId)
      .maybeSingle();

    if (employeeError) {
      return Response.json({ error: `Error al consultar el empleado: ${employeeError.message}` }, { status: 500 });
    }
    if (!employee) {
      return Response.json({ error: "El registro de empleado no existe." }, { status: 404 });
    }
    if (employee.auth_user_id && employee.auth_user_id !== body.userId) {
      return Response.json(
        { error: `${employee.full_name} ya está vinculado a otra cuenta. Desvincúlalo primero.` },
        { status: 409 },
      );
    }

    // Liberar cualquier vínculo previo que tuviera esta cuenta
    const { error: clearPreviousError } = await adminClient
      .from("employees")
      .update({ auth_user_id: null })
      .eq("auth_user_id", body.userId)
      .neq("id", body.employeeId);

    if (clearPreviousError) {
      return Response.json(
        { error: `No se pudo liberar el vínculo anterior: ${clearPreviousError.message}` },
        { status: 500 },
      );
    }

    const { error: assignError } = await adminClient
      .from("employees")
      .update({ auth_user_id: body.userId })
      .eq("id", body.employeeId);

    if (assignError) {
      return Response.json(
        { error: `No se pudo vincular el empleado: ${assignError.message}` },
        { status: 500 },
      );
    }

    return Response.json({ ok: true });
  }

  if (body.action === "unlink_employee") {
    if (!body.employeeId) {
      return Response.json({ error: "Falta el identificador del empleado a desvincular." }, { status: 400 });
    }

    const { error: unlinkError } = await adminClient
      .from("employees")
      .update({ auth_user_id: null })
      .eq("id", body.employeeId);

    if (unlinkError) {
      return Response.json({ error: `No se pudo desvincular: ${unlinkError.message}` }, { status: 500 });
    }

    return Response.json({ ok: true });
  }

  if (body.action === "update_employee_role") {
    if (!body.employeeId) {
      return Response.json({ error: "Falta el identificador del empleado." }, { status: 400 });
    }
    const cleanRole = typeof body.role === "string" ? body.role.trim() || null : null;

    const { error: updateRoleError } = await adminClient
      .from("employees")
      .update({ role: cleanRole })
      .eq("id", body.employeeId);

    if (updateRoleError) {
      return Response.json(
        { error: `No se pudo actualizar el puesto operativo: ${updateRoleError.message}` },
        { status: 500 },
      );
    }

    return Response.json({ ok: true });
  }

  return Response.json({ error: "Acción administrativa no soportada." }, { status: 400 });
}
