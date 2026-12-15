"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import Image from "next/image";

export type CouponRecord = {
  id: string;
  groupId: string;
  groupCount: number;
  employeeId: string;
  code: string;
  title: string;
  description: string | null;
  conditions: string | null;
  source: string;
  validFrom: string;
  validUntil: string;
  imageUrl: string | null;
  createdAt: string;
};

export type CouponEmployeeOption = {
  id: string;
  fullName: string;
};

type CouponStatus = "active" | "expired" | "upcoming";

function getCouponStatus(coupon: CouponRecord): CouponStatus {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const validFrom = new Date(`${coupon.validFrom}T00:00:00`);
  const validUntil = new Date(`${coupon.validUntil}T23:59:59`);
  if (today < validFrom) return "upcoming";
  if (today > validUntil) return "expired";
  return "active";
}

function formatDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const statusLabels: Record<CouponStatus, string> = {
  active: "Activo",
  expired: "Vencido",
  upcoming: "Próximamente",
};

export function CouponsPanel({
  coupons,
  employeeNames,
  loading,
  error,
  canViewAll,
  canManage,
  employees,
  busy,
  notice,
  actionError,
  onRetry,
  onSave,
  onDelete,
}: {
  coupons: CouponRecord[];
  employeeNames: Record<string, string>;
  loading: boolean;
  error: string;
  canViewAll: boolean;
  canManage: boolean;
  employees: CouponEmployeeOption[];
  busy: boolean;
  notice: string;
  actionError: string;
  onRetry: () => void;
  onSave: (formData: FormData, couponId?: string) => Promise<void>;
  onDelete: (couponId: string) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<CouponRecord | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null);
  const selectedCoupon = useMemo(
    () => coupons.find((coupon) => coupon.id === selectedId) ?? null,
    [coupons, selectedId],
  );

  useEffect(() => {
    if (!previewImage) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setPreviewImage(null);
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [previewImage]);

  if (loading) {
    return (
      <section className="coupons-state-card" role="status">
        <span className="coupon-state-icon">...</span>
        <h2>Cargando tus cupones</h2>
        <p>Estamos consultando los beneficios asignados a tu cuenta.</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="coupons-state-card coupons-error" role="alert">
        <span className="coupon-state-icon">!</span>
        <h2>No pudimos cargar los cupones</h2>
        <p>{error}</p>
        <button type="button" className="primary-button" onClick={onRetry}>
          Reintentar
        </button>
      </section>
    );
  }

  if (coupons.length === 0 && !formOpen) {
    return (
      <section className="coupons-state-card">
        <span className="coupon-state-icon">%</span>
        <h2>{canViewAll ? "No hay cupones registrados" : "Todavía no tienes cupones"}</h2>
        <p>
          {canViewAll
            ? "Cuando se asignen beneficios aparecerán aquí."
            : "Cuando te asignen un cupón, podrás consultarlo aquí con su vigencia y condiciones."}
        </p>
        {canManage && (
          <button type="button" className="primary-button" disabled={busy} onClick={() => setFormOpen(true)}>
            Crear primer cupón
          </button>
        )}
      </section>
    );
  }

  return (
    <div className="coupons-page">
      {canManage && (
        <div className="coupon-manager-toolbar">
          <div>
            <strong>Administración de cupones</strong>
            <span>Asigna imágenes, vigencias y condiciones a cada empleado.</span>
          </div>
          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={() => {
              setEditingCoupon(null);
              setFormOpen(true);
            }}
          >
            + Nuevo cupón
          </button>
        </div>
      )}
      {notice && <p className="auth-feedback auth-feedback-success coupon-manager-feedback" role="status">{notice}</p>}
      {actionError && <p className="auth-feedback auth-feedback-error coupon-manager-feedback" role="alert">{actionError}</p>}
      {formOpen && (
        <CouponForm
          coupon={editingCoupon}
          employees={employees}
          busy={busy}
          onCancel={() => {
            setFormOpen(false);
            setEditingCoupon(null);
          }}
          onSubmit={async (formData) => {
            await onSave(formData, editingCoupon?.id);
            setFormOpen(false);
            setEditingCoupon(null);
          }}
        />
      )}
      <div className="coupons-layout">
      <section className="coupons-list-card" aria-labelledby="coupon-list-title">
        <div className="coupons-list-heading">
          <div>
            <h2 id="coupon-list-title">{canViewAll ? "Cupones asignados" : "Tus cupones"}</h2>
            <p>{coupons.length} {coupons.length === 1 ? "beneficio disponible" : "beneficios registrados"}</p>
          </div>
          <span className="coupons-count">{coupons.length}</span>
        </div>

        <div className="coupon-list">
          {coupons.map((coupon) => {
            const status = getCouponStatus(coupon);
            return (
              <button
                type="button"
                className={`coupon-list-item ${selectedId === coupon.id ? "selected" : ""}`}
                key={coupon.id}
                aria-pressed={selectedId === coupon.id}
                onClick={() => setSelectedId(coupon.id)}
              >
                {coupon.imageUrl ? (
                  <button
                    type="button"
                    className="coupon-list-image-button"
                    aria-label={`Ampliar imagen del cupón ${coupon.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setPreviewImage({ url: coupon.imageUrl!, title: coupon.title });
                    }}
                  >
                    <Image
                      className="coupon-list-image"
                      loader={({ src }) => src}
                      src={coupon.imageUrl}
                      alt=""
                      width={46}
                      height={46}
                      unoptimized
                    />
                  </button>
                ) : (
                  <span className="coupon-list-image coupon-list-image-placeholder">%</span>
                )}
                <span className={`coupon-status coupon-status-${status}`}>{statusLabels[status]}</span>
                <span className="coupon-list-copy">
                  <strong>{coupon.title}</strong>
                  {canViewAll && (
                    <small>
                      {coupon.groupCount > 1
                        ? `Todos los empleados (${coupon.groupCount})`
                        : `Asignado a ${employeeNames[coupon.employeeId] ?? "empleado"}`}
                    </small>
                  )}
                </span>
                <span className="coupon-list-date">
                  <small>Válido hasta</small>
                  <strong>{formatDate(coupon.validUntil)}</strong>
                </span>
                <span className="coupon-chevron" aria-hidden="true">›</span>
              </button>
            );
          })}
        </div>
      </section>

      <aside className={`coupon-detail ${selectedCoupon ? "visible" : ""}`} aria-live="polite">
        {selectedCoupon ? (
          <>
            <div className="coupon-detail-top">
              <span className={`coupon-status coupon-status-${getCouponStatus(selectedCoupon)}`}>
                {statusLabels[getCouponStatus(selectedCoupon)]}
              </span>
              <button type="button" aria-label="Cerrar detalle" onClick={() => setSelectedId(null)}>
                ×
              </button>
            </div>
            <div className="coupon-detail-heading">
              {selectedCoupon.imageUrl ? (
                <button
                  type="button"
                  className="coupon-image-button"
                  aria-label={`Ampliar imagen del cupón ${selectedCoupon.title}`}
                  onClick={() => setPreviewImage({ url: selectedCoupon.imageUrl!, title: selectedCoupon.title })}
                >
                  <Image
                    className="coupon-image"
                    loader={({ src }) => src}
                    src={selectedCoupon.imageUrl}
                    alt={`Imagen del cupón ${selectedCoupon.title}`}
                    width={640}
                    height={360}
                    unoptimized
                  />
                  <span>Presiona para ampliar</span>
                </button>
              ) : (
                <span className="coupon-ticket-mark">%</span>
              )}
              <div>
                <h2>{selectedCoupon.title}</h2>
              </div>
              {previewImage && (
                <div className="coupon-image-modal" role="dialog" aria-modal="true" aria-label={`Imagen ampliada de ${previewImage.title}`}>
                  <button
                    type="button"
                    className="coupon-image-modal-backdrop"
                    aria-label="Cerrar imagen ampliada"
                    onClick={() => setPreviewImage(null)}
                  />
                  <div className="coupon-image-modal-content">
                    <div className="coupon-image-modal-heading">
                      <strong>{previewImage.title}</strong>
                      <button type="button" aria-label="Cerrar imagen ampliada" onClick={() => setPreviewImage(null)}>×</button>
                    </div>
                    <Image
                      loader={({ src }) => src}
                      src={previewImage.url}
                      alt={`Imagen ampliada del cupón ${previewImage.title}`}
                      width={1400}
                      height={1000}
                      unoptimized
                    />
                  </div>
                </div>
              )}
            </div>

            {getCouponStatus(selectedCoupon) === "expired" && (
              <p className="coupon-message coupon-message-expired">Este cupón venció el {formatDate(selectedCoupon.validUntil)}.</p>
            )}
            {selectedCoupon.description && <p className="coupon-description">{selectedCoupon.description}</p>}

            <dl className="coupon-details">
              <div>
                <dt>Vigencia</dt>
                <dd>{formatDate(selectedCoupon.validFrom)} – {formatDate(selectedCoupon.validUntil)}</dd>
              </div>
              <div>
                <dt>Fuente</dt>
                <dd>{selectedCoupon.source}</dd>
              </div>
              {canViewAll && (
                <div>
                  <dt>Asignado a</dt>
                  <dd>
                    {selectedCoupon.groupCount > 1
                      ? `Todos los empleados (${selectedCoupon.groupCount})`
                      : employeeNames[selectedCoupon.employeeId] ?? "Empleado"}
                  </dd>
                </div>
              )}
            </dl>

            <div className="coupon-conditions">
              <strong>Condiciones</strong>
              <p>{selectedCoupon.conditions ?? "Consulta las condiciones de uso con tu administrador."}</p>
            </div>
            {canManage && (
              <div className="coupon-admin-actions">
                <button
                  type="button"
                  className="cancel-button"
                  disabled={busy}
                  onClick={() => {
                    setEditingCoupon(selectedCoupon);
                    setFormOpen(true);
                  }}
                >
                  Editar
                </button>
                <button
                  type="button"
                  className="coupon-delete-button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`¿Eliminar el cupón ${selectedCoupon.title}?`)) {
                      void onDelete(selectedCoupon.id);
                    }
                  }}
                >
                  Eliminar
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="coupon-detail-placeholder">
            <span>%</span>
            <h2>Selecciona un cupón</h2>
            <p>Consulta aquí su vigencia, fuente y condiciones de uso.</p>
          </div>
        )}
      </aside>
      </div>
    </div>
  );
}

function CouponForm({
  coupon,
  employees,
  busy,
  onCancel,
  onSubmit,
}: {
  coupon: CouponRecord | null;
  employees: CouponEmployeeOption[];
  busy: boolean;
  onCancel: () => void;
  onSubmit: (formData: FormData) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const [assignment, setAssignment] = useState(
    coupon ? (coupon.groupCount > 1 ? "all" : "employee") : "all",
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      await onSubmit(new FormData(event.currentTarget));
    } catch (error: unknown) {
      setError(error instanceof Error ? error.message : "No se pudo guardar el cupón.");
    }
  }

  return (
    <form className="coupon-form" onSubmit={handleSubmit}>
      <div className="coupon-form-heading">
        <div>
          <h2>{coupon ? "Editar cupón" : "Nuevo cupón"}</h2>
          <p>
            {coupon
              ? `Actualiza los ${coupon.groupCount} cupón${coupon.groupCount === 1 ? "" : "es"} de este grupo.`
              : "Elige si será para todos o para un empleado específico."}
          </p>
        </div>
        <button type="button" aria-label="Cerrar formulario" onClick={onCancel} disabled={busy}>×</button>
      </div>
      <div className="coupon-form-grid">
        {coupon && <input type="hidden" name="employeeId" value={coupon.employeeId} />}
        <label>
          <span>Asignación</span>
          <select
            name="assignment"
            value={assignment}
            onChange={(event) => setAssignment(event.target.value)}
            required
            disabled={busy || Boolean(coupon)}
          >
            <option value="all">Todos los empleados</option>
            <option value="employee">Un empleado específico</option>
          </select>
        </label>
        {!coupon && assignment === "employee" && (
          <label>
            <span>Empleado</span>
            <select name="employeeId" defaultValue="" required disabled={busy}>
              <option value="">Selecciona un empleado</option>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>{employee.fullName}</option>
              ))}
            </select>
          </label>
        )}
        <label className="coupon-form-wide">
          <span>Título</span>
          <input name="title" defaultValue={coupon?.title ?? ""} placeholder="Ej. 20% de descuento" required disabled={busy} />
        </label>
        <label>
          <span>Válido desde</span>
          <input type="date" name="validFrom" defaultValue={coupon?.validFrom ?? ""} required disabled={busy} />
        </label>
        <label>
          <span>Válido hasta</span>
          <input type="date" name="validUntil" defaultValue={coupon?.validUntil ?? ""} required disabled={busy} />
        </label>
        <label>
          <span>Fuente</span>
          <input name="source" defaultValue={coupon?.source ?? "Asignación interna"} disabled={busy} />
        </label>
        <label className="coupon-form-wide">
          <span>Descripción</span>
          <textarea name="description" defaultValue={coupon?.description ?? ""} rows={3} disabled={busy} />
        </label>
        <label className="coupon-form-wide">
          <span>Condiciones</span>
          <textarea name="conditions" defaultValue={coupon?.conditions ?? ""} rows={3} disabled={busy} />
        </label>
        <label className="coupon-form-wide">
          <span>{coupon ? "Cambiar imagen (opcional)" : "Imagen del cupón"}</span>
          <input type="file" name="image" accept="image/jpeg,image/png,image/webp" required={!coupon} disabled={busy} />
          <small>JPG, PNG o WebP · Máximo 5 MB</small>
        </label>
      </div>
      {error && <p className="auth-feedback auth-feedback-error" role="alert">{error}</p>}
      <div className="coupon-form-actions">
        <button type="button" className="cancel-button" onClick={onCancel} disabled={busy}>Cancelar</button>
        <button type="submit" className="primary-button" disabled={busy}>
          {busy ? "Guardando…" : coupon ? "Guardar cambios" : "Crear cupón"}
        </button>
      </div>
    </form>
  );
}
