import { authorizeScheduleAdmin } from "@/lib/schedule-admin";
import { parseScheduleUpload, readScheduleUpload } from "@/lib/schedule-upload";

export async function POST(request: Request) {
  const authorization = await authorizeScheduleAdmin(request);
  if (!authorization.authorized) return authorization.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "No se pudo leer el archivo enviado." }, { status: 400 });
  }

  const upload = await readScheduleUpload(formData);
  if ("error" in upload) return Response.json({ error: upload.error }, { status: upload.status });
  const { data: bucket, error: bucketError } = await authorization.adminClient.storage.getBucket("schedules");
  if (bucketError || !bucket) {
    return Response.json({ error: "No existe el bucket schedules en Supabase Storage." }, { status: 409 });
  }
  if (bucket.public) {
    return Response.json({ error: "El bucket schedules debe ser privado antes de subir horarios." }, { status: 409 });
  }

  const parsedUpload = await parseScheduleUpload(upload);
  if ("error" in parsedUpload) return Response.json({ error: parsedUpload.error }, { status: parsedUpload.status });
  const { schedule, file } = parsedUpload;
  const { data: existingSchedule, error: existingError } = await authorization.adminClient
    .from("schedules")
    .select("id")
    .eq("branch_name", schedule.branchName)
    .eq("week_start_date", schedule.weekStartDate)
    .maybeSingle();
  if (existingError) {
    return Response.json({
      error: `No se pudo comprobar si esa semana ya estaba publicada: ${existingError.message}`,
    }, { status: 500 });
  }

  return Response.json({
    preview: {
      ...schedule,
      alreadyPublished: Boolean(existingSchedule),
      sourceFilename: file.name,
    },
  });
}
