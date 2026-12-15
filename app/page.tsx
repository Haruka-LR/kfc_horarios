"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Lottie } from "lottie-react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import {
  AdminUsersPanel,
  ClaimEmployeePanel,
  PermissionMatrixSection,
  RoleBadge,
  type AccessContextData,
  type AdminEmployeeRecord,
  type AdminUserRecord,
  type UnclaimedEmployee,
} from "@/components/AccessPanels";
import { CouponsPanel, type CouponRecord } from "@/components/CouponsPanel";
import { ROLE_LABELS } from "@/lib/rbac";
import scheduleAnimation from "@/lib/schedule-animation.json";
import { MAX_SCHEDULE_PDF_BYTES } from "@/lib/schedule-constants";
import type { ParsedSchedule } from "@/lib/schedule-parser";
import { getSupabaseBrowserClient } from "@/lib/supabase";
import { searchNames } from "@/lib/name-search";
import {
  formatDayLabelParts,
  formatDayLabelSummary,
  getDayLabelRawCodes,
  getDayLabelTooltip,
} from "@/lib/schedule-labels";
import {
  classifyScheduleTimeframe,
  filterSchedules,
  getCurrentOrLatestScheduleId,
  getLocalTodayIso,
  getScheduleBranches,
  getTimeframeBadgeLabel,
  partitionDayPresence,
  type DayStatusFilter,
  type ScheduleSummary,
  type WeekRangeFilter,
} from "@/lib/schedule-history";

type IconName =
  | "grid"
  | "users"
  | "clock"
  | "settings"
  | "upload"
  | "chevron"
  | "search"
  | "calendar"
  | "file"
  | "check"
  | "arrow"
  | "close"
  | "user"
  | "lock"
  | "mail"
  | "eye"
  | "eyeOff"
  | "shield"
  | "menu"
  | "ticket";

type Employee = {
  id: string;
  name: string;
  role: string;
  initials: string;
  shifts: Record<string, EmployeeShift>;
};
type EmployeeShift = { startTime: string | null; endTime: string | null; isDayOff: boolean; dayLabel: string | null };
type Schedule = ScheduleSummary;
type ScheduleDay = { key: string; weekday: string; dayNumber: string };
type SchedulePreview = ParsedSchedule & { alreadyPublished: boolean; sourceFilename: string };
type ScheduleRequestResponse = {
  error?: string;
  preview?: SchedulePreview;
  alreadyPublished?: boolean;
  scheduleId?: string | null;
  replaced?: boolean;
  employeeCount?: number;
  weekStartDate?: string;
  weekEndDate?: string;
  cleanupWarning?: string;
};
type AppSection = "schedules" | "coupons" | "admin" | "permissions";

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.8 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.8-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.8-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.8 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z" /></>,
    upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5M12 3v12" /></>,
    chevron: <path d="m9 18 6-6-6-6" />,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 11h18" /></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h8" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    user: <><path d="M20 21a8 8 0 0 0-16 0" /><circle cx="12" cy="8" r="5" /></>,
    lock: <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 1 1 8 0v4" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
    eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
    eyeOff: <><path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a14 14 0 0 1-3.1 3.8M6.2 6.2C3.5 8 2 12 2 12s3.5 7 10 7c1.3 0 2.5-.3 3.5-.8" /></>,
    shield: <><path d="M12 3 5 6v6c0 5 3.4 8.7 7 10 3.6-1.3 7-5 7-10V6l-7-3Z" /><path d="m9.5 12 1.8 1.8L15 10" /></>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
    ticket: <><path d="M3 9a2 2 0 0 0 0 4v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4a2 2 0 0 0 0-4V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v4Z" /><path d="M13 5v2M13 11v2M13 17v2" /></>,
  };

  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

function normalizeName(name: string) {
  return name.trim().replace(/\s+/g, " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es");
}

function getEmployeeRoleLabel(role: string) {
  const roleLabels: Record<string, string> = {
    coc: "Cocina",
    deliv: "Delivery",
    prod: "Producción",
    most: "Mostrador",
    train: "Entrenadora",
    com: "Comedor",
    bdayoffpaid: "Cumpleaños",
  };
  return roleLabels[normalizeName(role)] ?? role;
}

function getScheduleDays(schedule: Schedule | null): ScheduleDay[] {
  if (!schedule) return [];
  const [startYear, startMonth, startDay] = schedule.week_start_date.split("-").map(Number);
  const [endYear, endMonth, endDay] = schedule.week_end_date.split("-").map(Number);
  const current = new Date(startYear, startMonth - 1, startDay, 12);
  const end = new Date(endYear, endMonth - 1, endDay, 12);
  const result: ScheduleDay[] = [];

  while (current <= end) {
    const key = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, "0")}-${String(current.getDate()).padStart(2, "0")}`;
    const weekday = current.toLocaleDateString("es-MX", { weekday: "short" }).replace(".", "");
    result.push({ key, weekday: weekday[0].toLocaleUpperCase("es-MX") + weekday.slice(1), dayNumber: String(current.getDate()) });
    current.setDate(current.getDate() + 1);
  }
  return result;
}

function formatScheduleRange(schedule: Schedule | null) {
  if (!schedule) return "Sin semana publicada";
  return formatDateRange(schedule.week_start_date, schedule.week_end_date);
}

function formatDateRange(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T12:00:00`);
  const end = new Date(`${endDate}T12:00:00`);
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  return `${start.toLocaleDateString("es-MX", options)} – ${end.toLocaleDateString("es-MX", options)}`;
}

function formatPreviewDay(value: string) {
  const date = new Date(`${value}T12:00:00`);
  const weekday = date.toLocaleDateString("es-MX", { weekday: "short" }).replace(".", "");
  return `${weekday[0].toLocaleUpperCase("es-MX") + weekday.slice(1)} ${date.getDate()}`;
}

function formatShiftRangeOnly(shift: Pick<EmployeeShift, "startTime" | "endTime">) {
  return `${shift.startTime?.slice(0, 5) ?? "—"} – ${shift.endTime?.slice(0, 5) ?? "—"}`;
}

function renderCodeBadges(dayLabel: string | null | undefined) {
  const codes = getDayLabelRawCodes(dayLabel);
  if (codes.length === 0) return null;
  return (
    <span className="station-code-list">
      {codes.map((code) => (
        <code key={code} className="station-code-badge">
          {code}
        </code>
      ))}
    </span>
  );
}

function renderShiftPill(shift: EmployeeShift | undefined) {
  if (!shift) {
    return <span className="shift-pill day-off">Sin turno</span>;
  }

  if (shift.isDayOff) {
    const raw = shift.dayLabel ?? "LIB";
    const parts = formatDayLabelParts(raw);
    const labelText = parts.map((part) => part.label).join(" · ") || "Descanso";
    const tooltip = getDayLabelTooltip(raw);
    return (
      <span className="shift-pill day-off" title={tooltip}>
        <span className="shift-pill-main">{labelText}</span>
        {renderCodeBadges(raw)}
      </span>
    );
  }

  const parts = formatDayLabelParts(shift.dayLabel);
  const stationLabel = parts.map((part) => part.label).join(" · ");
  const tooltip = getDayLabelTooltip(shift.dayLabel);
  return (
    <span className="shift-pill" title={tooltip}>
      <span className="shift-pill-main">{formatShiftRangeOnly(shift)}</span>
      {stationLabel && (
        <span className="shift-pill-sub">
          <span>{stationLabel}</span>
          {renderCodeBadges(shift.dayLabel)}
        </span>
      )}
    </span>
  );
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
}

function getInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase("es") ?? "").join("");
}

type AuthMode = "sign-in" | "sign-up";

type AuthCredentials = {
  email: string;
  password: string;
};

function AuthScreen({
  mode,
  loading,
  busy,
  configured,
  error,
  notice,
  onModeChange,
  onSubmit,
}: {
  mode: AuthMode;
  loading: boolean;
  busy: boolean;
  configured: boolean;
  error: string;
  notice: string;
  onModeChange: (mode: AuthMode) => void;
  onSubmit: (credentials: AuthCredentials) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit({ email: email.trim(), password });
  }

  return (
    <main className="auth-page">
      <section className="auth-showcase">
        <Link className="auth-brand" href="/" aria-label="Turno, inicio">
          <span className="brand-mark">T</span>
          <span>
            <strong>turno</strong>
            <small>HORARIOS DE EQUIPO</small>
          </span>
        </Link>
        <div className="auth-showcase-copy">
          <span className="auth-kicker">
            <span /> TU SEMANA, EN ORDEN
          </span>
          <h1>
            Tu horario,
            <br />
            siempre a la mano.
          </h1>
          <p>Entra para revisar tus turnos, tu agenda y los horarios del equipo desde el celular o la computadora.</p>
        </div>
        <div className="auth-animation">
          <Lottie src={scheduleAnimation} loop autoplay aria-hidden="true" />
        </div>
        <div className="auth-feature">
          <span className="auth-feature-icon">
            <Icon name="calendar" size={17} />
          </span>
          <span>
            <strong>Todo tu equipo, una semana a la vez</strong>
            <small>Sin tener que buscar entre archivos PDF.</small>
          </span>
          <Icon name="arrow" size={16} />
        </div>
        <div className="auth-showcase-footer">
          <span>Simple, claro y siempre actualizado.</span>
          <span>Acceso para el equipo</span>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <span className="auth-mobile-brand">
            <span className="brand-mark">T</span>
            <strong>turno</strong>
          </span>
          <div className="auth-card-heading">
            <span className="auth-card-eyebrow">{mode === "sign-up" ? "ÚNETE AL EQUIPO" : "BIENVENIDO DE NUEVO"}</span>
            <h2>{mode === "sign-up" ? "Crea tu cuenta" : "Inicia sesión"}</h2>
            <p>{mode === "sign-up" ? "Crea tu cuenta con correo y contraseña. Después elegirás tu nombre tal como aparece en el horario." : "Entra para ver tu agenda semanal."}</p>
          </div>

          <div className="auth-mode-switch" role="tablist" aria-label="Tipo de acceso">
            <button type="button" role="tab" aria-selected={mode === "sign-in"} className={mode === "sign-in" ? "selected" : ""} onClick={() => onModeChange("sign-in")}>
              Iniciar sesión
            </button>
            <button type="button" role="tab" aria-selected={mode === "sign-up"} className={mode === "sign-up" ? "selected" : ""} onClick={() => onModeChange("sign-up")}>
              Crear cuenta
            </button>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            <label className="auth-field">
              <span>Correo electrónico</span>
              <span className="auth-input-wrap">
                <Icon name="mail" size={17} />
                <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" placeholder="nombre@correo.com" required />
              </span>
            </label>
            <label className="auth-field">
              <span>Contraseña</span>
              <span className="auth-input-wrap">
                <Icon name="lock" size={17} />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                  minLength={8}
                  placeholder={mode === "sign-up" ? "Mínimo 8 caracteres" : "Tu contraseña"}
                  required
                />
                <button className="show-password" type="button" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"} onClick={() => setShowPassword(!showPassword)}>
                  <Icon name={showPassword ? "eyeOff" : "eye"} size={16} />
                </button>
              </span>
            </label>
            {error && <p className="auth-feedback auth-feedback-error" role="alert">{error}</p>}
            {notice && <p className="auth-feedback auth-feedback-success" role="status">{notice}</p>}
            {!configured && <p className="auth-feedback auth-feedback-error" role="alert">Falta configurar Supabase en el archivo .env de la raíz del proyecto.</p>}
            {loading && <p className="auth-loading-note" role="status"><span className="auth-loading-dot" /> Revisando tu sesión…</p>}
            <button type="submit" className="auth-submit" disabled={!configured || loading || busy}>
              {busy ? (
                <>
                  <span className="button-spinner" /> Procesando…
                </>
              ) : mode === "sign-up" ? (
                "Crear cuenta"
              ) : (
                "Entrar a mi horario"
              )}
              <Icon name="arrow" size={16} />
            </button>
          </form>

          <p className="auth-privacy">
            <Icon name="lock" size={13} /> Tu cuenta protege el acceso a los horarios del equipo.
          </p>
          {mode === "sign-up" && <p className="auth-confirm-note">Puede que Supabase te pida confirmar el correo antes de iniciar sesión.</p>}
        </div>
        <footer className="auth-panel-footer">¿Problemas para entrar? Consulta con el administrador de tu sucursal.</footer>
      </section>
    </main>
  );
}

export default function Home() {
  const hasSupabaseConfig = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  const supabase = useMemo(() => (hasSupabaseConfig ? getSupabaseBrowserClient() : null), [hasSupabaseConfig]);

  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(hasSupabaseConfig);
  const [authBusy, setAuthBusy] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("sign-in");
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");

  const [accessContext, setAccessContext] = useState<AccessContextData | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [accessRefresh, setAccessRefresh] = useState(0);

  const [unclaimedEmployees, setUnclaimedEmployees] = useState<UnclaimedEmployee[]>([]);
  const [unclaimedLoading, setUnclaimedLoading] = useState(false);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState("");
  const [claimNotice, setClaimNotice] = useState("");

  const [activeSection, setActiveSection] = useState<AppSection>("schedules");
  const [menuOpen, setMenuOpen] = useState(false);

  const fileInput = useRef<HTMLInputElement>(null);
  const [showUploader, setShowUploader] = useState(false);
  const [selectedPdf, setSelectedPdf] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPreview, setUploadPreview] = useState<SchedulePreview | null>(null);
  const [uploadMessage, setUploadMessage] = useState("");
  const [uploadNotice, setUploadNotice] = useState("");

  const [query, setQuery] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);
  const [selectedDayKey, setSelectedDayKey] = useState("all");
  const [dayStatusFilter, setDayStatusFilter] = useState<DayStatusFilter>("all");

  const [schedulesList, setSchedulesList] = useState<Schedule[]>([]);
  const [todayIso, setTodayIso] = useState("");
  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(null);
  const [weekRangeFilter, setWeekRangeFilter] = useState<WeekRangeFilter>("all");
  const [selectedBranch, setSelectedBranch] = useState("all");
  const [employeesBase, setEmployeesBase] = useState<Omit<Employee, "shifts">[]>([]);
  const [shiftsByEmployee, setShiftsByEmployee] = useState<Record<string, Record<string, EmployeeShift>>>({});
  const [schedulesLoading, setSchedulesLoading] = useState(false);
  const [shiftsLoading, setShiftsLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const [scheduleRefresh, setScheduleRefresh] = useState(0);
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [couponsLoading, setCouponsLoading] = useState(false);
  const [couponsError, setCouponsError] = useState("");
  const [couponRefresh, setCouponRefresh] = useState(0);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponNotice, setCouponNotice] = useState("");
  const [couponActionError, setCouponActionError] = useState("");

  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [adminEmployees, setAdminEmployees] = useState<AdminEmployeeRecord[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState("");
  const [adminNotice, setAdminNotice] = useState("");
  const [adminRefresh, setAdminRefresh] = useState(0);

  const currentOrLatestScheduleId = useMemo(
    () => getCurrentOrLatestScheduleId(schedulesList, todayIso),
    [schedulesList, todayIso],
  );
  const branches = useMemo(() => getScheduleBranches(schedulesList), [schedulesList]);
  const pastSchedulesCount = useMemo(
    () =>
      filterSchedules(schedulesList, {
        range: "past",
        branch: selectedBranch,
        currentOrLatestId: currentOrLatestScheduleId,
        todayIso,
      }).length,
    [currentOrLatestScheduleId, schedulesList, selectedBranch, todayIso],
  );
  const filteredSchedules = useMemo(
    () =>
      filterSchedules(schedulesList, {
        range: weekRangeFilter,
        branch: selectedBranch,
        currentOrLatestId: currentOrLatestScheduleId,
        todayIso,
      }),
    [currentOrLatestScheduleId, schedulesList, selectedBranch, todayIso, weekRangeFilter],
  );
  const schedule = useMemo(() => {
    if (filteredSchedules.length === 0) return null;
    if (selectedScheduleId) {
      const exact = filteredSchedules.find((item) => item.id === selectedScheduleId);
      if (exact) return exact;
    }
    return filteredSchedules.find((item) => item.id === currentOrLatestScheduleId) ?? filteredSchedules[0];
  }, [currentOrLatestScheduleId, filteredSchedules, selectedScheduleId]);

  const selectedScheduleIndex = schedule
    ? filteredSchedules.findIndex((item) => item.id === schedule.id)
    : -1;
  const previousWeekSchedule =
    selectedScheduleIndex >= 0 && selectedScheduleIndex < filteredSchedules.length - 1
      ? filteredSchedules[selectedScheduleIndex + 1]
      : null;
  const nextWeekSchedule =
    selectedScheduleIndex > 0 ? filteredSchedules[selectedScheduleIndex - 1] : null;
  const selectedTimeframe = schedule
    ? classifyScheduleTimeframe(schedule, currentOrLatestScheduleId, todayIso)
    : null;

  const employees = useMemo<Employee[]>(
    () =>
      employeesBase.map((person) => ({
        ...person,
        shifts: shiftsByEmployee[person.id] ?? {},
      })),
    [employeesBase, shiftsByEmployee],
  );
  const weekEmployees = useMemo(() => {
    if (!schedule) return [];
    const activeInWeek = employees.filter((person) => Object.keys(person.shifts).length > 0);
    return activeInWeek.length > 0 || shiftsLoading ? activeInWeek : employees;
  }, [employees, schedule, shiftsLoading]);
  const scheduleLoading = schedulesLoading || shiftsLoading;

  const days = useMemo(() => getScheduleDays(schedule), [schedule]);
  const effectiveDayKey = useMemo(
    () => (selectedDayKey === "all" || days.some((day) => day.key === selectedDayKey) ? selectedDayKey : "all"),
    [days, selectedDayKey],
  );
  const effectiveDayStatus: DayStatusFilter = effectiveDayKey === "all" ? "all" : dayStatusFilter;
  const sessionUserId = session?.user.id;
  const sessionAccessToken = session?.access_token;

  const linkedEmployee = accessContext?.linkedEmployee ?? null;
  const employee = useMemo(
    () => (linkedEmployee ? employees.find((person) => person.id === linkedEmployee.id) ?? null : null),
    [employees, linkedEmployee],
  );
  const selectedEmployee = useMemo(
    () => weekEmployees.find((person) => person.id === selectedEmployeeId) ?? null,
    [selectedEmployeeId, weekEmployees],
  );

  // Limpiar cualquier identidad heredada en localStorage cuando se inicia la app
  useEffect(() => {
    try {
      window.localStorage.removeItem("turno.employeeName");
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }, []);

  useEffect(() => {
    if (!supabase) return;

    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setAuthLoading(false);
      if (nextSession) {
        setAuthError("");
        setAuthNotice("");
      } else {
        setAccessContext(null);
        setAccessError("");
        setSchedulesList([]);
        setSelectedScheduleId(null);
        setWeekRangeFilter("all");
        setSelectedBranch("all");
        setEmployeesBase([]);
        setShiftsByEmployee({});
        setScheduleError("");
        setCoupons([]);
        setCouponsError("");
        setUnclaimedEmployees([]);
        setAdminUsers([]);
        setAdminEmployees([]);
        setSelectedEmployeeId(null);
        setSelectedDayKey("all");
        setDayStatusFilter("all");
        setActiveSection("schedules");
      }
    });

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setAuthError(error.message);
        setSession(data.session);
        setAuthLoading(false);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setAuthError(error instanceof Error ? error.message : "No se pudo revisar la sesión.");
        setAuthLoading(false);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [supabase]);

  useEffect(() => {
    if (!menuOpen) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  // Cargar contexto autoritativo de rol, permisos y empleado vinculado
  useEffect(() => {
    if (!sessionUserId || !sessionAccessToken) return;

    let active = true;
    async function loadAccessContext() {
      setAccessLoading(true);
      setAccessError("");
      try {
        const response = await fetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${sessionAccessToken}` },
          cache: "no-store",
        });
        const data = (await response.json()) as AccessContextData & { error?: string };
        if (!response.ok) {
          throw new Error(data.error ?? "No se pudo verificar tu perfil de acceso.");
        }
        if (!active) return;
        setAccessContext(data);
      } catch (error: unknown) {
        if (!active) return;
        setAccessError(error instanceof Error ? error.message : "No se pudo consultar el rol de tu cuenta.");
      } finally {
        if (active) setAccessLoading(false);
      }
    }

    void loadAccessContext();
    return () => {
      active = false;
    };
  }, [accessRefresh, sessionAccessToken, sessionUserId]);

  // Cargar historial de semanas y empleados base si los permisos lo permiten
  useEffect(() => {
    if (!supabase || !sessionUserId || !accessContext?.permissions.view_team_schedules) return;

    const client = supabase;
    let active = true;
    async function loadScheduleDirectory() {
      setSchedulesLoading(true);
      setScheduleError("");
      try {
        const [schedulesResult, employeeResult] = await Promise.all([
          client
            .from("schedules")
            .select("id, branch_name, week_start_date, week_end_date, original_filename, created_at")
            .order("week_start_date", { ascending: false })
            .limit(100),
          client.from("employees").select("id, full_name, role").order("full_name"),
        ]);
        if (schedulesResult.error) throw schedulesResult.error;
        if (employeeResult.error) throw employeeResult.error;
        if (!active) return;

        const availableSchedules = (schedulesResult.data as Schedule[] | null) ?? [];
        const employeeRows = employeeResult.data ?? [];

        setTodayIso(getLocalTodayIso());
        setSchedulesList(availableSchedules);
        setEmployeesBase(
          employeeRows.map((person) => ({
            id: person.id,
            name: person.full_name,
            role: person.role || "Personal",
            initials: getInitials(person.full_name),
          })),
        );
        if (availableSchedules.length === 0) {
          setShiftsByEmployee({});
        }
      } catch (error: unknown) {
        if (!active) return;
        setScheduleError(error instanceof Error ? error.message : "No se pudieron cargar los horarios desde Supabase.");
      } finally {
        if (active) setSchedulesLoading(false);
      }
    }

    void loadScheduleDirectory();
    return () => {
      active = false;
    };
  }, [accessContext?.permissions.view_team_schedules, scheduleRefresh, sessionUserId, supabase]);

  // Cargar turnos correspondientes a la semana seleccionada
  const activeScheduleId = schedule?.id ?? null;
  useEffect(() => {
    if (!supabase || !sessionUserId || !accessContext?.permissions.view_team_schedules || !activeScheduleId) {
      return;
    }

    const client = supabase;
    const scheduleIdToLoad = activeScheduleId;
    let active = true;
    async function loadShiftsForSelectedWeek() {
      setShiftsLoading(true);
      setScheduleError("");
      try {
        const shiftResult = await client
          .from("shifts")
          .select("employee_id, work_date, start_time, end_time, is_day_off, day_label")
          .eq("schedule_id", scheduleIdToLoad)
          .order("work_date");
        if (shiftResult.error) throw shiftResult.error;
        if (!active) return;

        const nextShifts: Record<string, Record<string, EmployeeShift>> = {};
        for (const shift of shiftResult.data ?? []) {
          const employeeShifts = nextShifts[shift.employee_id] ?? {};
          employeeShifts[shift.work_date] = {
            startTime: shift.start_time,
            endTime: shift.end_time,
            isDayOff: shift.is_day_off,
            dayLabel: shift.day_label,
          };
          nextShifts[shift.employee_id] = employeeShifts;
        }
        setShiftsByEmployee(nextShifts);
      } catch (error: unknown) {
        if (!active) return;
        setScheduleError(error instanceof Error ? error.message : "No se pudieron cargar los turnos de la semana seleccionada.");
      } finally {
        if (active) setShiftsLoading(false);
      }
    }

    void loadShiftsForSelectedWeek();
    return () => {
      active = false;
    };
  }, [accessContext?.permissions.view_team_schedules, activeScheduleId, scheduleRefresh, sessionUserId, supabase]);

  useEffect(() => {
    if (
      !supabase ||
      !sessionUserId ||
      activeSection !== "coupons" ||
      !accessContext?.permissions.view_coupons
    ) {
      return;
    }

    const client = supabase;
    let active = true;
    async function loadCoupons() {
      setCouponsLoading(true);
      setCouponsError("");
      try {
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        if (!sessionData.session) throw new Error("Tu sesión expiró. Inicia sesión de nuevo.");
        const response = await fetch("/api/coupons", {
          headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
          cache: "no-store",
        });
        const result = (await response.json()) as { coupons?: CouponRecord[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "No se pudieron cargar tus cupones.");
        if (!active) return;
        setCoupons(result.coupons ?? []);
      } catch (error: unknown) {
        if (!active) return;
        setCouponsError(error instanceof Error ? error.message : "No se pudieron cargar tus cupones.");
      } finally {
        if (active) setCouponsLoading(false);
      }
    }

    void loadCoupons();
    return () => {
      active = false;
    };
  }, [accessContext?.permissions.view_coupons, activeSection, couponRefresh, sessionUserId, supabase]);

  // Cargar perfiles libres cuando la cuenta aún no tiene empleado vinculado
  useEffect(() => {
    if (
      !supabase ||
      !sessionUserId ||
      !accessContext ||
      accessContext.linkedEmployee ||
      !accessContext.permissions.claim_employee_profile ||
      !accessContext.schemaReady
    ) {
      return;
    }

    const client = supabase;
    let active = true;
    async function loadUnclaimed() {
      setUnclaimedLoading(true);
      setClaimError("");
      try {
        const { data, error } = await client.rpc("list_unclaimed_employees");
        if (error) throw error;
        if (!active) return;
        setUnclaimedEmployees((data as UnclaimedEmployee[] | null) ?? []);
      } catch (error: unknown) {
        if (!active) return;
        setClaimError(error instanceof Error ? error.message : "No se pudieron consultar los perfiles disponibles.");
      } finally {
        if (active) setUnclaimedLoading(false);
      }
    }

    void loadUnclaimed();
    return () => {
      active = false;
    };
  }, [
    accessContext,
    scheduleRefresh,
    sessionUserId,
    supabase,
  ]);

  // Cargar lista administrativa cuando el admin abre el panel de administración
  useEffect(() => {
    if (activeSection !== "admin" || !sessionAccessToken || !accessContext?.permissions.manage_users) return;

    let active = true;
    async function loadAdminDirectory() {
      setAdminLoading(true);
      setAdminError("");
      try {
        const response = await fetch("/api/admin/users", {
          headers: { Authorization: `Bearer ${sessionAccessToken}` },
          cache: "no-store",
        });
        const data = (await response.json()) as {
          error?: string;
          users?: AdminUserRecord[];
          employees?: AdminEmployeeRecord[];
        };
        if (!response.ok) {
          throw new Error(data.error ?? "No se pudo cargar el directorio administrativo.");
        }
        if (!active) return;
        setAdminUsers(data.users ?? []);
        setAdminEmployees(data.employees ?? []);
      } catch (error: unknown) {
        if (!active) return;
        setAdminError(error instanceof Error ? error.message : "No se pudo cargar la administración de usuarios.");
      } finally {
        if (active) setAdminLoading(false);
      }
    }

    void loadAdminDirectory();
    return () => {
      active = false;
    };
  }, [activeSection, accessContext?.permissions.manage_users, adminRefresh, sessionAccessToken]);

  const employeeSearch = useMemo(
    () =>
      searchNames(
        weekEmployees.map((person) => ({
          id: person.id,
          fullName: person.name,
          role: getEmployeeRoleLabel(person.role),
        })),
        query,
      ),
    [weekEmployees, query],
  );
  const searchedEmployees = useMemo(() => {
    const matchIds = new Set(employeeSearch.matches.map((person) => person.id));
    return weekEmployees.filter((person) => matchIds.has(person.id));
  }, [employeeSearch.matches, weekEmployees]);
  const dayPresence = useMemo(
    () => partitionDayPresence(searchedEmployees, effectiveDayKey),
    [effectiveDayKey, searchedEmployees],
  );
  const filteredEmployees = useMemo(() => {
    if (effectiveDayKey === "all") return searchedEmployees;
    if (effectiveDayStatus === "working") return dayPresence.working;
    if (effectiveDayStatus === "off") return dayPresence.off;
    return [...dayPresence.working, ...dayPresence.off];
  }, [dayPresence, effectiveDayKey, effectiveDayStatus, searchedEmployees]);
  const employeeSearchSuggestions = useMemo(() => {
    const suggestionIds = new Set(employeeSearch.suggestions.map((person) => person.id));
    return weekEmployees.filter((person) => suggestionIds.has(person.id));
  }, [employeeSearch.suggestions, weekEmployees]);
  const visibleDays = useMemo(
    () => (effectiveDayKey === "all" ? days : days.filter((day) => day.key === effectiveDayKey)),
    [days, effectiveDayKey],
  );
  const employeeGroups = useMemo(() => {
    const groups = new Map<string, Employee[]>();
    for (const person of filteredEmployees) {
      const initial = normalizeName(person.name).charAt(0).toLocaleUpperCase("es-MX") || "#";
      groups.set(initial, [...(groups.get(initial) ?? []), person]);
    }
    return Array.from(groups, ([initial, people]) => ({ initial, people }));
  }, [filteredEmployees]);

  async function handleClaimEmployee(employeeId: string) {
    if (!supabase) return;
    setClaimBusy(true);
    setClaimError("");
    setClaimNotice("");
    try {
      const { error } = await supabase.rpc("claim_employee_profile", { p_employee_id: employeeId });
      if (error) throw error;
      setClaimNotice("Tu cuenta quedó vinculada correctamente.");
      setAccessRefresh((current) => current + 1);
      setScheduleRefresh((current) => current + 1);
    } catch (error: unknown) {
      setClaimError(error instanceof Error ? error.message : "No se pudo vincular tu perfil.");
    } finally {
      setClaimBusy(false);
    }
  }

  async function handleAdminAction(payload: Record<string, unknown>) {
    if (!sessionAccessToken) return;
    setAdminError("");
    setAdminNotice("");
    try {
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionAccessToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as { error?: string; ok?: boolean };
      if (!response.ok) {
        throw new Error(data.error ?? "No se pudo completar la acción administrativa.");
      }

      setAdminNotice("Cambio guardado en Supabase.");
      setAdminRefresh((current) => current + 1);
      setAccessRefresh((current) => current + 1);
      setScheduleRefresh((current) => current + 1);
    } catch (error: unknown) {
      setAdminError(error instanceof Error ? error.message : "No se pudo guardar el cambio.");
    }
  }

  async function handleCouponSave(formData: FormData, couponId?: string) {
    if (!supabase) throw new Error("Supabase no está configurado.");
    setCouponBusy(true);
    setCouponActionError("");
    setCouponNotice("");
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) throw new Error("Tu sesión expiró. Inicia sesión de nuevo.");
      if (couponId) formData.set("couponId", couponId);
      const response = await fetch("/api/coupons", {
        method: couponId ? "PATCH" : "POST",
        headers: { Authorization: `Bearer ${data.session.access_token}` },
        body: formData,
      });
      const result = (await response.json()) as { error?: string; cleanupWarning?: string };
      if (!response.ok) throw new Error(result.error ?? "No se pudo guardar el cupón.");
      setCouponNotice(couponId ? "Cupón actualizado correctamente." : "Cupón creado correctamente.");
      setCouponRefresh((current) => current + 1);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "No se pudo guardar el cupón.";
      setCouponActionError(message);
      throw new Error(message);
    } finally {
      setCouponBusy(false);
    }
  }

  async function handleCouponDelete(couponId: string) {
    if (!supabase) return;
    setCouponBusy(true);
    setCouponActionError("");
    setCouponNotice("");
    try {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (!data.session) throw new Error("Tu sesión expiró. Inicia sesión de nuevo.");
      const response = await fetch(`/api/coupons?couponId=${encodeURIComponent(couponId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${data.session.access_token}` },
      });
      const result = (await response.json()) as { error?: string; cleanupWarning?: string };
      if (!response.ok) throw new Error(result.error ?? "No se pudo eliminar el cupón.");
      setCouponNotice(result.cleanupWarning ?? "Cupón eliminado correctamente.");
      setCouponRefresh((current) => current + 1);
    } catch (error: unknown) {
      setCouponActionError(error instanceof Error ? error.message : "No se pudo eliminar el cupón.");
    } finally {
      setCouponBusy(false);
    }
  }

  async function handleAuthSubmit(credentials: AuthCredentials) {
    if (!supabase) {
      setAuthError("Configura las variables de Supabase para continuar.");
      return;
    }

    setAuthBusy(true);
    setAuthError("");
    setAuthNotice("");

    try {
      if (authMode === "sign-up") {
        const { data, error } = await supabase.auth.signUp({
          email: credentials.email,
          password: credentials.password,
          options: {
            emailRedirectTo: new URL("/", window.location.origin).toString(),
          },
        });
        if (error) {
          setAuthError(error.message);
          return;
        }
        if (data.session) {
          setSession(data.session);
        } else {
          setAuthNotice("Cuenta creada. Revisa tu correo y confirma la dirección antes de iniciar sesión.");
          setAuthMode("sign-in");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: credentials.email,
          password: credentials.password,
        });
        if (error) {
          setAuthError(error.message);
          return;
        }
        setSession(data.session);
      }
    } catch (error: unknown) {
      setAuthError(error instanceof Error ? error.message : "No fue posible conectar con Supabase. Intenta de nuevo.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setAuthError(error.message);
        return;
      }
      setSession(null);
      setAccessContext(null);
      setSchedulesList([]);
      setSelectedScheduleId(null);
      setWeekRangeFilter("all");
      setSelectedBranch("all");
      setEmployeesBase([]);
      setShiftsByEmployee({});
      setScheduleError("");
      setCoupons([]);
      setCouponsError("");
      setSelectedEmployeeId(null);
      setSelectedDayKey("all");
      setDayStatusFilter("all");
      setClaimNotice("");
      setClaimError("");
      setActiveSection("schedules");
    } catch (error: unknown) {
      setAuthError(error instanceof Error ? error.message : "No se pudo cerrar la sesión.");
    }
  }
  function closeUploader() {
    setShowUploader(false);
    setSelectedPdf(null);
    setUploadPreview(null);
    setUploadMessage("");
    if (fileInput.current) fileInput.current.value = "";
  }

  function handlePdfSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelectedPdf(file);
    setUploadPreview(null);
    setUploadMessage("");
    if (file && !file.name.toLocaleLowerCase("en-US").endsWith(".pdf")) {
      setSelectedPdf(null);
      setUploadMessage("El archivo debe ser un PDF.");
      event.target.value = "";
    } else if (file && file.size > MAX_SCHEDULE_PDF_BYTES) {
      setSelectedPdf(null);
      setUploadMessage("El PDF no puede pesar más de 4 MB.");
      event.target.value = "";
    }
  }

  async function sendScheduleFile(path: string, fields: Record<string, string> = {}) {
    if (!supabase || !selectedPdf) throw new Error("Selecciona un PDF e inicia sesión para continuar.");
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!data.session) throw new Error("Tu sesión expiró. Inicia sesión de nuevo.");

    const formData = new FormData();
    formData.set("file", selectedPdf);
    for (const [key, value] of Object.entries(fields)) formData.set(key, value);
    const response = await fetch(path, {
      method: "POST",
      headers: { Authorization: `Bearer ${data.session.access_token}` },
      body: formData,
    });
    const result = (await response.json()) as ScheduleRequestResponse;
    return { response, result };
  }

  async function handlePreviewSchedule() {
    if (!selectedPdf) {
      setUploadMessage("Selecciona el PDF semanal primero.");
      return;
    }
    setUploading(true);
    setUploadMessage("");
    try {
      const { response, result } = await sendScheduleFile("/api/schedules/preview");
      if (!response.ok || !result.preview) throw new Error(result.error ?? "No se pudo analizar el PDF.");
      setUploadPreview(result.preview);
    } catch (error: unknown) {
      setUploadMessage(error instanceof Error ? error.message : "No se pudo preparar la vista previa.");
    } finally {
      setUploading(false);
    }
  }

  async function handlePublishSchedule() {
    if (!selectedPdf || !uploadPreview) return;
    setUploading(true);
    setUploadMessage("");
    try {
      const { response, result } = await sendScheduleFile("/api/schedules/publish", {
        confirmed: "true",
        replaceExisting: uploadPreview.alreadyPublished ? "true" : "false",
      });
      if (!response.ok) {
        if (result.alreadyPublished) {
          setUploadPreview((current) => (current ? { ...current, alreadyPublished: true } : current));
        }
        throw new Error(result.error ?? "No se pudo publicar el horario.");
      }

      setUploadNotice(
        `${result.replaced ? "Semana reemplazada" : "Horario publicado"}: ${result.employeeCount ?? 0} personas, ${formatDateRange(result.weekStartDate ?? "", result.weekEndDate ?? "")}.`,
      );
      if (result.cleanupWarning) setUploadNotice((message) => `${message} ${result.cleanupWarning}`);
      setWeekRangeFilter("all");
      setSelectedBranch("all");
      if (result.scheduleId) {
        setSelectedScheduleId(result.scheduleId);
      }
      setScheduleRefresh((current) => current + 1);
      setAdminRefresh((current) => current + 1);
      closeUploader();
    } catch (error: unknown) {
      setUploadMessage(error instanceof Error ? error.message : "No se pudo publicar el horario.");
    } finally {
      setUploading(false);
    }
  }

  function renderAgenda(person: Employee, isLookup = false) {
    return (
      <div className="agenda-with-filter">
        {renderDayFilter()}
        <div className={`agenda-list ${isLookup ? "lookup-agenda" : ""}`}>
          {visibleDays.map((day) => {
            const shift = person.shifts[day.key];
            const isDayOff = shift?.isDayOff ?? false;
            const labelSource = isDayOff ? shift?.dayLabel ?? "LIB" : shift?.dayLabel;
            const labelSummary = labelSource ? formatDayLabelSummary(labelSource) : "";
            const tooltip = labelSource ? getDayLabelTooltip(labelSource) : undefined;
            const titleText = !shift
              ? "Sin turno asignado"
              : isDayOff
                ? labelSummary || "Descanso"
                : labelSummary || "Turno asignado";
            const subText = !shift
              ? "Sin turno"
              : isDayOff
                ? "Evento / ausencia del día"
                : formatShiftRangeOnly(shift);
            const statusText = !shift ? "Pendiente" : isDayOff ? labelSummary || "Descanso" : labelSummary || "Turno";

            return (
              <article className={`agenda-day ${isDayOff ? "agenda-day-off" : ""}`} key={`${person.id}-agenda-${day.key}`}>
                <div className="agenda-date">
                  <span>{day.weekday}</span>
                  <strong>{day.dayNumber}</strong>
                </div>
                <div className="agenda-event" title={tooltip}>
                  <strong className="agenda-title-row">
                    <span>{titleText}</span>
                    {shift && labelSource && renderCodeBadges(labelSource)}
                  </strong>
                  <span>{subText}</span>
                </div>
                <span className={`agenda-status ${isDayOff ? "rest-status" : ""}`} title={tooltip}>
                  {statusText}
                </span>
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  function handleJumpToCurrentWeek() {
    setWeekRangeFilter("all");
    setSelectedBranch("all");
    setSelectedScheduleId(currentOrLatestScheduleId);
  }

  function renderWeekHistoryBar(isMobile = false) {
    if (schedulesLoading && schedulesList.length === 0) {
      return (
        <section className={`week-history-bar ${isMobile ? "mobile-week-history" : ""}`} aria-label="Historial de semanas">
          <p className="no-schedule-message">Cargando historial de semanas…</p>
        </section>
      );
    }

    if (schedulesList.length === 0) {
      return (
        <section className={`week-history-bar empty-history ${isMobile ? "mobile-week-history" : ""}`} aria-label="Historial de semanas">
          <div className="week-history-empty">
            <strong>Sin historial de semanas</strong>
            <span>Todavía no hay semanas publicadas en Supabase.</span>
          </div>
        </section>
      );
    }

    const isViewingCurrent = Boolean(schedule && schedule.id === currentOrLatestScheduleId && weekRangeFilter !== "past");

    return (
      <section className={`week-history-bar ${isMobile ? "mobile-week-history" : ""}`} aria-label="Selector e historial de semanas">
        <div className="week-history-top">
          <div className="week-range-tabs" role="tablist" aria-label="Filtrar semanas por periodo">
            <button
              type="button"
              role="tab"
              aria-selected={weekRangeFilter === "all"}
              className={weekRangeFilter === "all" ? "selected" : ""}
              onClick={() => setWeekRangeFilter("all")}
            >
              Todas ({schedulesList.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={weekRangeFilter === "current"}
              className={weekRangeFilter === "current" ? "selected" : ""}
              onClick={() => setWeekRangeFilter("current")}
            >
              Actual
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={weekRangeFilter === "past"}
              className={weekRangeFilter === "past" ? "selected" : ""}
              onClick={() => setWeekRangeFilter("past")}
            >
              Semanas pasadas ({pastSchedulesCount})
            </button>
          </div>

          {!isViewingCurrent && currentOrLatestScheduleId && (
            <button type="button" className="week-current-jump" onClick={handleJumpToCurrentWeek}>
              Ir a semana actual
            </button>
          )}
        </div>

        {filteredSchedules.length === 0 ? (
          <div className="week-history-empty">
            <strong>No hay semanas pasadas registradas todavía.</strong>
            <span>Las semanas anteriores aparecerán aquí conforme se publiquen nuevos horarios.</span>
            <button type="button" className="cancel-button" onClick={handleJumpToCurrentWeek}>
              Ver semana actual
            </button>
          </div>
        ) : (
          <div className="week-history-controls">
            {branches.length > 1 && (
              <label className="week-branch-filter">
                <span>Sucursal</span>
                <select value={selectedBranch} onChange={(event) => setSelectedBranch(event.target.value)}>
                  <option value="all">Todas las sucursales</option>
                  {branches.map((branch) => (
                    <option key={branch} value={branch}>
                      {branch}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="week-selector-field">
              <span>Semana consultada</span>
              <select
                value={schedule?.id ?? ""}
                onChange={(event) => setSelectedScheduleId(event.target.value)}
                aria-label="Seleccionar semana publicada"
              >
                {filteredSchedules.map((item) => {
                  const frame = classifyScheduleTimeframe(item, currentOrLatestScheduleId, todayIso);
                  return (
                    <option key={item.id} value={item.id}>
                      {formatDateRange(item.week_start_date, item.week_end_date)} · {getTimeframeBadgeLabel(frame)} ({item.branch_name})
                    </option>
                  );
                })}
              </select>
            </label>

            <div className="week-nav-buttons">
              <button
                type="button"
                className="cancel-button"
                disabled={!previousWeekSchedule}
                onClick={() => previousWeekSchedule && setSelectedScheduleId(previousWeekSchedule.id)}
                title={previousWeekSchedule ? `Semana anterior: ${formatScheduleRange(previousWeekSchedule)}` : "No hay semana anterior"}
              >
                ← Anterior
              </button>
              <button
                type="button"
                className="cancel-button"
                disabled={!nextWeekSchedule}
                onClick={() => nextWeekSchedule && setSelectedScheduleId(nextWeekSchedule.id)}
                title={nextWeekSchedule ? `Semana siguiente: ${formatScheduleRange(nextWeekSchedule)}` : "Ya estás en la más reciente"}
              >
                Siguiente →
              </button>
            </div>
          </div>
        )}
      </section>
    );
  }

  function renderDayFilter(showStatusPills = false) {
    const totalInDay = dayPresence.workingCount + dayPresence.offCount;
    return (
      <div className="day-filter-group">
        <label className="day-filter">
          <span>Mostrar</span>
          <select value={effectiveDayKey} onChange={(event) => setSelectedDayKey(event.target.value)} disabled={!schedule}>
            <option value="all">Toda la semana</option>
            {days.map((day) => (
              <option key={day.key} value={day.key}>
                {day.weekday} {day.dayNumber}
              </option>
            ))}
          </select>
        </label>

        {showStatusPills && effectiveDayKey !== "all" && schedule && (
          <div className="day-presence-pills" role="group" aria-label="Filtrar por estado en el día seleccionado">
            <button
              type="button"
              className={`presence-chip presence-all ${effectiveDayStatus === "all" ? "selected" : ""}`}
              aria-pressed={effectiveDayStatus === "all"}
              onClick={() => setDayStatusFilter("all")}
            >
              <span>Todos</span>
              <span className="presence-count">{totalInDay}</span>
            </button>
            <button
              type="button"
              className={`presence-chip presence-working ${effectiveDayStatus === "working" ? "selected" : ""}`}
              aria-pressed={effectiveDayStatus === "working"}
              onClick={() => setDayStatusFilter("working")}
            >
              <span>Trabajan</span>
              <span className="presence-count">{dayPresence.workingCount}</span>
            </button>
            <button
              type="button"
              className={`presence-chip presence-off ${effectiveDayStatus === "off" ? "selected" : ""}`}
              aria-pressed={effectiveDayStatus === "off"}
              onClick={() => setDayStatusFilter("off")}
            >
              <span>Descansan</span>
              <span className="presence-count">{dayPresence.offCount}</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  function renderEmployeeDirectory(isMobile = false) {
    const selectedDetailsId = isMobile ? "mobile-directory-selected" : "directory-selected";
    return (
      <section className={`schedule-card employee-directory ${isMobile ? "mobile-directory" : ""}`} id={isMobile ? "mobile-personal" : "personal"}>
        <div className="schedule-heading directory-heading">
          <div>
            <h2>Directorio de personal</h2>
            <p>{schedule ? `${formatScheduleRange(schedule)} · ${filteredEmployees.length} personas` : "Horarios del equipo"}</p>
          </div>
          <label className="search-box directory-search">
            <Icon name="search" size={17} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Nombre o área"
              aria-label="Buscar personas por nombre o área"
            />
          </label>
        </div>

        <div className="directory-layout">
          <div className="directory-list">
            {scheduleLoading ? (
              <p className="no-schedule-message" role="status">Cargando el directorio y los horarios…</p>
            ) : !schedule ? (
              <p className="no-schedule-message">Todavía no hay una semana publicada para consultar horarios.</p>
            ) : employeeGroups.length ? (
              <div className="directory-groups">
                {employeeGroups.map((group) => (
                  <section className="directory-group" key={group.initial} aria-label={`Personas con ${group.initial}`}>
                    <h3>{group.initial}</h3>
                    <ul>
                      {group.people.map((person) => (
                        <li key={person.id}>
                          <button
                            type="button"
                            className={`directory-person ${selectedEmployeeId === person.id ? "selected" : ""}`}
                            aria-pressed={selectedEmployeeId === person.id}
                            onClick={() => {
                              setSelectedEmployeeId(person.id);
                              window.setTimeout(
                                () => document.getElementById(selectedDetailsId)?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
                                50,
                              );
                            }}
                          >
                            <span className="person-avatar">{person.initials}</span>
                            <span className="directory-person-copy">
                              <strong>{person.name}</strong>
                              <span>
                                {getEmployeeRoleLabel(person.role)}
                                {effectiveDayKey !== "all" && (
                                  <>
                                    {" · "}
                                    {person.shifts[effectiveDayKey] && !person.shifts[effectiveDayKey].isDayOff
                                      ? `Trabaja (${formatShiftRangeOnly(person.shifts[effectiveDayKey])})`
                                      : formatDayLabelSummary(person.shifts[effectiveDayKey]?.dayLabel ?? "LIB") || "Descansa"}
                                  </>
                                )}
                              </span>
                            </span>
                            <Icon name="chevron" size={16} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            ) : (
              <div className="no-schedule-message search-empty-state">
                <strong>{query ? `No encontramos personas con “${query}”.` : "No hay personal registrado en esta semana."}</strong>
                {query && (
                  <span>
                    Prueba con parte del nombre o cambia el orden. Puedes usar acentos o no.
                  </span>
                )}
                {employeeSearchSuggestions.length > 0 && (
                  <div className="search-suggestions">
                    <span>Resultados cercanos:</span>
                    {employeeSearchSuggestions.map((person) => (
                      <button
                        type="button"
                        key={person.id}
                        onClick={() => {
                          setQuery(person.name);
                          setSelectedEmployeeId(person.id);
                        }}
                      >
                        {person.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <section className="directory-selected" id={selectedDetailsId} aria-live="polite">
            {selectedEmployee && schedule ? (
              <>
                <div className="directory-selected-heading">
                  <span className="person-avatar">{selectedEmployee.initials}</span>
                  <div className="person-copy">
                    <strong>{selectedEmployee.name}</strong>
                    <span>{getEmployeeRoleLabel(selectedEmployee.role)} · {formatScheduleRange(schedule)}</span>
                  </div>
                  <button
                    type="button"
                    className="directory-close"
                    aria-label="Cerrar horario seleccionado"
                    onClick={() => setSelectedEmployeeId(null)}
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
                {renderAgenda(selectedEmployee, true)}
              </>
            ) : (
              <p className="directory-placeholder">
                Selecciona a una persona del directorio para consultar su horario.
              </p>
            )}
          </section>
        </div>
      </section>
    );
  }

  function renderMobileWeeklySchedule() {
    return (
      <section className="mobile-weekly-card" aria-labelledby="mobile-weekly-title">
        <div className="mobile-weekly-heading">
          <div>
            <h2 id="mobile-weekly-title">Horario semanal</h2>
            <p>{schedule ? `${formatScheduleRange(schedule)} · ${schedule.branch_name}` : "Sin semana publicada"}</p>
          </div>
          <span>{filteredEmployees.length} personas</span>
        </div>

        <div className="mobile-weekly-tools">
          <label className="search-box">
            <Icon name="search" size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar persona..."
              aria-label="Buscar persona en el horario semanal"
            />
          </label>
          {renderDayFilter(true)}
        </div>

        {scheduleLoading ? (
          <p className="no-schedule-message" role="status">Cargando horarios…</p>
        ) : !schedule ? (
          <p className="no-schedule-message">Todavía no hay una semana publicada.</p>
        ) : (
          <div className="mobile-weekly-scroll" tabIndex={0} aria-label="Tabla semanal, desplaza horizontalmente para ver todos los días">
            <table className="mobile-weekly-table">
              <thead>
                <tr>
                  <th>PERSONA</th>
                  {visibleDays.map((day) => (
                    <th key={day.key}>
                      {day.weekday}
                      <span>{day.dayNumber}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.map((person) => (
                  <tr key={person.id}>
                    <th scope="row">
                      <span className="mobile-weekly-person">
                        <span className="person-avatar">{person.initials}</span>
                        <span>
                          <strong>{person.name}</strong>
                          <small>{getEmployeeRoleLabel(person.role)}</small>
                        </span>
                      </span>
                    </th>
                    {visibleDays.map((day) => (
                      <td key={`${person.id}-${day.key}`}>{renderShiftPill(person.shifts[day.key])}</td>
                    ))}
                  </tr>
                ))}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td className="mobile-weekly-empty" colSpan={visibleDays.length + 1}>
                      {query ? `No encontramos personas con “${query}”.` : "No hay turnos para este día."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <p className="mobile-weekly-help">Desliza hacia los lados para consultar todos los días.</p>
      </section>
    );
  }

  if (!hasSupabaseConfig) {
    return <AuthScreen mode={authMode} loading={false} busy={false} configured={false} error="" notice="" onModeChange={setAuthMode} onSubmit={handleAuthSubmit} />;
  }

  if (!session) {
    return (
      <AuthScreen
        mode={authMode}
        loading={authLoading}
        busy={authBusy}
        configured
        error={authError}
        notice={authNotice}
        onModeChange={(mode) => {
          setAuthMode(mode);
          setAuthError("");
          setAuthNotice("");
        }}
        onSubmit={handleAuthSubmit}
      />
    );
  }

  const effectiveRole = accessContext?.effectiveRole ?? "unlinked";
  const permissions = accessContext?.permissions;
  const canViewTeam = Boolean(permissions?.view_team_schedules);
  const canPublish = Boolean(permissions?.publish_schedules);
  const canManageUsers = Boolean(permissions?.manage_users);
  const canViewCoupons = Boolean(permissions?.view_coupons);
  const canManageCoupons = Boolean(permissions?.manage_coupons);
  const canViewAllCoupons = effectiveRole === "admin" || effectiveRole === "manager";
  const employeeNames = Object.fromEntries(
    employees.map((person) => [person.id, person.name]),
  ) as Record<string, string>;
  const couponEmployees = employees.map((person) => ({ id: person.id, fullName: person.name }));
  const sessionFullName =
    typeof session.user.user_metadata?.full_name === "string" && session.user.user_metadata.full_name.trim()
      ? session.user.user_metadata.full_name.trim()
      : null;
  const activeDisplayName = linkedEmployee?.fullName ?? accessContext?.user.fullName ?? sessionFullName ?? session.user.email ?? "Usuario";

  const breadcrumbLabel =
    activeSection === "admin"
      ? "Administración de usuarios"
      : activeSection === "permissions"
        ? "Permisos y perfil"
        : activeSection === "coupons"
          ? "Mis cupones"
        : "Horario semanal";

  return (
    <main className="app-shell">
      {menuOpen && (
        <button
          type="button"
          className="mobile-menu-backdrop"
          aria-label="Cerrar menú"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside id="app-navigation" className={`sidebar ${menuOpen ? "menu-open" : ""}`}>
        <button
          type="button"
          className="sidebar-close"
          aria-label="Cerrar menú"
          onClick={() => setMenuOpen(false)}
        >
          <Icon name="close" size={18} />
        </button>
        <a className="brand" href="#" aria-label="Turno, inicio" onClick={(event) => {
          event.preventDefault();
          setActiveSection("schedules");
          setMenuOpen(false);
        }}>
          <span className="brand-mark">T</span>
          <span className="brand-copy">
            <strong>turno</strong>
            <small>CONTROL DE HORARIOS</small>
          </span>
        </a>

        <div className="nav-caption">MENÚ PRINCIPAL</div>
        <nav className="sidebar-nav" aria-label="Menú principal">
          <button
            type="button"
            className={`nav-link nav-button ${activeSection === "schedules" ? "active" : ""}`}
            onClick={() => {
              setActiveSection("schedules");
              setMenuOpen(false);
            }}
          >
            <Icon name="grid" /> <span className="nav-label">Horario semanal</span>
          </button>
          {canViewTeam && (
            <a className="nav-link" href="#personal" onClick={() => {
              setActiveSection("schedules");
              setMenuOpen(false);
            }}>
              <Icon name="users" /> <span className="nav-label">Personal</span> <span className="nav-count">{weekEmployees.length || employees.length}</span>
            </a>
          )}
          {canViewCoupons && (
            <button
              type="button"
              className={`nav-link nav-button ${activeSection === "coupons" ? "active" : ""}`}
              onClick={() => {
                setActiveSection("coupons");
                setMenuOpen(false);
              }}
            >
              <Icon name="ticket" /> <span className="nav-label">Mis cupones</span>
            </button>
          )}
          {canManageUsers && (
            <button
              type="button"
              className={`nav-link nav-button ${activeSection === "admin" ? "active" : ""}`}
              onClick={() => {
                setActiveSection("admin");
                setMenuOpen(false);
              }}
            >
              <Icon name="shield" /> <span className="nav-label">Usuarios y roles</span>
            </button>
          )}
        </nav>

        <div className="sidebar-bottom">
          {canPublish && (
            <div className="help-card">
              <span className="help-icon">
                <Icon name="calendar" size={17} />
              </span>
              <strong>¿Un horario nuevo?</strong>
              <p>Analiza y publica el horario de la próxima semana.</p>
              <button
                type="button"
                className="help-action"
                onClick={() => {
                  setShowUploader(true);
                  setUploadNotice("");
                  setMenuOpen(false);
                }}
              >
                Cargar PDF <Icon name="arrow" size={14} />
              </button>
            </div>
          )}

          <button
            type="button"
            className={`nav-link nav-button settings-link ${activeSection === "permissions" ? "active" : ""}`}
            onClick={() => {
              setActiveSection("permissions");
              setMenuOpen(false);
            }}
          >
            <Icon name="settings" /> <span className="nav-label">Permisos y perfil</span>
          </button>

          <div className="profile">
            <div className="profile-avatar">{getInitials(activeDisplayName)}</div>
            <div className="profile-copy">
              <strong>{activeDisplayName}</strong>
              <small>{ROLE_LABELS[effectiveRole]}</small>
            </div>
            <button className="profile-menu" aria-label="Cerrar sesión" type="button" onClick={() => void handleSignOut()}>
              Salir
            </button>
          </div>
        </div>
      </aside>

      <section className="main-panel" id="horario">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Panel</span>
            <Icon name="chevron" size={14} />
            <strong>{breadcrumbLabel}</strong>
          </div>
          <div className="topbar-right">
            {accessContext && <RoleBadge role={effectiveRole} />}
            <span className="store-status">
              <span className="status-dot" /> {session.user.email}
            </span>
            <div className="top-avatar">{getInitials(activeDisplayName)}</div>
          </div>
        </header>

        <div className="content desktop-content">
          {authError && <p className="auth-feedback auth-feedback-error" role="alert">{authError}</p>}
          {accessError && <p className="auth-feedback auth-feedback-error" role="alert">{accessError}</p>}
          {claimNotice && <p className="auth-feedback auth-feedback-success" role="status">{claimNotice}</p>}
          {accessContext && !accessContext.schemaReady && (
            <p className="auth-feedback auth-feedback-error" role="alert">
              Tu base de datos aún no tiene la tabla user_profiles ni las políticas RLS actualizadas. Ejecuta supabase/schema.sql en Supabase SQL Editor.
            </p>
          )}

          {!accessContext ? (
            <section className="my-schedule-card">
              <div className="personal-card-heading">
                <span className="personal-icon"><Icon name="user" size={17} /></span>
                <div>
                  <h2>{accessLoading ? "Verificando tu acceso…" : "No pudimos cargar tu perfil de acceso"}</h2>
                  <p>{accessLoading ? "Consultando tu rol y empleado vinculado en Supabase." : "Revisa la conexión con Supabase y que supabase/schema.sql esté actualizado."}</p>
                </div>
              </div>
              {!accessLoading && (
                <button type="button" className="primary-button" onClick={() => setAccessRefresh((current) => current + 1)}>
                  Reintentar
                </button>
              )}
            </section>
          ) : activeSection === "coupons" && canViewCoupons ? (
            <>
              <div className="intro-row">
                <div>
                  <div className="eyebrow"><span className="eyebrow-dot" /> BENEFICIOS ASIGNADOS</div>
                  <h1>{canViewAllCoupons ? "Cupones del equipo" : "Mis cupones"}</h1>
                  <p className="subtitle">Consulta vigencias, condiciones y el estado de tus beneficios.</p>
                </div>
              </div>
              <CouponsPanel
                coupons={coupons}
                employeeNames={employeeNames}
                loading={couponsLoading}
                error={couponsError}
                canViewAll={canViewAllCoupons}
                canManage={canManageCoupons}
                employees={couponEmployees}
                busy={couponBusy}
                notice={couponNotice}
                actionError={couponActionError}
                onRetry={() => setCouponRefresh((current) => current + 1)}
                onSave={handleCouponSave}
                onDelete={handleCouponDelete}
              />
            </>
          ) : activeSection === "admin" && canManageUsers ? (
            <>
              <div className="intro-row">
                <div>
                  <div className="eyebrow"><span className="eyebrow-dot" /> ADMINISTRACIÓN</div>
                  <h1>Usuarios, roles y vinculación</h1>
                  <p className="subtitle">Controla quién puede ver, publicar horarios y administrar cuentas vinculadas.</p>
                </div>
              </div>
              <AdminUsersPanel
                currentUserId={accessContext.user.id}
                users={adminUsers}
                employees={adminEmployees}
                loading={adminLoading}
                error={adminError}
                notice={adminNotice}
                onRefresh={() => setAdminRefresh((current) => current + 1)}
                onAction={handleAdminAction}
              />
            </>
          ) : activeSection === "permissions" && accessContext ? (
            <>
              <div className="intro-row">
                <div>
                  <div className="eyebrow"><span className="eyebrow-dot" /> CONTROL DE ACCESO</div>
                  <h1>Permisos y perfil activo</h1>
                  <p className="subtitle">Revisa tu rol asignado, tu empleado vinculado y la matriz de permisos.</p>
                </div>
              </div>
              <PermissionMatrixSection activeRole={effectiveRole} accessContext={accessContext} />
            </>
          ) : (
            <>
              <div className="intro-row">
                <div>
                  <div className="eyebrow"><span className="eyebrow-dot" /> SEMANA ACTUAL</div>
                  <h1>Horario semanal</h1>
                  <p className="subtitle">
                    {canViewTeam
                      ? "Consulta tu agenda vinculada y los turnos de tu equipo en un solo lugar."
                      : "Vincula tu cuenta a tu registro de empleado para consultar tus horarios."}
                  </p>
                </div>
                {canPublish && (
                  <button
                    className="primary-button"
                    type="button"
                    onClick={() => {
                      setShowUploader(true);
                      setUploadNotice("");
                    }}
                  >
                    <Icon name="upload" size={17} /> Cargar horario PDF
                  </button>
                )}
              </div>

              {scheduleError && <p className="auth-feedback auth-feedback-error" role="alert">No se pudieron cargar los datos de Supabase: {scheduleError}</p>}
              {uploadNotice && <p className="auth-feedback auth-feedback-success" role="status">{uploadNotice}</p>}

              {!canViewTeam && accessContext ? (
                <ClaimEmployeePanel
                  userEmail={accessContext.user.email}
                  userFullName={accessContext.user.fullName}
                  effectiveRole={effectiveRole}
                  unclaimedEmployees={unclaimedEmployees}
                  loading={unclaimedLoading}
                  busy={claimBusy}
                  error={claimError}
                  onClaim={handleClaimEmployee}
                />
              ) : (
                <>
                  {renderWeekHistoryBar(false)}

                  <section className="my-schedule-card">
                    <div className="personal-card-heading">
                      <span className="personal-icon"><Icon name="user" size={17} /></span>
                      <div>
                        <div className="claim-badges">
                          <h2>Mi horario</h2>
                          <RoleBadge role={effectiveRole} />
                          {selectedTimeframe && (
                            <span className={`timeframe-badge timeframe-${selectedTimeframe}`}>
                              {getTimeframeBadgeLabel(selectedTimeframe)}
                            </span>
                          )}
                        </div>
                        <p>
                          {linkedEmployee
                            ? "Identificado automáticamente mediante tu cuenta vinculada en Supabase."
                            : "Tu cuenta aún no tiene un registro de empleado vinculado."}
                        </p>
                      </div>
                    </div>

                    {linkedEmployee ? (
                      <>
                        <div className="saved-profile">
                          <div className="person-avatar">{employee?.initials ?? getInitials(linkedEmployee.fullName)}</div>
                          <div className="person-copy">
                            <strong>{linkedEmployee.fullName}</strong>
                            <span>
                              {getEmployeeRoleLabel(linkedEmployee.role ?? employee?.role ?? "Personal")} · {formatScheduleRange(schedule)}
                            </span>
                          </div>
                          <span className="linked-pill">Cuenta vinculada</span>
                        </div>
                        <div className="desktop-personal-agenda">
                          {scheduleLoading ? (
                            <p className="no-schedule-message">Cargando horario…</p>
                          ) : employee && schedule && Object.keys(employee.shifts).length > 0 ? (
                            renderAgenda(employee)
                          ) : (
                            <p className="no-schedule-message">
                              {schedule
                                ? `No hay un horario registrado para ${linkedEmployee.fullName} en la semana del ${formatScheduleRange(schedule)}.`
                                : "Todavía no hay una semana disponible para mostrar."}
                            </p>
                          )}
                        </div>
                      </>
                    ) : (
                      accessContext && (
                        <ClaimEmployeePanel
                          userEmail={accessContext.user.email}
                          userFullName={accessContext.user.fullName}
                          effectiveRole={effectiveRole}
                          unclaimedEmployees={unclaimedEmployees}
                          loading={unclaimedLoading}
                          busy={claimBusy}
                          error={claimError}
                          compact
                          onClaim={handleClaimEmployee}
                        />
                      )
                    )}
                    <div className="privacy-hint">
                      <Icon name="lock" size={13} /> La identidad y los permisos se validan directamente en Supabase mediante tu sesión y rol.
                    </div>
                  </section>

                  <section className="summary-grid" aria-label="Resumen de la semana">
                    <article className="summary-card">
                      <div className="summary-top"><span className="summary-label">SEMANA DEL</span><span className="summary-icon calendar-bg"><Icon name="calendar" size={18} /></span></div>
                      <strong className="summary-value">{formatScheduleRange(schedule)}</strong>
                      <span className="summary-note">
                        {schedule && selectedTimeframe ? (
                          <>
                            <span className={selectedTimeframe === "past" ? "history-dot" : "live-dot"} />{" "}
                            {getTimeframeBadgeLabel(selectedTimeframe)}
                          </>
                        ) : (
                          "Sin semana seleccionada"
                        )}
                      </span>
                    </article>
                    <article className="summary-card">
                      <div className="summary-top"><span className="summary-label">PERSONAL</span><span className="summary-icon people-bg"><Icon name="users" size={18} /></span></div>
                      <strong className="summary-value">{weekEmployees.length} <small>personas</small></strong>
                      <span className="summary-note">En esta semana</span>
                    </article>
                    <article className="summary-card">
                      <div className="summary-top"><span className="summary-label">TURNOS ASIGNADOS</span><span className="summary-icon shift-bg"><Icon name="clock" size={18} /></span></div>
                      <strong className="summary-value">{weekEmployees.reduce((total, person) => total + Object.values(person.shifts).filter((shift) => !shift.isDayOff).length, 0)} <small>turnos</small></strong>
                      <span className="summary-note">En la semana consultada</span>
                    </article>
                    <article className="summary-card">
                      <div className="summary-top"><span className="summary-label">ÚLTIMA ACTUALIZACIÓN</span><span className="summary-icon update-bg"><Icon name="check" size={18} /></span></div>
                      <strong className="summary-value date-value">{formatDateTime(schedule?.created_at ?? null)}</strong>
                      <span className="summary-note">{schedule?.original_filename ?? "Última actualización"}</span>
                    </article>
                  </section>

                  {canViewTeam && renderEmployeeDirectory()}

                  <section className="schedule-card" id="team-schedule">
                    <div className="schedule-heading">
                      <div>
                        <h2>Turnos del equipo</h2>
                        <p>{schedule ? `${formatScheduleRange(schedule)} · ${schedule.branch_name}` : "Sin semana seleccionada"}</p>
                      </div>
                      <div className="schedule-actions">
                        <label className="search-box">
                          <Icon name="search" size={17} />
                          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar persona..." aria-label="Buscar persona" />
                        </label>
                        {renderDayFilter(true)}
                      </div>
                    </div>

                    <div className="table-scroll">
                      <table className="schedule-table">
                        <thead>
                          <tr>
                            <th className="person-column">PERSONA</th>
                            {visibleDays.map((day) => (
                              <th key={day.key}>
                                {day.weekday}
                                <span>{day.dayNumber}</span>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {scheduleLoading && (
                            <tr>
                              <td className="empty-row" colSpan={days.length + 1}>Cargando horarios desde Supabase…</td>
                            </tr>
                          )}
                          {!scheduleLoading &&
                            schedule &&
                            filteredEmployees.map((person) => (
                              <tr key={person.id}>
                                <td className="person-cell">
                                  <div className="person-avatar">{person.initials}</div>
                                  <div className="person-copy">
                                    <strong>{person.name}</strong>
                                    <span>{getEmployeeRoleLabel(person.role)}</span>
                                  </div>
                                </td>
                                {visibleDays.map((day) => (
                                  <td key={`${person.id}-${day.key}`}>{renderShiftPill(person.shifts[day.key])}</td>
                                ))}
                              </tr>
                            ))}
                          {!scheduleLoading && filteredEmployees.length === 0 && (
                            <tr>
                              <td className="empty-row" colSpan={visibleDays.length + 1}>
                                {query ? (
                                  <span className="table-empty-search">
                                    <strong>No encontramos personas con “{query}”.</strong>
                                    {employeeSearchSuggestions.length > 0 && (
                                      <span>
                                        ¿Quisiste decir?{" "}
                                        {employeeSearchSuggestions.map((person, index) => (
                                          <button type="button" key={person.id} onClick={() => setQuery(person.name)}>
                                            {person.name}{index < employeeSearchSuggestions.length - 1 ? ", " : ""}
                                          </button>
                                        ))}
                                      </span>
                                    )}
                                  </span>
                                ) : schedule ? "No hay personas registradas para mostrar." : "No hay horarios publicados en Supabase."}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    <div className="table-footer">
                      <span>
                        Mostrando <strong>{filteredEmployees.length}</strong> de {weekEmployees.length} personas
                      </span>
                      <button
                        type="button"
                        className="view-all"
                        onClick={() => {
                          setQuery("");
                          setSelectedDayKey("all");
                          setDayStatusFilter("all");
                        }}
                      >
                        Ver todo el equipo <Icon name="arrow" size={14} />
                      </button>
                    </div>
                  </section>
                </>
              )}

              <footer className="page-footer">
                <span>Los horarios se renuevan cada semana.</span>
                <span>Consulta protegida con RLS en Supabase</span>
              </footer>
            </>
          )}
        </div>

        <div className="mobile-content">
          {authError && <p className="auth-feedback auth-feedback-error mobile-auth-error" role="alert">{authError}</p>}
          {accessError && <p className="auth-feedback auth-feedback-error mobile-auth-error" role="alert">{accessError}</p>}
          {scheduleError && <p className="auth-feedback auth-feedback-error mobile-auth-error" role="alert">No se pudieron cargar los datos de Supabase: {scheduleError}</p>}
          {uploadNotice && <p className="auth-feedback auth-feedback-success mobile-auth-error" role="status">{uploadNotice}</p>}
          {claimNotice && <p className="auth-feedback auth-feedback-success mobile-auth-error" role="status">{claimNotice}</p>}

          <header className="mobile-header">
            <button
              type="button"
              className="mobile-menu-toggle"
              aria-label="Abrir menú"
              aria-expanded={menuOpen}
              aria-controls="app-navigation"
              onClick={() => setMenuOpen(true)}
            >
              <span className="hamburger-lines" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </button>
            <a className="brand mobile-brand" href="#" aria-label="Turno, inicio" onClick={(event) => { event.preventDefault(); setActiveSection("schedules"); }}>
              <span className="brand-mark">T</span>
              <span className="brand-copy">
                <strong>turno</strong>
                <small>{ROLE_LABELS[effectiveRole].toUpperCase()}</small>
              </span>
            </a>
          </header>

          <div className="mobile-page">
            {!accessContext ? (
              <section className="my-schedule-card">
                <h2>{accessLoading ? "Verificando perfil y permisos…" : "No pudimos cargar tu perfil"}</h2>
                <p className="no-schedule-message">
                  {accessLoading ? "Consultando tu rol y empleado vinculado en Supabase." : "Verifica que supabase/schema.sql esté actualizado en Supabase."}
                </p>
                {!accessLoading && (
                  <button type="button" className="primary-button" onClick={() => setAccessRefresh((current) => current + 1)}>
                    Reintentar
                  </button>
                )}
              </section>
            ) : activeSection === "coupons" && canViewCoupons ? (
              <>
                <div className="eyebrow"><span className="eyebrow-dot" /> BENEFICIOS ASIGNADOS</div>
                <h1>{canViewAllCoupons ? "Cupones del equipo" : "Mis cupones"}</h1>
                <p className="mobile-subtitle">Consulta vigencias, condiciones y estados.</p>
                <CouponsPanel
                  coupons={coupons}
                  employeeNames={employeeNames}
                  loading={couponsLoading}
                  error={couponsError}
                  canViewAll={canViewAllCoupons}
                  canManage={canManageCoupons}
                  employees={couponEmployees}
                  busy={couponBusy}
                  notice={couponNotice}
                  actionError={couponActionError}
                  onRetry={() => setCouponRefresh((current) => current + 1)}
                  onSave={handleCouponSave}
                  onDelete={handleCouponDelete}
                />
              </>
            ) : activeSection === "admin" && canManageUsers ? (
              <>
                <div className="eyebrow"><span className="eyebrow-dot" /> ADMINISTRACIÓN</div>
                <h1>Usuarios y roles</h1>
                <p className="mobile-subtitle">Gestiona roles y vínculos de cuentas.</p>
                <AdminUsersPanel
                  currentUserId={accessContext.user.id}
                  users={adminUsers}
                  employees={adminEmployees}
                  loading={adminLoading}
                  error={adminError}
                  notice={adminNotice}
                  onRefresh={() => setAdminRefresh((current) => current + 1)}
                  onAction={handleAdminAction}
                />
              </>
            ) : activeSection === "permissions" && accessContext ? (
              <>
                <div className="eyebrow"><span className="eyebrow-dot" /> CONTROL DE ACCESO</div>
                <h1>Mi rol y permisos</h1>
                <p className="mobile-subtitle">Consulta qué puede hacer tu cuenta.</p>
                <PermissionMatrixSection activeRole={effectiveRole} accessContext={accessContext} />
              </>
            ) : (
              <>
                <div className="eyebrow"><span className="eyebrow-dot" /> TU AGENDA SEMANAL</div>
                <h1>{linkedEmployee ? `Hola, ${linkedEmployee.fullName.split(" ")[0]}` : "Tu horario"}</h1>
                <p className="mobile-subtitle">Consulta tus turnos sin abrir el PDF.</p>
                {canPublish && (
                  <button
                    type="button"
                    className="primary-button mobile-upload-button"
                    onClick={() => {
                      setShowUploader(true);
                      setUploadNotice("");
                    }}
                  >
                    <Icon name="upload" size={17} /> Cargar horario PDF
                  </button>
                )}

                {!canViewTeam && accessContext ? (
                  <ClaimEmployeePanel
                    userEmail={accessContext.user.email}
                    userFullName={accessContext.user.fullName}
                    effectiveRole={effectiveRole}
                    unclaimedEmployees={unclaimedEmployees}
                    loading={unclaimedLoading}
                    busy={claimBusy}
                    error={claimError}
                    onClaim={handleClaimEmployee}
                  />
                ) : (
                  <>
                    {renderWeekHistoryBar(true)}

                    <section className="mobile-week-card">
                      <div className="mobile-week-top">
                        <span className="summary-icon calendar-bg"><Icon name="calendar" size={17} /></span>
                        <span className="week-live">
                          {schedule && selectedTimeframe ? (
                            <>
                              <span className={selectedTimeframe === "past" ? "history-dot" : "live-dot"} />{" "}
                              {getTimeframeBadgeLabel(selectedTimeframe).toUpperCase()}
                            </>
                          ) : (
                            "SIN SEMANA DISPONIBLE"
                          )}
                        </span>
                      </div>
                      <strong>{formatScheduleRange(schedule)}</strong>
                      <span>
                        {schedule
                          ? `${schedule.branch_name} · ${getEmployeeRoleLabel(linkedEmployee?.role ?? employee?.role ?? ROLE_LABELS[effectiveRole])}`
                          : "Selecciona o publica una semana para ver turnos"}
                      </span>
                    </section>

                    <section className="mobile-agenda-section" id="mobile-my-schedule">
                      <div className="mobile-section-heading">
                        <div>
                          <h2>Mi agenda</h2>
                          <p>{linkedEmployee ? linkedEmployee.fullName : "Sin empleado vinculado"}</p>
                        </div>
                      </div>
                      {linkedEmployee ? (
                        scheduleLoading ? (
                          <p className="no-schedule-message">Cargando horario…</p>
                        ) : employee && schedule && Object.keys(employee.shifts).length > 0 ? (
                          renderAgenda(employee)
                        ) : (
                          <p className="no-schedule-message">
                            {schedule
                              ? `No hay un horario registrado para ${linkedEmployee.fullName} en la semana del ${formatScheduleRange(schedule)}.`
                              : "Todavía no hay una semana disponible para mostrar."}
                          </p>
                        )
                      ) : (
                        accessContext && (
                          <ClaimEmployeePanel
                            userEmail={accessContext.user.email}
                            userFullName={accessContext.user.fullName}
                            effectiveRole={effectiveRole}
                            unclaimedEmployees={unclaimedEmployees}
                            loading={unclaimedLoading}
                            busy={claimBusy}
                            error={claimError}
                            compact
                            onClaim={handleClaimEmployee}
                          />
                        )
                      )}
                    </section>

                    {canViewTeam && renderMobileWeeklySchedule()}
                    {canViewTeam && renderEmployeeDirectory(true)}
                    <p className="mobile-data-note">
                      <Icon name="lock" size={13} /> Tu horario se muestra según tu cuenta vinculada en Supabase; el PDF original no se abre en esta vista.
                    </p>
                  </>
                )}
              </>
            )}
          </div>

        </div>
      </section>

      {showUploader && canPublish && (
        <div className="modal-backdrop">
          <section className="upload-modal" role="dialog" aria-modal="true" aria-labelledby="upload-title">
            <button type="button" className="modal-close" aria-label="Cerrar" disabled={uploading} onClick={closeUploader}>
              <Icon name="close" size={18} />
            </button>
            <span className="modal-icon"><Icon name="upload" size={21} /></span>
            <h2 id="upload-title">Subir horario semanal</h2>
            <p>El PDF se analizará aquí y solo se publicará después de que revises la vista previa.</p>

            <input ref={fileInput} className="visually-hidden" type="file" accept="application/pdf,.pdf" onChange={handlePdfSelection} />
            <button type="button" className="drop-zone" disabled={uploading} onClick={() => fileInput.current?.click()}>
              <span className="drop-icon"><Icon name="file" size={21} /></span>
              <strong>{selectedPdf?.name ?? "Elegir PDF semanal"}</strong>
              <span>{selectedPdf ? `${(selectedPdf.size / 1024 / 1024).toFixed(2)} MB` : "Formato PDF · Máximo 4 MB"}</span>
            </button>

            {uploadPreview && (
              <div className="schedule-preview">
                <div className="preview-summary">
                  <strong>{uploadPreview.branchName}</strong>
                  <span>{formatDateRange(uploadPreview.weekStartDate, uploadPreview.weekEndDate)} · {uploadPreview.employees.length} personas · {uploadPreview.dates.length} días</span>
                  <span>El PDF se guardará en el bucket privado schedules.</span>
                </div>
                {uploadPreview.alreadyPublished && (
                  <p className="preview-warning" role="alert">Ya hay un horario para esta sucursal y semana. Publicar reemplazará sus turnos actuales.</p>
                )}
                <div className="preview-table-wrap">
                  <table className="preview-table">
                    <thead>
                      <tr>
                        <th>PERSONA</th>
                        {uploadPreview.dates.map((date) => (
                          <th key={date}>{formatPreviewDay(date)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {uploadPreview.employees.map((person) => (
                        <tr key={person.fullName}>
                          <td>{person.fullName}</td>
                          {person.shifts.map((shift) => (
                            <td key={`${person.fullName}-${shift.workDate}`}>{renderShiftPill(shift)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {uploadMessage && <p className="upload-error" role="alert">{uploadMessage}</p>}
            <p className="upload-admin-note">
              Solo cuentas con rol Administrador o Gerente pueden publicar. El archivo y los turnos no se guardan si el análisis falla.
            </p>
            <div className="modal-actions">
              <button type="button" className="cancel-button" disabled={uploading} onClick={closeUploader}>
                Cancelar
              </button>
              {!uploadPreview ? (
                <button type="button" className="primary-button" disabled={!selectedPdf || uploading} onClick={() => void handlePreviewSchedule()}>
                  {uploading ? "Analizando…" : "Analizar PDF"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="cancel-button"
                    disabled={uploading}
                    onClick={() => {
                      setUploadPreview(null);
                      setUploadMessage("");
                    }}
                  >
                    Cambiar PDF
                  </button>
                  <button type="button" className="primary-button" disabled={uploading} onClick={() => void handlePublishSchedule()}>
                    {uploading ? "Publicando…" : uploadPreview.alreadyPublished ? "Reemplazar semana" : "Publicar horario"}
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
