import { resolveAuthenticatedContext } from "@/lib/schedule-admin";

export async function GET(request: Request) {
  const result = await resolveAuthenticatedContext(request);
  if (!result.ok) return result.response;

  const { context } = result;
  const fullName =
    typeof context.user.user_metadata?.full_name === "string"
      ? context.user.user_metadata.full_name.trim() || null
      : null;

  return Response.json({
    user: {
      id: context.user.id,
      email: context.user.email ?? null,
      fullName,
      emailConfirmed: Boolean(context.user.email_confirmed_at),
    },
    appRole: context.appRole,
    effectiveRole: context.effectiveRole,
    isBootstrapAdmin: context.isBootstrapAdmin,
    linkedEmployee: context.linkedEmployee,
    permissions: context.permissions,
    schemaReady: context.schemaReady,
  });
}
