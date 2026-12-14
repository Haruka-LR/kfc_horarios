# Confirmación de correo y URLs de redirección

Esta guía explica cómo evitar que el correo de confirmación de Supabase Auth redirija a `localhost` cuando un usuario se registra desde una computadora y abre el enlace de confirmación desde su teléfono.

---

## 1. Resolución de la URL de redirección en el código

[`lib/site-url.ts`](../lib/site-url.ts) construye `emailRedirectTo` con la siguiente prioridad:

1. **`NEXT_PUBLIC_SITE_URL`**: URL pública explícita para el entorno actual (recomendada en producción y en pruebas con teléfono).
2. **`NEXT_PUBLIC_VERCEL_URL`**: URL automática de despliegue en Vercel (normalizada a `https://...`).
3. **`window.location.origin`**: último respaldo en navegador.

En [`app/page.tsx`](../app/page.tsx), `signUp` y `auth.resend` envían siempre `emailRedirectTo: getAuthEmailRedirectUrl()`.

> **Nota sobre flujo entre dispositivos (PC → Teléfono):** El cliente Supabase ([`lib/supabase.ts`](../lib/supabase.ts)) mantiene `flowType: "implicit"` por defecto (`@supabase/supabase-js`). Esto evita el error de `code_verifier` ausente cuando el usuario inicia el registro en la computadora y abre el enlace de confirmación en otro dispositivo.

---

## 2. Variables de entorno por entorno

### Desarrollo local (solo en la misma computadora)
En `.env.local`:
```env
NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

### Desarrollo probando confirmación desde un teléfono
Para que el teléfono pueda abrir el enlace del correo sin caer en `localhost`:
- **Opción A (túnel HTTPS, recomendada)**: usa un túnel (ej. Cloudflare Tunnel / ngrok) apuntando al puerto `3000` y coloca esa URL pública:
  ```env
  NEXT_PUBLIC_SITE_URL=https://tu-subdominio.ngrok-free.app
  ```
- **Opción B (red Wi-Fi local)**: inicia Next.js escuchando en la red local (`npx next dev -H 0.0.0.0`) y usa la IP local de tu computadora:
  ```env
  NEXT_PUBLIC_SITE_URL=http://192.168.1.50:3000
  ```
Reinicia `npm run dev` después de cambiar `.env.local`.

### Producción (Vercel)
En **Vercel → Project → Settings → Environment Variables**, define para **Production** (y **Preview** si aplica):
```env
NEXT_PUBLIC_SITE_URL=https://tu-app.vercel.app
```
Si usas dominio propio, coloca el dominio canónico (`https://horarios.tudominio.com`).

---

## 3. Configuración en Supabase Auth

En **Supabase Dashboard → Authentication → URL Configuration**:

1. **Site URL**:
   - Configúrala con tu URL pública de producción: `https://tu-app.vercel.app` (no la dejes en `http://localhost:3000` en producción, porque Supabase usa `Site URL` como respaldo si una `Redirect URL` no está permitida).
2. **Redirect URLs**:
   Agrega todas las rutas permitidas por entorno:
   - Producción:
     - `https://tu-app.vercel.app`
     - `https://tu-app.vercel.app/**`
   - Previews de Vercel (opcional si usas previews):
     - `https://*-tu-scope.vercel.app/**`
   - Desarrollo local:
     - `http://localhost:3000`
     - `http://localhost:3000/**`
   - Pruebas con teléfono en dev (según la opción elegida):
     - `https://*.ngrok-free.app/**` o `http://192.168.1.50:3000/**`

> Si una URL pasada en `emailRedirectTo` **no** coincide con la lista de **Redirect URLs**, Supabase la ignora silenciosamente y redirige a la **Site URL**.

---

## 4. Estados manejados en la UI

En [`app/page.tsx`](../app/page.tsx) se cubren los siguientes estados:
- **Correo enviado**: confirma el correo destino, recuerda revisar spam, advierte si el entorno actual sigue apuntando a `localhost` y ofrece el botón **Reenviar confirmación** (con espera de 45 s).
- **Enlace inválido o expirado (`error` / `otp_expired`)**: al volver desde un enlace caduco o ya usado, muestra alerta clara en español, limpia los parámetros de la URL y abre el formulario para reenviar el correo.
- **Correo aún no confirmado al iniciar sesión**: detecta `"Email not confirmed"` y habilita el reenvío directo con ese mismo correo.
- **Confirmación exitosa**: muestra un banner de confirmación activa al regresar del enlace (`type=signup`, `code` o `token_hash`).

---

## 5. Checklist para validar el flujo completo y evitar regresiones

1. Verifica que `NEXT_PUBLIC_SITE_URL` en `.env.local` (o Vercel) **no** sea `localhost` cuando pruebes desde teléfono.
2. Verifica que esa misma URL esté registrada en **Supabase → Authentication → URL Configuration → Redirect URLs**.
3. Registra una cuenta nueva desde la **PC**.
4. Abre el correo de confirmación en el **teléfono** y pulsa el enlace:
   - Debe abrir la URL pública configurada (nunca `localhost`).
   - Debe confirmar la cuenta sin errores y mostrar la pantalla principal / flujo de vinculación.
5. Inicia sesión por primera vez desde la **PC** (o continúa en el teléfono) y verifica el acceso según rol/vínculo.
