import { useEffect, useState } from 'react';
import { X, Loader2, Save, Trash2, AlertTriangle, ImagePlus, Building2, CheckCircle2, Mail, Lock, Eye, EyeOff } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { resizeImageFileToLogoDataUrl, saveClientLogo } from '../lib/clientLogoHelper';
import { saveOrgWorkspaceToDb } from '../lib/gsCloudSync';

export interface EditableClientRecord {
  id: string;
  name: string;
  industry?: string | null;
  portal_access_code?: string | null;
  portal_active?: boolean | null;
  status?: string | null;
  logo_url?: string | null;
}

/**
 * Safely deletes a client organization and all dependent child rows across Supabase
 * so foreign-key constraints never block deletion and no orphaned data remains.
 */
export async function deleteClientOrganizationCascade(orgId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    // 1. Delete gobernanza recordings & audio chunks tied by client_id
    await ((supabase as any).from('gobernanza_audio_chunks')).delete().eq('client_id', orgId);
    await ((supabase as any).from('gobernanza_entrevistas')).delete().eq('client_id', orgId);

    // 2. Delete all child tables referencing organizations(id) via organization_id
    const orgIdTables = [
      'client_portal_activities',
      'commitments',
      'diagnostic_360',
      'diagnostic_responses',
      'diagnostic_suggestions',
      'master_plan_tasks',
      'meetings',
      'omv_modules',
      'pentagon_scores',
      'quality_approvals',
      'risk_matrix',
      'strategic_matrices',
      'whatsapp_messages',
      'whatsapp_shortcuts',
    ];

    for (const table of orgIdTables) {
      await (supabase.from(table as any) as any).delete().eq('organization_id', orgId);
    }

    // 3. Unlink any user profiles pointing to this organization so FK doesn't fail
    await (supabase.from('profiles') as any)
      .update({ organization_id: null })
      .eq('organization_id', orgId);

    // 4. Remove cloud workspace keys from system_config
    const configKeys = [
      `gs_org_workspace_${orgId}`,
      `gs_stage0_internal_${orgId}`,
      `gs_client_collab_${orgId}`,
    ];
    await ((supabase as any).from('system_config')).delete().in('key', configKeys);

    // 5. Delete the organization row itself
    const { error: delOrgErr } = await supabase.from('organizations').delete().eq('id', orgId);
    if (delOrgErr) {
      return { ok: false, error: delOrgErr.message || 'No se pudo eliminar la organización en Supabase.' };
    }

    // 6. Clean up local browser drafts & caches
    try {
      localStorage.removeItem(`gs_recording_draft_v2_${orgId}`);
      localStorage.removeItem(`gs_org_workspace_${orgId}`);
      localStorage.removeItem(`gs_client_logo_${orgId}`);
    } catch {
      // ignore storage errors
    }

    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Error inesperado al eliminar el cliente.' };
  }
}

interface EditClientModalProps {
  client: EditableClientRecord | null;
  onClose: () => void;
  onSaved: (updated: EditableClientRecord) => void;
}

export function EditClientModal({ client, onClose, onSaved }: EditClientModalProps) {
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [portalCode, setPortalCode] = useState('');
  const [portalActive, setPortalActive] = useState(true);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoDirty, setLogoDirty] = useState(false);
  const [portalEmail, setPortalEmail] = useState('');
  const [initialPortalEmail, setInitialPortalEmail] = useState('');
  const [hasAuthUser, setHasAuthUser] = useState(false);
  const [loadingEmail, setLoadingEmail] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (client) {
      setName(client.name || '');
      setIndustry(client.industry || '');
      setPortalCode(client.portal_access_code || '');
      setPortalActive(client.portal_active !== false);
      setLogoUrl(client.logo_url || null);
      setLogoDirty(false);
      setPortalEmail('');
      setInitialPortalEmail('');
      setHasAuthUser(false);
      setNewPassword('');
      setShowPassword(false);
      setError(null);

      // Load current client portal login email from Supabase Auth / profiles via Edge Function
      let cancelled = false;
      setLoadingEmail(true);
      supabase.functions
        .invoke('create-client-user', {
          body: { action: 'get', organization_id: client.id },
        })
        .then(({ data }) => {
          if (cancelled) return;
          if (data?.success) {
            setPortalEmail(data.email || '');
            setInitialPortalEmail(data.email || '');
            setHasAuthUser(Boolean(data.user_id));
          }
        })
        .catch(() => {
          // ignore fetch warning
        })
        .finally(() => {
          if (!cancelled) setLoadingEmail(false);
        });

      return () => {
        cancelled = true;
      };
    }
  }, [client]);

  if (!client) return null;

  const handleSelectLogo = async (file?: File) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToLogoDataUrl(file, 420);
      setLogoUrl(dataUrl);
      setLogoDirty(true);
    } catch (err: any) {
      setError(err?.message || 'No se pudo procesar la imagen del logo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanIndustry = industry.trim();
    const cleanCode = portalCode.trim();

    if (!cleanName) {
      setError('El nombre o razón social del cliente es obligatorio.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const updatePayload: {
        name: string;
        industry: string | null;
        portal_active: boolean;
        portal_access_code?: string;
      } = {
        name: cleanName,
        industry: cleanIndustry || null,
        portal_active: portalActive,
      };
      if (cleanCode) {
        updatePayload.portal_access_code = cleanCode;
      }

      const { error: updErr } = await supabase
        .from('organizations')
        .update(updatePayload)
        .eq('id', client.id);

      if (updErr) throw updErr;

      // Update client portal email and/or password in Supabase Auth + profiles when modified
      const cleanEmail = portalEmail.trim().toLowerCase();
      const emailChanged = Boolean(cleanEmail) && cleanEmail !== initialPortalEmail.trim().toLowerCase();
      const passwordChanged = newPassword.length > 0;

      if (emailChanged || passwordChanged) {
        if (!cleanEmail || !cleanEmail.includes('@')) {
          throw new Error('Ingrese un correo electrónico válido para el acceso del cliente.');
        }
        if (passwordChanged && newPassword.length < 6) {
          throw new Error('La nueva contraseña debe tener al menos 6 caracteres.');
        }

        const { data: authRes, error: authFnErr } = await supabase.functions.invoke('create-client-user', {
          body: {
            action: 'update',
            organization_id: client.id,
            organization_name: cleanName,
            email: cleanEmail,
            password: passwordChanged ? newPassword : undefined,
          },
        });

        if (authFnErr || !authRes?.success) {
          let detail = authRes?.error || authFnErr?.message || 'No se pudo actualizar el correo del cliente.';
          if (authFnErr && (authFnErr as any).context) {
            try {
              const errBody = await (authFnErr as any).context.json();
              if (errBody?.error) detail = errBody.error;
            } catch {
              // keep default detail
            }
          }
          throw new Error(detail);
        }
      }

      if (logoDirty) {
        if (logoUrl) {
          const logoRes = await saveClientLogo(client.id, logoUrl);
          if (!logoRes.ok) {
            throw new Error(logoRes.error || 'No se pudo actualizar el logo.');
          }
        } else {
          await (supabase.from('organizations') as any)
            .update({ logo_url: null })
            .eq('id', client.id);
          try {
            localStorage.removeItem(`gs_client_logo_${client.id}`);
          } catch {
            // ignore
          }
        }
      }

      // Keep cloud workspace metadata synced
      await saveOrgWorkspaceToDb(client.id, {
        orgId: client.id,
        orgName: cleanName,
        industry: cleanIndustry || 'PyME',
        portalAccessCode: cleanCode || client.portal_access_code || undefined,
      }).catch(() => {});

      onSaved({
        ...client,
        name: cleanName,
        industry: cleanIndustry || null,
        portal_access_code: cleanCode || client.portal_access_code || null,
        portal_active: portalActive,
        logo_url: logoUrl,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudieron guardar los cambios del cliente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div>
            <h3 className="font-display text-base font-bold text-[#17324D]">Editar Cliente</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Actualizá los datos corporativos, el logo o el acceso al portal ejecutivo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Logo selector */}
          <div className="flex items-center gap-4 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
            <div className="h-14 w-14 rounded-xl bg-white border border-slate-200 p-1.5 flex items-center justify-center shrink-0 overflow-hidden">
              {logoUrl ? (
                <img src={logoUrl} alt={`Logo ${name}`} className="h-full w-full object-contain" />
              ) : (
                <Building2 className="h-6 w-6 text-slate-400" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-slate-700">Logo Institucional</p>
              <p className="text-[11px] text-slate-500">Se muestra en el directorio, portal, minutas e informes PDF.</p>
              <div className="mt-2 flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer transition-colors">
                  <ImagePlus className="h-3.5 w-3.5 text-[#0D9488]" />
                  {logoUrl ? 'Cambiar logo' : 'Subir logo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleSelectLogo(f);
                    }}
                  />
                </label>
                {logoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogoUrl(null);
                      setLogoDirty(true);
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Razón Social / Nombre de la Empresa *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Lozano Arquitectos"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Industria / Rubro
            </label>
            <input
              type="text"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="Ej. Arquitectura y Construcción, Servicios Corporativos..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Código de Portal Cliente
              </label>
              <input
                type="text"
                value={portalCode}
                onChange={(e) => setPortalCode(e.target.value)}
                placeholder="Ej. GS-LOZANO-2026"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm font-mono text-slate-800 focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Acceso al Portal Ejecutivo
              </label>
              <button
                type="button"
                onClick={() => setPortalActive((v) => !v)}
                className={`w-full rounded-xl border px-3.5 py-2 text-xs font-semibold flex items-center justify-between cursor-pointer transition-colors ${
                  portalActive
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <span>{portalActive ? 'Portal Activo' : 'Portal Pausado'}</span>
                <CheckCircle2 className={`h-4 w-4 ${portalActive ? 'text-emerald-600' : 'text-slate-400'}`} />
              </button>
            </div>
          </div>

          {/* Portal Login Email & Optional Password Reset */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#17324D] flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-[#0D9488]" />
                Credenciales de Acceso al Portal
              </span>
              {loadingEmail && (
                <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" /> Cargando...
                </span>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Correo Electrónico del Cliente
              </label>
              <input
                type="email"
                value={portalEmail}
                onChange={(e) => setPortalEmail(e.target.value)}
                placeholder="ejemplo@empresa.com"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {hasAuthUser ? 'Nueva Contraseña (opcional)' : 'Contraseña Inicial (si deseas activar acceso por correo)'}
              </label>
              <div className="relative">
                <Lock className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={hasAuthUser ? 'Dejar vacío para mantener la actual' : 'Mínimo 6 caracteres'}
                  className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-9 py-2 text-sm text-slate-900 focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              {saving ? 'Guardando...' : 'Guardar Cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface DeleteClientModalProps {
  client: EditableClientRecord | null;
  onClose: () => void;
  onDeleted: (deletedId: string) => void;
}

export function DeleteClientModal({ client, onClose, onDeleted }: DeleteClientModalProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setDeleting(false);
  }, [client]);

  if (!client) return null;

  const handleConfirmDelete = async () => {
    setDeleting(true);
    setError(null);
    const res = await deleteClientOrganizationCascade(client.id);
    if (res.ok) {
      onDeleted(client.id);
      onClose();
    } else {
      setError(res.error || 'No se pudo eliminar el cliente.');
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0 text-rose-600">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-display text-base font-bold text-[#17324D]">
              ¿Eliminar cliente?
            </h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Estás por eliminar definitivamente a{' '}
              <strong className="text-slate-900">{client.name}</strong> junto con su diagnóstico 360°, grabaciones, minutas, matrices y tareas del Master Plan. Esta acción no se puede deshacer.
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700 font-medium">
            {error}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirmDelete}
            disabled={deleting}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
          >
            {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            {deleting ? 'Eliminando...' : 'Eliminar definitivamente'}
          </button>
        </div>
      </div>
    </div>
  );
}
