export type AppRole = "admin" | "manager" | "employee";
export type EffectiveAccessRole = AppRole | "unlinked";

export type PermissionKey =
  | "view_own_schedule"
  | "view_team_schedules"
  | "claim_employee_profile"
  | "publish_schedules"
  | "manage_users"
  | "manage_coupons";

export type PermissionMap = Record<PermissionKey, boolean>;

export const ROLE_LABELS: Record<EffectiveAccessRole, string> = {
  admin: "Administrador",
  manager: "Gerente",
  employee: "Empleado",
  unlinked: "Sin vincular",
};

export const ROLE_DESCRIPTIONS: Record<EffectiveAccessRole, string> = {
  admin: "Control total: consulta y publica horarios, administra usuarios, roles y vinculaciones.",
  manager: "Consulta horarios del equipo y publica o reemplaza horarios semanales en PDF.",
  employee: "Consulta su propio horario vinculado y los turnos de sus compañeros en solo lectura.",
  unlinked: "Cuenta sin empleado vinculado: solo puede vincular su perfil disponible o esperar asignación.",
};

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  view_own_schedule: "Ver horario propio",
  view_team_schedules: "Ver horarios de compañeros",
  claim_employee_profile: "Vincular cuenta a empleado libre",
  publish_schedules: "Cargar y publicar horarios PDF",
  manage_users: "Administrar usuarios, roles y vínculos",
  manage_coupons: "Administrar cupones (módulo futuro)",
};

export const PERMISSION_MATRIX: Record<EffectiveAccessRole, PermissionMap> = {
  admin: {
    view_own_schedule: true,
    view_team_schedules: true,
    claim_employee_profile: true,
    publish_schedules: true,
    manage_users: true,
    manage_coupons: true,
  },
  manager: {
    view_own_schedule: true,
    view_team_schedules: true,
    claim_employee_profile: true,
    publish_schedules: true,
    manage_users: false,
    manage_coupons: false,
  },
  employee: {
    view_own_schedule: true,
    view_team_schedules: true,
    claim_employee_profile: false,
    publish_schedules: false,
    manage_users: false,
    manage_coupons: false,
  },
  unlinked: {
    view_own_schedule: false,
    view_team_schedules: false,
    claim_employee_profile: true,
    publish_schedules: false,
    manage_users: false,
    manage_coupons: false,
  },
};

export function isAppRole(value: unknown): value is AppRole {
  return value === "admin" || value === "manager" || value === "employee";
}

export function resolveEffectiveRole(appRole: AppRole, hasLinkedEmployee: boolean): EffectiveAccessRole {
  if (appRole === "admin" || appRole === "manager") {
    return appRole;
  }
  return hasLinkedEmployee ? "employee" : "unlinked";
}

export function getPermissionsForAccess(appRole: AppRole, hasLinkedEmployee: boolean): {
  effectiveRole: EffectiveAccessRole;
  permissions: PermissionMap;
} {
  const effectiveRole = resolveEffectiveRole(appRole, hasLinkedEmployee);
  return {
    effectiveRole,
    permissions: PERMISSION_MATRIX[effectiveRole],
  };
}
