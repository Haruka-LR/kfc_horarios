# Turno — horarios semanales

Aplicación Next.js con acceso por correo y contraseña. Los empleados consultan el horario más reciente de Supabase; el administrador carga un PDF, revisa los datos extraídos y confirma su publicación.

## Ejecutar localmente

```bash
npm install
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000). Las consultas requieren una sesión iniciada. Si todavía no hay una semana publicada, la aplicación mostrará un estado vacío.

## Supabase

1. En Supabase, abre **SQL Editor**, copia [`supabase/schema.sql`](./supabase/schema.sql) y pulsa **Run**. Si ya ejecutaste una versión anterior, vuelve a ejecutarlo para agregar las columnas, permisos del servidor, la función de publicación y la tabla de roles (`user_roles`).
2. En **Authentication → Providers**, habilita Email. En **Authentication → URL Configuration**, configura `http://localhost:3000` y agrega el dominio de Vercel como URL de redirección.
3. En **Storage**, crea o conserva el bucket `schedules` como **privado**.
4. Copia las variables de [`.env.example`](./.env.example) a `.env.local` (o al `.env` local que ya use el proyecto). Obtén la URL y la clave publicable en **Project Settings → API Keys**. La clave secreta de servidor también está en esa sección; nunca la pongas en una variable `NEXT_PUBLIC_`, en el navegador ni en Git.
5. En `SCHEDULE_ADMIN_EMAILS`, escribe el correo verificado de la cuenta que podrá publicar y administrar inicialmente (bootstrap admin). Se pueden separar varios correos con comas. Reinicia `npm run dev` después de cambiar `.env`.
6. Inicia sesión con esa cuenta, pulsa **Cargar horario PDF**, analiza el archivo y revisa la vista previa. Al confirmar, el PDF se sube al bucket privado y los empleados, turnos y descansos se publican en las tablas. Si ya existe la misma sucursal y fecha inicial, la pantalla avisa que se reemplazará.

La carga acepta PDFs de hasta 4 MB, con texto seleccionable, en el formato **Horario por trabajador** con periodo, fechas en columnas y códigos de turno. Si el PDF no coincide o no puede leerse, se muestra un error y no se publican datos. La extracción todavía no incluye OCR.

## Usuarios, roles y permisos

Consulta la guía completa en [`docs/PERMISOS_Y_USUARIOS.md`](./docs/PERMISOS_Y_USUARIOS.md). En resumen:
- Cada cuenta autenticada se sincroniza con `public.user_profiles` (`app_role`: `admin`, `manager`, `employee`) y se vincula `1:1` mediante `employees.auth_user_id` (sin guardar identidad en `localStorage`).
- Usuarios sin vínculo (`unlinked`) solo ven el flujo para reclamar su perfil disponible (`claim_employee_profile`) y no pueden consultar turnos ni horarios hasta vincularse o tener rol administrativo.
- Las cuentas con rol `admin` tienen acceso al panel **Usuarios y roles** para promover roles, vincular/desvincular cuentas y editar puestos operativos.
- El registro solo pide correo y contraseña. Después, la cuenta se vincula eligiendo el nombre registrado en el horario; la búsqueda tolera mayúsculas, acentos, fragmentos, errores leves y palabras en otro orden, y muestra opciones o sugerencias cercanas cuando corresponde.
- Con permiso para ver al equipo, **Directorio de personal** permite buscar por nombre o área y abrir el horario de cualquier persona de la semana seleccionada. El filtro de día muestra colaboradores que trabajan y descansan ese día (con conteo y filtro por estado), y el selector de historial permite consultar semanas anteriores, filtrar por semanas pasadas o volver rápido a la semana actual.
- **Mis cupones** muestra la imagen del beneficio asignado al empleado, junto con su vigencia, fuente y condiciones. Administradores y gerentes pueden asignar un cupón a todos los empleados o a uno específico, y consultar, editar o eliminar el grupo completo; las imágenes se almacenan en el bucket privado `coupon-images` y se entregan mediante URLs firmadas temporales.

## Vercel

En **Project → Settings → Environment Variables**, agrega las variables de [`.env.example`](./.env.example) (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) a los entornos necesarios y vuelve a desplegar. Configura Node.js **22.13 o superior** para PDF.js. No subas `.env` al repositorio.

## Pendiente

- Permitir corregir celdas detectadas antes de confirmar y añadir OCR si llegan PDFs escaneados.
- Probar en producción el correo administrador, la clave secreta del servidor, el bucket privado, el flujo de vinculación y las redirecciones de autenticación.

La clave secreta de servidor nunca debe exponerse al cliente.
