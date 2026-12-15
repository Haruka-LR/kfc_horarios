# Gestión de usuarios, roles y permisos

Este documento describe el modelo de control de acceso (RBAC), la vinculación entre cuentas autenticadas y registros de empleados, las políticas RLS en Supabase y el proceso operativo de alta y administración.

---

## 1. Modelo de identidad (separación de capas)

Para evitar mezclar permisos del sistema con el puesto operativo en tienda ni depender de selección manual en `localStorage`, la identidad se divide en tres entidades:

1. **Cuenta autenticada (`auth.users`)**:
   - Credenciales de acceso (correo y contraseña) administradas por Supabase Auth.
2. **Perfil de acceso (`public.user_profiles`)**:
   - Relación `1:1` con `auth.users(id)` (`user_id` PK).
   - Define `app_role`: `'admin' | 'manager' | 'employee'` (por defecto `'employee'`).
   - Se crea automáticamente vía trigger `on_auth_user_profile_sync` al registrarse, y se sincroniza en el servidor mediante [`GET /api/auth/me`](../app/api/auth/me/route.ts).
3. **Empleado operativo (`public.employees`)**:
   - Representa a cada persona que aparece en los horarios semanales importados del PDF.
   - `auth_user_id` (`uuid unique references auth.users(id) on delete set null`) vincula la cuenta con su registro de empleado.
   - `employees.role` almacena el **puesto operativo** (ej. `Cajero`, `Cocinero`, `Personal`), independiente de `user_profiles.app_role`.

### Rol efectivo en tiempo de ejecución

El rol efectivo (`EffectiveAccessRole` en [`lib/rbac.ts`](../lib/rbac.ts)) se calcula combinando `app_role` y la existencia de `employees.auth_user_id`:

- **`admin`**: `app_role === 'admin'` (o correo confirmado incluido en `SCHEDULE_ADMIN_EMAILS`).
- **`manager`**: `app_role === 'manager'`.
- **`employee`**: `app_role === 'employee'` **y** cuenta vinculada a un registro en `employees`.
- **`unlinked`**: `app_role === 'employee'` **sin** registro en `employees` vinculado (`auth_user_id` no asignado).

---

## 2. Matriz de roles y permisos

La fuente única de verdad en código está en `PERMISSION_MATRIX` dentro de [`lib/rbac.ts`](../lib/rbac.ts).

| Capacidad / Permiso | `admin` | `manager` | `employee` (vinculado) | `unlinked` (sin vincular) |
| --- | :---: | :---: | :---: | :---: |
| **Ver horario propio** (`view_own_schedule`) | Sí *(si está vinculado)* | Sí *(si está vinculado)* | Sí | No |
| **Ver horarios de compañeros** (`view_team_schedules`) | Sí | Sí | Sí *(solo lectura)* | No |
| **Auto-vincular perfil disponible** (`claim_employee_profile`) | Sí *(opcional)* | Sí *(opcional)* | No *(ya vinculado)* | Sí |
| **Cargar y publicar horarios PDF** (`publish_schedules`) | Sí | Sí | No | No |
| **Administrar usuarios, roles y vínculos** (`manage_users`) | Sí | No | No | No |
| **Ver cupones asignados** (`view_coupons`) | Sí | Sí | Sí | No |
| **Administrar cupones** (`manage_coupons`) | Sí | Sí | No | No |

Los empleados solo pueden consultar cupones asociados a su empleado vinculado. Administradores y gerentes pueden consultar todos los cupones asignados y administrar el CRUD completo mediante `/api/coupons`. La escritura directa sigue bloqueada para usuarios autenticados.

---

## 3. Seguridad en Supabase (RLS y RPCs)

Definida en [`supabase/schema.sql`](../supabase/schema.sql) bajo principio de mínimo privilegio:

### Políticas RLS (`SELECT` para `authenticated`)
- `public.schedules`, `public.employees`, `public.shifts`:
  - Solo pueden leerse cuando `public.can_read_schedules()` es `true` (`is_manager_or_admin() OR has_linked_employee()`).
  - Un usuario recién registrado sin empleado vinculado (`unlinked`) **no** puede consultar turnos ni horarios de la sucursal hasta vincular su perfil o recibir un rol superior.
- `public.user_profiles`:
  - Cada usuario solo puede leer su propia fila (`user_id = auth.uid()`), salvo un `admin` (`public.is_admin()`), quien puede leer todas.
- `public.coupons`:
  - Cada empleado vinculado solo puede leer cupones cuyo `employee_id` corresponde a `employees.auth_user_id = auth.uid()`.
  - Administradores y gerentes pueden leer todos los cupones.
- Escrituras directas (`INSERT` / `UPDATE` / `DELETE`):
  - Revocadas para `anon` y `authenticated` en todas las tablas. Toda mutación ocurre vía RPCs `SECURITY DEFINER` controladas o endpoints Next.js validados con `service_role`.

### Modelo de cupones

La tabla `public.coupons` relaciona cada beneficio con `employees.id` y usa `coupon_group_id` para agrupar una asignación global. Administradores y gerentes pueden crear el cupón para todos los empleados o para uno específico; el servidor genera una fila por destinatario con el mismo código, datos e imagen. Editar o eliminar una tarjeta afecta todas las filas del grupo. Las imágenes se guardan en el bucket privado `coupon-images`; `/api/coupons` genera URLs firmadas temporales para que cada usuario autorizado las consulte. El estado visible se calcula en la aplicación:

- `Activo`: dentro del periodo de vigencia y sin uso.
- `Vencido`: terminó `valid_until`.
- `Próximamente`: comienza después de `valid_from`.

### RPCs seguras para auto-vinculación
1. `public.list_unclaimed_employees()`:
   - Disponible solo para `authenticated`.
   - Devuelve únicamente `id`, `full_name` y `role` de empleados donde `auth_user_id is null` (sin exponer turnos).
2. `public.claim_employee_profile(p_employee_id uuid)`:
   - Disponible solo para `authenticated`.
   - Valida que el usuario no tenga ya otro empleado vinculado (`auth_user_id = auth.uid()`).
   - Actualiza atómicamente `auth_user_id = auth.uid()` solo si `auth_user_id is null`.
   - Si ya estaba reclamado por otra cuenta, rechaza la operación con error explícito.

### Preservación de vínculos al cargar nuevos PDFs
- La función `public.publish_schedule(...)` busca empleados existentes por `lower(full_name)` y reutiliza su `id`, manteniendo intacto `employees.auth_user_id` semana tras semana.

---

## 4. Proceso de alta y administración

### A. Primer administrador (bootstrap)
1. Ejecuta [`supabase/schema.sql`](../supabase/schema.sql) en **Supabase → SQL Editor**.
2. Configura `SCHEDULE_ADMIN_EMAILS` en `.env.local` (y en Vercel) con el correo verificado del administrador principal (puedes separar varios con coma).
3. Al iniciar sesión con esa cuenta confirmada, `resolveAuthenticatedContext` en [`lib/schedule-admin.ts`](../lib/schedule-admin.ts) asegura automáticamente su fila en `public.user_profiles` con `app_role = 'admin'`.

### B. Alta de un empleado nuevo
1. El administrador publica el horario semanal (PDF) para que los nombres queden registrados en `public.employees` (si aún no existían).
2. El empleado entra a la app, abre **Crear cuenta**, captura su nombre completo (idealmente como aparece en el horario), correo y contraseña.
3. Confirma su correo electrónico (si Supabase Auth lo requiere) e inicia sesión.
4. Mientras su cuenta esté **Sin vincular**:
   - La interfaz muestra la tarjeta **Vincula tu perfil de empleado** con coincidencia sugerida si su nombre coincide, o un selector con los perfiles disponibles (`auth_user_id is null`).
   - Al confirmar, se ejecuta `claim_employee_profile` y la app muestra inmediatamente su agenda semanal y la del equipo, sin depender de `localStorage`.

### C. Administración de usuarios, roles y desvinculación (solo `admin`)
Desde la sección **Usuarios y roles** en la barra lateral (o pestaña **Admin** en móvil), respaldada por [`/api/admin/users`](../app/api/admin/users/route.ts):

1. **Promover o degradar roles**:
   - Cambia el selector **Rol en app** entre `Empleado`, `Gerente` y `Administrador`.
   - Por seguridad, un administrador no puede quitarse su propio rol ni degradar correos listados en `SCHEDULE_ADMIN_EMAILS`.
2. **Vincular manualmente una cuenta**:
   - Útil cuando el nombre de registro no coincide con el PDF o cuando el empleado necesita asistencia.
3. **Desvincular una cuenta**:
   - Si alguien reclamó por error el perfil de otro compañero o cambió de cuenta, el administrador pulsa **Desvincular** para dejar `auth_user_id = null` y permitir una nueva vinculación correcta.
   - Los empleados no pueden desvincularse ni cambiar de persona por sí mismos desde el navegador para evitar suplantación de identidad.
4. **Editar puesto operativo (`employees.role`)**:
   - En la tabla **Personal operativo**, el administrador puede actualizar el puesto visible en los horarios (ej. `Cajero`, `Cocinero`, `Líder de turno`).
