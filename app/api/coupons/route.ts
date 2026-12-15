import { randomUUID } from "node:crypto";
import { authorizeCouponManager, resolveAuthenticatedContext } from "@/lib/schedule-admin";

const MAX_COUPON_IMAGE_BYTES = 5 * 1024 * 1024;
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

type CouponFields = {
  assignment: "all" | "employee";
  employeeId: string | null;
  code: string;
  title: string;
  description: string | null;
  conditions: string | null;
  source: string;
  validFrom: string;
  validUntil: string;
  usedAt: string | null;
};

function getText(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T12:00:00Z`);
  return !Number.isNaN(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

function parseCouponFields(formData: FormData): { fields?: CouponFields; error?: string } {
  const assignment = getText(formData, "assignment");
  const employeeId = getText(formData, "employeeId") || null;
  const code = getText(formData, "code").toLocaleUpperCase("es-MX").replace(/\s+/g, "-");
  const title = getText(formData, "title");
  const validFrom = getText(formData, "validFrom");
  const validUntil = getText(formData, "validUntil");
  const usedAtInput = getText(formData, "usedAt");

  if (!title || !validFrom || !validUntil) {
    return { error: "Título y vigencia son obligatorios." };
  }
  if (assignment !== "all" && assignment !== "employee") {
    return { error: "Selecciona a quién se asignará el cupón." };
  }
  if (assignment === "employee" && !employeeId) {
    return { error: "Selecciona el empleado destinatario." };
  }
  if (code && !/^[-A-Z0-9_]{3,40}$/.test(code)) {
    return { error: "El código debe tener entre 3 y 40 caracteres alfanuméricos, guiones o guiones bajos." };
  }
  if (!isIsoDate(validFrom) || !isIsoDate(validUntil)) {
    return { error: "Las fechas de vigencia no son válidas." };
  }
  if (validUntil < validFrom) {
    return { error: "La fecha final debe ser posterior o igual a la fecha inicial." };
  }

  if (usedAtInput && Number.isNaN(Date.parse(usedAtInput))) {
    return { error: "La fecha de uso no es válida." };
  }
  const usedAt = usedAtInput ? new Date(usedAtInput).toISOString() : null;

  return {
    fields: {
      assignment,
      employeeId,
      code,
      title,
      description: getText(formData, "description") || null,
      conditions: getText(formData, "conditions") || null,
      source: getText(formData, "source") || "Asignación interna",
      validFrom,
      validUntil,
      usedAt,
    },
  };
}

function getImageFile(formData: FormData) {
  const value = formData.get("image");
  return value instanceof File && value.size > 0 ? value : null;
}

function validateImage(file: File | null, required: boolean) {
  if (!file) return required ? "Agrega una imagen para el cupón." : null;
  if (!allowedImageTypes.has(file.type)) {
    return "La imagen debe estar en formato JPG, PNG o WebP.";
  }
  if (file.size > MAX_COUPON_IMAGE_BYTES) {
    return "La imagen no puede pesar más de 5 MB.";
  }
  return null;
}

function getImageExtension(file: File) {
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  return "jpg";
}

function serializeCoupon(
  coupon: Record<string, unknown>,
  imageUrl: string | null,
  groupCount: number,
) {
  return {
    id: coupon.id,
    groupId: coupon.coupon_group_id,
    groupCount,
    employeeId: coupon.employee_id,
    code: coupon.code,
    title: coupon.title,
    description: coupon.description,
    conditions: coupon.conditions,
    source: coupon.source,
    validFrom: coupon.valid_from,
    validUntil: coupon.valid_until,
    imagePath: coupon.image_path,
    imageUrl,
    createdAt: coupon.created_at,
  };
}

export async function GET(request: Request) {
  const result = await resolveAuthenticatedContext(request);
  if (!result.ok) return result.response;
  const { context } = result;

  if (!context.permissions.view_coupons) {
    return Response.json({ error: "Tu cuenta no tiene permiso para consultar cupones." }, { status: 403 });
  }
  if (!context.schemaReady) {
    return Response.json({ error: "Ejecuta la actualización de supabase/schema.sql para habilitar cupones." }, { status: 409 });
  }

  let query = context.adminClient
    .from("coupons")
    .select("id, coupon_group_id, employee_id, code, title, description, conditions, source, valid_from, valid_until, used_at, image_path, created_at")
    .order("valid_until", { ascending: true })
    .order("created_at", { ascending: false });

  if (context.effectiveRole === "employee") {
    if (!context.linkedEmployee) return Response.json({ coupons: [] });
    query = query.eq("employee_id", context.linkedEmployee.id);
  }

  const { data, error } = await query;
  if (error) {
    return Response.json({ error: `No se pudieron consultar los cupones: ${error.message}` }, { status: 500 });
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const groupCounts = new Map<string, number>();
  for (const coupon of rows) {
    const groupId = String(coupon.coupon_group_id);
    groupCounts.set(groupId, (groupCounts.get(groupId) ?? 0) + 1);
  }
  const displayRows =
    context.effectiveRole === "employee"
      ? rows
      : rows.filter((coupon, index) =>
          rows.findIndex((candidate) =>
            candidate.coupon_group_id === coupon.coupon_group_id,
          ) === index,
        );
  const imagePaths = rows
    .map((coupon) => coupon.image_path)
    .filter((path): path is string => typeof path === "string" && path.length > 0);
  const signedUrls = imagePaths.length > 0
    ? await context.adminClient.storage.from("coupon-images").createSignedUrls(imagePaths, 60 * 60)
    : { data: [], error: null };
  if (signedUrls.error) {
    return Response.json({ error: `No se pudieron preparar las imágenes: ${signedUrls.error.message}` }, { status: 500 });
  }

  const urlByPath = new Map(
    (signedUrls.data ?? []).map((item) => [item.path, item.signedUrl]),
  );
  return Response.json({
    coupons: displayRows.map((coupon) =>
      serializeCoupon(
        coupon,
        typeof coupon.image_path === "string" ? urlByPath.get(coupon.image_path) ?? null : null,
        groupCounts.get(String(coupon.coupon_group_id)) ?? 1,
      ),
    ),
  });
}

export async function POST(request: Request) {
  const authorization = await authorizeCouponManager(request);
  if (!authorization.authorized) return authorization.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "No se pudo leer el formulario del cupón." }, { status: 400 });
  }

  const parsed = parseCouponFields(formData);
  if (!parsed.fields) return Response.json({ error: parsed.error }, { status: 400 });
  const image = getImageFile(formData);
  const imageError = validateImage(image, true);
  if (imageError) return Response.json({ error: imageError }, { status: 400 });

  const { adminClient, user } = authorization;
  let employeeQuery = adminClient.from("employees").select("id");
  if (parsed.fields.assignment === "employee") {
    employeeQuery = employeeQuery.eq("id", parsed.fields.employeeId);
  }
  const { data: employees, error: employeeError } = await employeeQuery.order("full_name");
  if (employeeError) {
    return Response.json({ error: `No se pudo validar el empleado: ${employeeError.message}` }, { status: 500 });
  }
  if (!employees || employees.length === 0) {
    return Response.json({ error: "No hay empleados disponibles para asignar." }, { status: 404 });
  }

  const couponGroupId = randomUUID();
  const internalCode = parsed.fields.code || `CUP-${couponGroupId.slice(0, 8).toUpperCase()}`;
  const imagePath = `groups/${couponGroupId}.${getImageExtension(image!)}`;
  const { error: uploadError } = await adminClient.storage
    .from("coupon-images")
    .upload(imagePath, Buffer.from(await image!.arrayBuffer()), {
      contentType: image!.type,
      upsert: false,
    });
  if (uploadError) {
    return Response.json({ error: `No se pudo subir la imagen: ${uploadError.message}` }, { status: 502 });
  }

  const { error: insertError } = await adminClient.from("coupons").insert(
    employees.map((employee) => ({
      coupon_group_id: couponGroupId,
      employee_id: employee.id,
      code: internalCode,
      title: parsed.fields!.title,
      description: parsed.fields!.description,
      conditions: parsed.fields!.conditions,
      source: parsed.fields!.source,
      valid_from: parsed.fields!.validFrom,
      valid_until: parsed.fields!.validUntil,
      used_at: parsed.fields!.usedAt,
      image_path: imagePath,
      assigned_by: user.id,
    })),
  );
  if (insertError) {
    await adminClient.storage.from("coupon-images").remove([imagePath]);
    return Response.json({ error: `No se pudo guardar el cupón: ${insertError.message}` }, { status: 500 });
  }

  return Response.json({ ok: true, couponGroupId, assignedCount: employees.length });
}

export async function PATCH(request: Request) {
  const authorization = await authorizeCouponManager(request);
  if (!authorization.authorized) return authorization.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "No se pudo leer el formulario del cupón." }, { status: 400 });
  }

  const couponId = getText(formData, "couponId");
  if (!couponId) return Response.json({ error: "Falta el identificador del cupón." }, { status: 400 });
  const parsed = parseCouponFields(formData);
  if (!parsed.fields) return Response.json({ error: parsed.error }, { status: 400 });
  const image = getImageFile(formData);
  const imageError = validateImage(image, false);
  if (imageError) return Response.json({ error: imageError }, { status: 400 });

  const { adminClient } = authorization;
  const { data: existing, error: existingError } = await adminClient
    .from("coupons")
    .select("id, coupon_group_id, employee_id, image_path")
    .eq("id", couponId)
    .maybeSingle();
  if (existingError) {
    return Response.json({ error: `No se pudo consultar el cupón: ${existingError.message}` }, { status: 500 });
  }
  if (!existing) return Response.json({ error: "El cupón no existe." }, { status: 404 });

  const { data: groupRows, error: groupError } = await adminClient
    .from("coupons")
    .select("id")
    .eq("coupon_group_id", existing.coupon_group_id);
  if (groupError) {
    return Response.json({ error: `No se pudo consultar el grupo del cupón: ${groupError.message}` }, { status: 500 });
  }

  let nextImagePath = existing.image_path as string | null;
  if (image) {
    const candidatePath = `groups/${existing.coupon_group_id}.${getImageExtension(image)}`;
    const { error: uploadError } = await adminClient.storage
      .from("coupon-images")
      .upload(candidatePath, Buffer.from(await image.arrayBuffer()), {
        contentType: image.type,
        upsert: true,
      });
    if (uploadError) {
      return Response.json({ error: `No se pudo actualizar la imagen: ${uploadError.message}` }, { status: 502 });
    }
    nextImagePath = candidatePath;
  }

  const { error: updateError } = await adminClient
    .from("coupons")
    .update({
      ...(parsed.fields.code ? { code: parsed.fields.code } : {}),
      title: parsed.fields.title,
      description: parsed.fields.description,
      conditions: parsed.fields.conditions,
      source: parsed.fields.source,
      valid_from: parsed.fields.validFrom,
      valid_until: parsed.fields.validUntil,
      used_at: parsed.fields.usedAt,
      image_path: nextImagePath,
      updated_at: new Date().toISOString(),
    })
    .eq("coupon_group_id", existing.coupon_group_id);

  if (updateError) {
    if (image && nextImagePath && nextImagePath !== existing.image_path) {
      await adminClient.storage.from("coupon-images").remove([nextImagePath]);
    }
    return Response.json({ error: `No se pudo actualizar el cupón: ${updateError.message}` }, { status: 500 });
  }

  if (image && existing.image_path && existing.image_path !== nextImagePath) {
    await adminClient.storage.from("coupon-images").remove([existing.image_path]);
  }

  return Response.json({ ok: true, updatedCount: groupRows?.length ?? 0 });
}

export async function DELETE(request: Request) {
  const authorization = await authorizeCouponManager(request);
  if (!authorization.authorized) return authorization.response;

  const url = new URL(request.url);
  const couponId = url.searchParams.get("couponId");
  if (!couponId) return Response.json({ error: "Falta el identificador del cupón." }, { status: 400 });

  const { adminClient } = authorization;
  const { data: existing, error: existingError } = await adminClient
    .from("coupons")
    .select("id, coupon_group_id, image_path")
    .eq("id", couponId)
    .maybeSingle();
  if (existingError) {
    return Response.json({ error: `No se pudo consultar el cupón: ${existingError.message}` }, { status: 500 });
  }
  if (!existing) return Response.json({ error: "El cupón no existe." }, { status: 404 });

  const { data: groupRows, error: groupError } = await adminClient
    .from("coupons")
    .select("id")
    .eq("coupon_group_id", existing.coupon_group_id);
  if (groupError) {
    return Response.json({ error: `No se pudo consultar el grupo del cupón: ${groupError.message}` }, { status: 500 });
  }

  const { error: deleteError } = await adminClient
    .from("coupons")
    .delete()
    .eq("coupon_group_id", existing.coupon_group_id);
  if (deleteError) {
    return Response.json({ error: `No se pudo eliminar el cupón: ${deleteError.message}` }, { status: 500 });
  }

  let cleanupWarning: string | undefined;
  if (existing.image_path) {
    const { error: storageError } = await adminClient.storage
      .from("coupon-images")
      .remove([existing.image_path]);
    if (storageError) cleanupWarning = "El cupón se eliminó, pero quedó una imagen huérfana en Storage.";
  }

  return Response.json({
    ok: true,
    deletedCount: groupRows?.length ?? 0,
    ...(cleanupWarning ? { cleanupWarning } : {}),
  });
}
