"use client";

import { useState } from "react";
import {
  PERMISSION_LABELS,
  PERMISSION_MATRIX,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type AppRole,
  type EffectiveAccessRole,
  type PermissionKey,
  type PermissionMap,
} from "@/lib/rbac";

export type UnclaimedEmployee = {
  id: string;
  full_name: string;
  role: string | null;
};

export type LinkedEmployee = {
  id: string;
  fullName: string;
  role: string | null;
};

export type AccessContextData = {
  user: {
    id: string;
    email: string | null;
    fullName: string | null;
    emailConfirmed: boolean;
  };
  appRole: AppRole;
  effectiveRole: EffectiveAccessRole;
  isBootstrapAdmin: boolean;
  linkedEmployee: LinkedEmployee | null;
  permissions: PermissionMap;
  schemaReady: boolean;
};

export type AdminUserRecord = {
  userId: string;
  email: string | null;
  fullName: string | null;
  emailConfirmed: boolean;
  appRole: AppRole;
  effectiveRole: EffectiveAccessRole;
  isBootstrapAdmin: boolean;
  linkedEmployee: LinkedEmployee | null;
  createdAt: string;
};

export type AdminEmployeeRecord = {
  id: string;
  fullName: string;
  role: string | null;
  authUserId: string | null;
};

function normalizeText(value: string) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es");
}

export function RoleBadge({ role }: { role: EffectiveAccessRole }) {
  return <span className={`role-badge role-${role}`}>{ROLE_LABELS[role]}</span>;
}

export function ClaimEmployeePanel({
  userEmail,
  userFullName,
  effectiveRole,
  unclaimedEmployees,
  loading,
  busy,
  error,
  compact = false,
  onClaim,
}: {
  userEmail: string | null;
  userFullName: string | null;
  effectiveRole: EffectiveAccessRole;
  unclaimedEmployees: UnclaimedEmployee[];
  loading: boolean;
  busy: boolean;
  error: string;
  compact?: boolean;
  onClaim: (employeeId: string) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const normalizedUserName = userFullName ? normalizeText(userFullName) : "";
  const suggestedEmployee = normalizedUserName
    ? unclaimedEmployees.find((item) => normalizeText(item.full_name) === normalizedUserName) ?? null
    : null;

  const filtered = unclaimedEmployees.filter((item) =>
    normalizeText(`${item.full_name} ${item.role ?? ""}`).includes(normalizeText(search)),
  );

  const effectiveSelectedId =
    selectedId && filtered.some((item) => item.id === selectedId)
      ? selectedId
      : suggestedEmployee?.id ?? filtered[0]?.id ?? "";

  return (
    <section className={compact ? "claim-inline-box" : "claim-card"}>
      <div className="claim-header">
        <div>
          <div className="claim-badges">
            <RoleBadge role={effectiveRole} />
            <span className="claim-status-pill">Sin empleado vinculado</span>
          </div>
          <h2>{compact ? "Vincula tu cuenta a un empleado (opcional)" : "Vincula tu perfil de empleado"}</h2>
          <p>
            {compact
              ? "Como administrador o gerente puedes ver todo el equipo. Si también tienes turnos en el PDF, vincula tu registro aquí."
              : `Tu cuenta (${userEmail ?? "sin correo"}) todavía no está asociada a un registro de personal. Selecciona tu nombre para desbloquear tu horario y el del equipo.`}
          </p>
        </div>
      </div>

      {suggestedEmployee && (
        <div className="claim-suggestion">
          <div>
            <strong>Coincidencia encontrada: {suggestedEmployee.full_name}</strong>
            <span>
              {suggestedEmployee.role ?? "Personal"} · Coincide con el nombre de tu cuenta
            </span>
          </div>
          <button
            type="button"
            className="primary-button"
            disabled={busy || loading}
            onClick={() => void onClaim(suggestedEmployee.id)}
          >
            {busy ? "Vinculando…" : "Vincular este perfil"}
          </button>
        </div>
      )}

      {loading ? (
        <p className="no-schedule-message">Cargando perfiles disponibles desde Supabase…</p>
      ) : unclaimedEmployees.length === 0 ? (
        <p className="no-schedule-message">
          No hay perfiles de empleado libres para reclamar en este momento. Si tu nombre ya aparece en el horario pero está ocupado o aún no se ha publicado esta semana, pide al administrador de sucursal que vincule tu cuenta.
        </p>
      ) : (
        <div className="claim-selector">
          <label className="claim-field">
            <span>Buscar tu nombre en el horario</span>
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Ej. María López..."
              disabled={busy}
            />
          </label>

          <label className="claim-field">
            <span>Perfil disponible ({filtered.length})</span>
            <select
              value={effectiveSelectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              disabled={busy || filtered.length === 0}
            >
              {filtered.length === 0 ? (
                <option value="">Sin coincidencias</option>
              ) : (
                filtered.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.full_name} ({item.role ?? "Personal"})
                  </option>
                ))
              )}
            </select>
          </label>

          <button
            type="button"
            className="primary-button"
            disabled={busy || !effectiveSelectedId}
            onClick={() => effectiveSelectedId && void onClaim(effectiveSelectedId)}
          >
            {busy ? "Vinculando…" : "Vincular mi cuenta"}
          </button>
        </div>
      )}

      {error && (
        <p className="auth-feedback auth-feedback-error claim-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

export function PermissionMatrixSection({
  activeRole,
  accessContext,
}: {
  activeRole: EffectiveAccessRole;
  accessContext: AccessContextData;
}) {
  const roles: EffectiveAccessRole[] = ["admin", "manager", "employee", "unlinked"];
  const permissionKeys = Object.keys(PERMISSION_LABELS) as PermissionKey[];

  return (
    <section className="permissions-page">
      <div className="my-schedule-card">
        <div className="personal-card-heading">
          <div>
            <div className="claim-badges">
              <RoleBadge role={activeRole} />
              {accessContext.isBootstrapAdmin && (
                <span className="claim-status-pill">Admin configurado por entorno</span>
              )}
            </div>
            <h2>Tu perfil y permisos activos</h2>
            <p>{ROLE_DESCRIPTIONS[activeRole]}</p>
          </div>
        </div>

        <div className="profile-summary-grid">
          <div className="profile-summary-item">
            <span>Cuenta</span>
            <strong>{accessContext.user.email ?? "Sin correo"}</strong>
          </div>
          <div className="profile-summary-item">
            <span>Rol base en BD</span>
            <strong>{ROLE_LABELS[accessContext.appRole]}</strong>
          </div>
          <div className="profile-summary-item">
            <span>Empleado vinculado</span>
            <strong>
              {accessContext.linkedEmployee
                ? `${accessContext.linkedEmployee.fullName} (${accessContext.linkedEmployee.role ?? "Personal"})`
                : "Sin empleado vinculado"}
            </strong>
          </div>
        </div>
      </div>

      <div className="schedule-card">
        <div className="schedule-heading">
          <div>
            <h2>Matriz de roles y permisos</h2>
            <p>Control aplicado en interfaz, API de servidor y políticas RLS en Supabase.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="schedule-table matrix-table">
            <thead>
              <tr>
                <th className="person-column">PERMISO / CAPACIDAD</th>
                {roles.map((role) => (
                  <th key={role} className={role === activeRole ? "matrix-active-col" : ""}>
                    {ROLE_LABELS[role]}
                    {role === activeRole && <span>Tu rol</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {permissionKeys.map((permission) => (
                <tr key={permission}>
                  <td className="matrix-permission-cell">{PERMISSION_LABELS[permission]}</td>
                  {roles.map((role) => {
                    const allowed = PERMISSION_MATRIX[role][permission];
                    return (
                      <td key={`${permission}-${role}`}>
                        <span className={`shift-pill ${allowed ? "" : "day-off"}`}>
                          {allowed ? "Permitido" : "Denegado"}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export function AdminUsersPanel({
  currentUserId,
  users,
  employees,
  loading,
  error,
  notice,
  onRefresh,
  onAction,
}: {
  currentUserId: string;
  users: AdminUserRecord[];
  employees: AdminEmployeeRecord[];
  loading: boolean;
  error: string;
  notice: string;
  onRefresh: () => void;
  onAction: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [busyKey, setBusyKey] = useState("");
  const [linkDrafts, setLinkDrafts] = useState<Record<string, string>>({});
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string>>({});

  const unclaimedEmployees = employees.filter((employee) => !employee.authUserId);
  const linkedCount = users.filter((user) => Boolean(user.linkedEmployee)).length;
  const unlinkedUsersCount = users.length - linkedCount;

  async function runAction(key: string, payload: Record<string, unknown>) {
    setBusyKey(key);
    try {
      await onAction(payload);
    } finally {
      setBusyKey("");
    }
  }

  return (
    <section className="admin-panel-section">
      <div className="summary-grid" aria-label="Resumen de usuarios">
        <article className="summary-card">
          <div className="summary-top">
            <span className="summary-label">CUENTAS AUTH</span>
          </div>
          <strong className="summary-value">{users.length}</strong>
          <span className="summary-note">Usuarios registrados</span>
        </article>
        <article className="summary-card">
          <div className="summary-top">
            <span className="summary-label">VINCULADAS</span>
          </div>
          <strong className="summary-value">{linkedCount}</strong>
          <span className="summary-note">Con registro en employees</span>
        </article>
        <article className="summary-card">
          <div className="summary-top">
            <span className="summary-label">SIN VINCULAR</span>
          </div>
          <strong className="summary-value">{unlinkedUsersCount}</strong>
          <span className="summary-note">Pendientes de perfil</span>
        </article>
        <article className="summary-card">
          <div className="summary-top">
            <span className="summary-label">PERFILES LIBRES</span>
          </div>
          <strong className="summary-value">{unclaimedEmployees.length}</strong>
          <span className="summary-note">Empleados sin cuenta</span>
        </article>
      </div>

      {error && (
        <p className="auth-feedback auth-feedback-error admin-feedback" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="auth-feedback auth-feedback-success admin-feedback" role="status">
          {notice}
        </p>
      )}

      <div className="schedule-card admin-card-block">
        <div className="schedule-heading">
          <div>
            <h2>Cuentas, roles y vinculación</h2>
            <p>Asigna el rol de acceso y vincula cada cuenta con su registro de empleado.</p>
          </div>
          <button type="button" className="cancel-button" disabled={loading} onClick={onRefresh}>
            {loading ? "Actualizando…" : "Actualizar lista"}
          </button>
        </div>

        <div className="table-scroll">
          <table className="schedule-table admin-table">
            <thead>
              <tr>
                <th className="person-column">CUENTA</th>
                <th>ESTADO</th>
                <th>ROL EN APP</th>
                <th>EMPLEADO VINCULADO</th>
                <th>VINCULAR / ACCIONES</th>
              </tr>
            </thead>
            <tbody>
              {loading && users.length === 0 && (
                <tr>
                  <td className="empty-row" colSpan={5}>
                    Cargando usuarios desde Supabase…
                  </td>
                </tr>
              )}
              {!loading &&
                users.map((user) => {
                  const isSelf = user.userId === currentUserId;
                  const roleLocked = isSelf || user.isBootstrapAdmin;
                  const selectedLinkId =
                    linkDrafts[user.userId] ?? user.linkedEmployee?.id ?? unclaimedEmployees[0]?.id ?? "";
                  const availableOptions = employees.filter(
                    (employee) => !employee.authUserId || employee.id === user.linkedEmployee?.id,
                  );

                  return (
                    <tr key={user.userId}>
                      <td className="admin-user-cell">
                        <strong>{user.fullName ?? user.email ?? "Sin nombre"}</strong>
                        <span>
                          {user.email ?? "Sin correo"} ·{" "}
                          {user.emailConfirmed ? "Correo confirmado" : "Pendiente de confirmar"}
                        </span>
                      </td>
                      <td>
                        <RoleBadge role={user.effectiveRole} />
                      </td>
                      <td>
                        <select
                          aria-label={`Rol para ${user.email ?? user.userId}`}
                          className="admin-select"
                          value={user.appRole}
                          disabled={roleLocked || busyKey === `role-${user.userId}`}
                          onChange={(event) =>
                            void runAction(`role-${user.userId}`, {
                              action: "update_role",
                              userId: user.userId,
                              appRole: event.target.value,
                            })
                          }
                        >
                          <option value="employee">Empleado</option>
                          <option value="manager">Gerente</option>
                          <option value="admin">Administrador</option>
                        </select>
                        {user.isBootstrapAdmin && <small className="admin-inline-note">Por .env</small>}
                      </td>
                      <td>
                        {user.linkedEmployee ? (
                          <div className="admin-linked-summary">
                            <strong>{user.linkedEmployee.fullName}</strong>
                            <span>{user.linkedEmployee.role ?? "Personal"}</span>
                          </div>
                        ) : (
                          <span className="admin-muted">Sin vincular</span>
                        )}
                      </td>
                      <td>
                        <div className="admin-actions-cell">
                          {availableOptions.length > 0 && (
                            <>
                              <select
                                aria-label={`Seleccionar empleado para ${user.email ?? user.userId}`}
                                className="admin-select"
                                value={selectedLinkId}
                                disabled={busyKey === `link-${user.userId}`}
                                onChange={(event) =>
                                  setLinkDrafts((prev) => ({
                                    ...prev,
                                    [user.userId]: event.target.value,
                                  }))
                                }
                              >
                                {availableOptions.map((employee) => (
                                  <option key={employee.id} value={employee.id}>
                                    {employee.fullName}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="cancel-button"
                                disabled={
                                  !selectedLinkId ||
                                  selectedLinkId === user.linkedEmployee?.id ||
                                  busyKey === `link-${user.userId}`
                                }
                                onClick={() =>
                                  void runAction(`link-${user.userId}`, {
                                    action: "link_employee",
                                    userId: user.userId,
                                    employeeId: selectedLinkId,
                                  })
                                }
                              >
                                Vincular
                              </button>
                            </>
                          )}
                          {user.linkedEmployee && (
                            <button
                              type="button"
                              className="change-person-button"
                              disabled={busyKey === `unlink-${user.linkedEmployee.id}`}
                              onClick={() =>
                                user.linkedEmployee &&
                                void runAction(`unlink-${user.linkedEmployee.id}`, {
                                  action: "unlink_employee",
                                  employeeId: user.linkedEmployee.id,
                                })
                              }
                            >
                              Desvincular
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="schedule-card admin-card-block">
        <div className="schedule-heading">
          <div>
            <h2>Personal operativo (employees)</h2>
            <p>Edita el puesto operativo mostrado en los horarios o libera vínculos existentes.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="schedule-table admin-table">
            <thead>
              <tr>
                <th className="person-column">NOMBRE EN HORARIO</th>
                <th>PUESTO OPERATIVO</th>
                <th>CUENTA VINCULADA</th>
                <th>ACCIÓN</th>
              </tr>
            </thead>
            <tbody>
              {employees.length === 0 ? (
                <tr>
                  <td className="empty-row" colSpan={4}>
                    Aún no hay personal registrado. Publica un horario PDF para poblar la lista.
                  </td>
                </tr>
              ) : (
                employees.map((employee) => {
                  const linkedUser = employee.authUserId
                    ? users.find((user) => user.userId === employee.authUserId)
                    : null;
                  const draftRole = roleDrafts[employee.id] ?? employee.role ?? "";

                  return (
                    <tr key={employee.id}>
                      <td className="admin-user-cell">
                        <strong>{employee.fullName}</strong>
                      </td>
                      <td>
                        <div className="admin-role-edit">
                          <input
                            type="text"
                            className="admin-input"
                            value={draftRole}
                            placeholder="Ej. Cajero, Cocinero"
                            aria-label={`Puesto operativo de ${employee.fullName}`}
                            onChange={(event) =>
                              setRoleDrafts((prev) => ({
                                ...prev,
                                [employee.id]: event.target.value,
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="cancel-button"
                            disabled={
                              draftRole === (employee.role ?? "") ||
                              busyKey === `emp-role-${employee.id}`
                            }
                            onClick={() =>
                              void runAction(`emp-role-${employee.id}`, {
                                action: "update_employee_role",
                                employeeId: employee.id,
                                role: draftRole,
                              })
                            }
                          >
                            Guardar
                          </button>
                        </div>
                      </td>
                      <td>
                        {linkedUser ? (
                          <span className="admin-linked-email">{linkedUser.email ?? linkedUser.userId}</span>
                        ) : (
                          <span className="admin-muted">Sin cuenta</span>
                        )}
                      </td>
                      <td>
                        {employee.authUserId ? (
                          <button
                            type="button"
                            className="change-person-button"
                            disabled={busyKey === `emp-unlink-${employee.id}`}
                            onClick={() =>
                              void runAction(`emp-unlink-${employee.id}`, {
                                action: "unlink_employee",
                                employeeId: employee.id,
                              })
                            }
                          >
                            Desvincular
                          </button>
                        ) : (
                          <span className="admin-muted">Disponible</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
