import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Database } from '../lib/database.types';
import { Building2, Search, Plus, ChevronRight, Activity, Layers, X, Loader2, Eye, EyeOff, Mail, Lock, UserCheck, Copy, Check, RefreshCw, CheckCircle2, ImagePlus, Pencil, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { syncPublicOrgsDirectoryToDb, saveOrgWorkspaceToDb } from '../lib/gsCloudSync';
import { StepAssistantBanner } from '../components/StepAssistantBanner';
import { resizeImageFileToLogoDataUrl, saveClientLogo } from '../lib/clientLogoHelper';
import { EditClientModal, DeleteClientModal, type EditableClientRecord } from '../components/ClientEditDeleteModals';

type Organization = Database['public']['Tables']['organizations']['Row'];

interface CreatedClientCredentials {
    orgId: string;
    orgName: string;
    contactName: string;
    email: string;
    password: string;
    portalAccessCode: string;
}

function generateSecureClientPassword(orgName: string): string {
    const prefix = (orgName || 'GS').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'GS';
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let rand = '';
    for (let i = 0; i < 6; i++) {
        rand += chars[Math.floor(Math.random() * chars.length)];
    }
    return `${prefix}-${rand}#26`;
}

export default function Clients() {
    const [clients, setClients] = useState<Organization[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [uploadingLogoId, setUploadingLogoId] = useState<string | null>(null);
    const [editingClient, setEditingClient] = useState<EditableClientRecord | null>(null);
    const [deletingClient, setDeletingClient] = useState<EditableClientRecord | null>(null);

    const handleUploadClientLogo = async (orgId: string, file?: File) => {
        if (!file) return;
        setUploadingLogoId(orgId);
        try {
            const dataUrl = await resizeImageFileToLogoDataUrl(file, 256);
            const res = await saveClientLogo(orgId, dataUrl);
            if (res.ok) {
                setClients((prev) => prev.map((c) => (c.id === orgId ? ({ ...c, logo_url: dataUrl } as any) : c)));
            } else {
                alert(res.error || 'No se pudo guardar el logo.');
            }
        } catch (err: any) {
            alert(err?.message || 'Error procesando el logo.');
        } finally {
            setUploadingLogoId(null);
        }
    };

    // Modal state
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [newClientName, setNewClientName] = useState('');
    const [newClientIndustry, setNewClientIndustry] = useState('Desarrollo e Ingeniería');
    const [newContactName, setNewContactName] = useState('');
    const [newPortalEmail, setNewPortalEmail] = useState('');
    const [newPortalPassword, setNewPortalPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [creating, setCreating] = useState(false);
    const [modalError, setModalError] = useState<string | null>(null);
    const [createdCredentials, setCreatedCredentials] = useState<CreatedClientCredentials | null>(null);
    const [copiedCreds, setCopiedCreds] = useState(false);

    const fetchClients = async () => {
        const { data, error } = await supabase
            .from('organizations')
            .select('*')
            .order('name');

        if (error) {
            console.error('Error fetching clients:', error);
        } else {
            const list = data || [];
            setClients(list);
            syncPublicOrgsDirectoryToDb(
                list.map((o) => ({
                    id: o.id,
                    name: o.name,
                    industry: o.industry,
                    portal_access_code: o.portal_access_code,
                }))
            );
        }
        setLoading(false);
    };

    useEffect(() => {
        fetchClients();
    }, []);

    const resetModalForm = () => {
        setNewClientName('');
        setNewClientIndustry('Desarrollo e Ingeniería');
        setNewContactName('');
        setNewPortalEmail('');
        setNewPortalPassword('');
        setShowPassword(false);
        setModalError(null);
        setCreatedCredentials(null);
        setCopiedCreds(false);
    };

    const handleOpenNewClientModal = () => {
        resetModalForm();
        setIsModalOpen(true);
    };

    const handleCopyCredentials = async () => {
        if (!createdCredentials) return;
        const loginUrl = `${window.location.origin}/login`;
        const msg = [
            `Bienvenido al Portal Ejecutivo de Consultora GS — ${createdCredentials.orgName}`,
            ``,
            `🔗 Acceso: ${loginUrl}`,
            `📌 Pestaña: Portal Clientes → Correo Corporativo`,
            `👤 Usuario (Email): ${createdCredentials.email}`,
            `🔑 Contraseña: ${createdCredentials.password}`,
            `🏷️ Código alternativo de portal: ${createdCredentials.portalAccessCode}`,
        ].join('\n');
        try {
            await navigator.clipboard.writeText(msg);
            setCopiedCreds(true);
            setTimeout(() => setCopiedCreds(false), 2500);
        } catch {
            // fallback ignored
        }
    };

    const handleCreateClient = async (e: React.FormEvent) => {
        e.preventDefault();
        const cleanOrgName = newClientName.trim();
        const cleanEmail = newPortalEmail.trim().toLowerCase();
        const cleanPassword = newPortalPassword;
        const cleanContact = newContactName.trim() || `Directorio ${cleanOrgName}`;

        if (!cleanOrgName) {
            setModalError('Ingrese la razón social o nombre de la organización.');
            return;
        }
        if (!cleanEmail || !cleanEmail.includes('@')) {
            setModalError('Ingrese un correo electrónico válido para el acceso del cliente al portal.');
            return;
        }
        if (cleanPassword.length < 6) {
            setModalError('La contraseña del cliente debe tener al menos 6 caracteres.');
            return;
        }

        setCreating(true);
        setModalError(null);

        let createdOrgId: string | null = null;

        try {
            const codePrefix = cleanOrgName
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, '')
                .slice(0, 6) || 'CLIENT';
            const uniqueAccessCode = `GS-${codePrefix}-2026`;

            // 1. Insert organization with unique portal_access_code
            const { data: newOrg, error: orgError } = await supabase
                .from('organizations')
                .insert([{
                    name: cleanOrgName,
                    industry: newClientIndustry.trim(),
                    status: 'active',
                    portal_access_code: uniqueAccessCode,
                    portal_active: true
                }])
                .select()
                .single();

            if (orgError) throw orgError;
            createdOrgId = newOrg.id;

            // 2. Create real Supabase Auth user + isolated 'client' profile via Edge Function
            const { data: userRes, error: fnErr } = await supabase.functions.invoke('create-client-user', {
                body: {
                    organization_id: newOrg.id,
                    organization_name: newOrg.name,
                    email: cleanEmail,
                    password: cleanPassword,
                    full_name: cleanContact,
                },
            });

            if (fnErr || !userRes?.success) {
                // Rollback organization so no orphan client is created without login credentials
                await supabase.from('organizations').delete().eq('id', newOrg.id);
                createdOrgId = null;

                let detail = userRes?.error || fnErr?.message || 'No se pudo crear el usuario del portal cliente.';
                if (fnErr && (fnErr as any).context) {
                    try {
                        const errBody = await (fnErr as any).context.json();
                        if (errBody?.error) detail = errBody.error;
                    } catch {
                        // keep default detail
                    }
                }
                throw new Error(detail);
            }

            // 3. Initialize diagnostic_responses, quality_approvals (Red by default) & cloud workspace
            await (supabase.from('diagnostic_responses') as any).insert([{
                organization_id: newOrg.id,
                answers: {},
                ime_score: 0,
                ire_score: 0,
                status: 'draft'
            }]);

            await supabase.from('quality_approvals').insert([
                { organization_id: newOrg.id, entity_type: 'omv', entity_id: newOrg.id, version: 1, approval_status: 'in_review', consultant_name: 'Consultor Senior GS', quality_score: 0, comments: 'Borrador inicial en revisión interna.' },
                { organization_id: newOrg.id, entity_type: 'diagnostic_360', entity_id: newOrg.id, version: 1, approval_status: 'in_review', consultant_name: 'Consultor Senior GS', quality_score: 0, comments: 'Diagnóstico en relevamiento inicial.' },
                { organization_id: newOrg.id, entity_type: 'master_plan', entity_id: newOrg.id, version: 1, approval_status: 'in_review', consultant_name: 'Consultor Senior GS', quality_score: 0, comments: 'Master Plan en diseño interno.' }
            ]);

            // 4. Initialize pentagon baseline
            await supabase.from('pentagon_scores').insert([{
                organization_id: newOrg.id,
                period_label: 'Línea Base Inicial',
                measurement_date: new Date().toISOString().split('T')[0],
                gobernanza: 5.0,
                procesos: 4.5,
                finanzas: 6.0,
                talento: 5.5,
                comercial: 5.0,
                ime_actual: 5.2,
                is_baseline: true
            }]);

            await saveOrgWorkspaceToDb(newOrg.id, {
                orgId: newOrg.id,
                orgName: newOrg.name,
                industry: newOrg.industry || 'PyME',
                portalAccessCode: uniqueAccessCode,
                projectCode: '26-031',
                clientStage: 'relevamiento',
                approvals: {
                    omv: 'draft_review',
                    diagnostic_360: 'draft_review',
                    master_plan: 'draft_review',
                },
            });

            setCreatedCredentials({
                orgId: newOrg.id,
                orgName: newOrg.name,
                contactName: cleanContact,
                email: cleanEmail,
                password: cleanPassword,
                portalAccessCode: uniqueAccessCode,
            });
            await fetchClients();
        } catch (err: unknown) {
            if (createdOrgId) {
                try {
                    await supabase.from('organizations').delete().eq('id', createdOrgId);
                } catch {
                    // ignore rollback error
                }
            }
            const msg = err instanceof Error ? err.message : 'Error al registrar cliente y usuario';
            setModalError(msg);
        } finally {
            setCreating(false);
        }
    };

    const filteredClients = clients.filter(c =>
        c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (c.industry && c.industry.toLowerCase().includes(searchTerm.toLowerCase()))
    );

    return (
        <div className="space-y-6 w-full">
            <StepAssistantBanner
                roleBadge="Consultor GS · Cartera"
                stepTitle="Directorio de Empresas Clientes & Códigos de Portal"
                whatToDo="Cree un nuevo cliente con '+ Nuevo Cliente' o haga clic sobre una empresa para abrir su expediente (Etapas 0 a 4). Cada empresa recibe un Código Privado de Portal único."
                autoAssistNote="Por seguridad, todo cliente nuevo nace con sus entregables en Semáforo ROJO (ocultos) hasta que el Consultor GS apruebe publicarlos en VERDE."
                growyPrompt="Explicame cómo dar de alta un nuevo cliente, cómo arranca en Etapa 0 y cómo compartirle su Código de Acceso al Portal."
            />
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#17324D]">
                        Directorio de Clientes
                    </h1>
                </div>
                <button
                    onClick={handleOpenNewClientModal}
                    className="btn-nordic-teal inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer self-start sm:self-center"
                >
                    <Plus className="h-4 w-4 stroke-[2.5]" />
                    Nuevo Cliente
                </button>
            </div>

            <div className="figma-card p-4 flex items-center gap-4">
                <div className="relative flex-1 max-w-md">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
                        <Search className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                        type="text"
                        className="block w-full rounded-xl border border-slate-200 py-2 pl-10 pr-3 text-sm text-slate-900 focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none placeholder:text-slate-400 bg-slate-50/60"
                        placeholder="Buscar por razón social o industria..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
            </div>

            <div className="figma-card overflow-hidden">
                {loading ? (
                    <div className="p-12 text-center text-slate-500 font-medium">
                        Cargando organizaciones clientes...
                    </div>
                ) : filteredClients.length > 0 ? (
                    <ul role="list" className="divide-y divide-slate-100">
                        {filteredClients.map((client) => (
                            <li key={client.id} className="hover:bg-slate-50/80 transition-colors group">
                                <Link to={`/clients/${client.id}`} className="flex items-center justify-between gap-x-6 px-6 py-4.5">
                                    <div className="flex min-w-0 gap-x-4 items-center">
                                        {(client as any).logo_url ? (
                                            <div className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-white gs-logo-surface border border-slate-200 p-1 overflow-hidden">
                                                <img
                                                    src={(client as any).logo_url}
                                                    alt={`Logo ${client.name}`}
                                                    className="h-full w-full object-contain"
                                                />
                                            </div>
                                        ) : (
                                            <div className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-[#EDF3F8] text-[#17324D] group-hover:bg-[#17324D] group-hover:text-white transition-colors">
                                                <Building2 className="h-5 w-5" />
                                            </div>
                                        )}
                                        <div className="min-w-0 flex-auto">
                                            <p className="font-display text-sm font-bold text-slate-900 group-hover:text-[#17324D] transition-colors tracking-tight">
                                                {client.name}
                                            </p>
                                            <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                                                <span className="font-medium">{client.industry || 'PyME en Desarrollo'}</span>
                                                <span className="h-1 w-1 rounded-full bg-slate-300" />
                                                <span className="flex items-center gap-1 text-[#0D9488] font-semibold text-[11px]">
                                                    <Activity className="h-3 w-3 stroke-[2.2]" /> IME: 7.8
                                                </span>
                                                <span className="h-1 w-1 rounded-full bg-slate-300" />
                                                <span className="flex items-center gap-1 text-slate-600 font-medium text-[11px]">
                                                    <Layers className="h-3 w-3" /> Master Plan: 42%
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2.5">
                                        <label
                                            onClick={(e) => e.stopPropagation()}
                                            className="hidden sm:inline-flex items-center gap-1 rounded-lg bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:text-[#17324D] border border-slate-200 transition-colors cursor-pointer"
                                            title={(client as any).logo_url ? 'Cambiar logo del cliente' : 'Subir logo del cliente'}
                                        >
                                            {uploadingLogoId === client.id ? (
                                                <Loader2 className="h-3 w-3 animate-spin text-[#0D9488]" />
                                            ) : (
                                                <ImagePlus className="h-3 w-3 text-[#0D9488]" />
                                            )}
                                            <span>{(client as any).logo_url ? 'Logo' : 'Subir logo'}</span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    e.target.value = '';
                                                    handleUploadClientLogo(client.id, file);
                                                }}
                                            />
                                        </label>
                                        <Link
                                            to={`/portal/${client.id}`}
                                            onClick={(e) => e.stopPropagation()}
                                            className="hidden md:inline-flex items-center gap-1 rounded-lg bg-[#F0FDFA] hover:bg-teal-100/70 px-2.5 py-1 text-[11px] font-semibold text-[#0F766E] border border-teal-200/80 transition-colors"
                                            title="Previsualizar lo que ve este Cliente en su Portal"
                                        >
                                            <Eye className="h-3 w-3" />
                                            Portal Cliente
                                        </Link>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                setEditingClient(client as EditableClientRecord);
                                            }}
                                            className="p-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-500 hover:text-[#17324D] border border-slate-200 transition-colors cursor-pointer"
                                            title="Editar cliente"
                                        >
                                            <Pencil className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                setDeletingClient(client as EditableClientRecord);
                                            }}
                                            className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition-colors cursor-pointer"
                                            title="Eliminar cliente"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                        <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-[#0D9488] group-hover:translate-x-0.5 transition-all" />
                                    </div>
                                </Link>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <div className="p-12 text-center text-slate-500 font-medium">
                        No se encontraron clientes activos.
                    </div>
                )}
            </div>

            {/* Modal Nuevo Cliente + Usuario Portal Cliente */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 overflow-y-auto">
                    <div className="bg-white rounded-3xl max-w-lg w-full p-7 shadow-2xl border border-slate-200 my-auto">
                        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                            <div>
                                <h3 className="font-display text-base font-bold text-[#17324D]">
                                    {createdCredentials ? 'Cliente y Usuario Creados con Éxito' : 'Registrar Nueva Organización y Usuario'}
                                </h3>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                    {createdCredentials
                                        ? 'Las credenciales ya están activas para ingresar al Portal Ejecutivo del Cliente.'
                                        : 'Cree el expediente corporativo y el acceso con correo y contraseña en un solo paso.'}
                                </p>
                            </div>
                            <button
                                onClick={() => {
                                    setIsModalOpen(false);
                                    resetModalForm();
                                }}
                                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {createdCredentials ? (
                            <div className="mt-5 space-y-4">
                                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex items-start gap-3">
                                    <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                                    <div className="text-xs text-emerald-900 space-y-1">
                                        <p className="font-bold">Expediente y acceso privado habilitados para {createdCredentials.orgName}</p>
                                        <p className="text-emerald-800/80">
                                            El usuario quedó vinculado exclusivamente a su empresa (aislamiento RLS) y puede iniciar sesión de inmediato en <strong>/login → Portal Clientes</strong>.
                                        </p>
                                    </div>
                                </div>

                                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-slate-500 font-medium">Titular / Contacto:</span>
                                        <span className="font-semibold text-slate-900">{createdCredentials.contactName}</span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-slate-500 font-medium">Usuario (Correo):</span>
                                        <span className="font-mono font-bold text-[#17324D]">{createdCredentials.email}</span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-slate-500 font-medium">Contraseña:</span>
                                        <span className="font-mono font-bold text-[#0F766E] bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                                            {createdCredentials.password}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-slate-500 font-medium">Código alternativo:</span>
                                        <span className="font-mono font-semibold text-slate-700">{createdCredentials.portalAccessCode}</span>
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                                    <button
                                        type="button"
                                        onClick={handleCopyCredentials}
                                        className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#17324D] flex items-center gap-1.5 cursor-pointer"
                                    >
                                        {copiedCreds ? (
                                            <>
                                                <Check className="h-3.5 w-3.5 text-emerald-600" /> Credenciales Copiadas
                                            </>
                                        ) : (
                                            <>
                                                <Copy className="h-3.5 w-3.5 text-[#0D9488]" /> Copiar para Enviar
                                            </>
                                        )}
                                    </button>
                                    <div className="flex items-center gap-2">
                                        <Link
                                            to={`/clients/${createdCredentials.orgId}`}
                                            onClick={() => {
                                                setIsModalOpen(false);
                                                resetModalForm();
                                            }}
                                            className="btn-nordic-teal px-4 py-2 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
                                        >
                                            Abrir Expediente
                                            <ChevronRight className="h-3.5 w-3.5" />
                                        </Link>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsModalOpen(false);
                                                resetModalForm();
                                            }}
                                            className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                                        >
                                            Cerrar
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <form onSubmit={handleCreateClient} className="mt-5 space-y-4">
                                {modalError && (
                                    <div className="p-3 text-xs bg-rose-50 text-rose-700 rounded-xl border border-rose-200 font-medium">
                                        {modalError}
                                    </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                            Razón Social / Empresa *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            placeholder="Ej: Constructora Andes S.A."
                                            className="w-full text-sm rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 focus:bg-white focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
                                            value={newClientName}
                                            onChange={e => setNewClientName(e.target.value)}
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                            Industria / Rubro
                                        </label>
                                        <select
                                            className="w-full text-sm rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 focus:bg-white focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
                                            value={newClientIndustry}
                                            onChange={e => setNewClientIndustry(e.target.value)}
                                        >
                                            <option value="Desarrollo e Ingeniería">Desarrollo e Ingeniería</option>
                                            <option value="Construcción y Obras">Construcción y Obras</option>
                                            <option value="Minería y Energía">Minería y Energía</option>
                                            <option value="Industria y Manufactura">Industria y Manufactura</option>
                                            <option value="Agroindustria">Agroindustria</option>
                                            <option value="Salud / Clínica">Salud / Clínica</option>
                                            <option value="Servicios Corporativos">Servicios Corporativos</option>
                                            <option value="Otro">Otro</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Credenciales de Acceso al Portal del Cliente */}
                                <div className="rounded-2xl bg-[#F0FDFA]/70 border border-teal-200/80 p-4 space-y-3.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-[#0F766E] flex items-center gap-1.5">
                                            <UserCheck className="h-4 w-4 text-[#0D9488]" />
                                            Credenciales de Acceso al Portal Cliente
                                        </span>
                                        <span className="text-[10px] font-semibold text-teal-700 bg-white px-2 py-0.5 rounded-full border border-teal-200">
                                            Rol aislado: client
                                        </span>
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                                            Nombre del Titular / Contacto
                                        </label>
                                        <input
                                            type="text"
                                            placeholder="Ej: Juan Pérez (Socio Director)"
                                            className="w-full text-sm rounded-xl border border-slate-200 bg-white px-3.5 py-2 focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
                                            value={newContactName}
                                            onChange={e => setNewContactName(e.target.value)}
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                                            Correo Electrónico de Ingreso (Usuario) *
                                        </label>
                                        <div className="relative">
                                            <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                            <input
                                                type="email"
                                                required
                                                placeholder="directorio@empresa.com"
                                                className="w-full text-sm rounded-xl border border-slate-200 bg-white pl-9 pr-3.5 py-2 focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
                                                value={newPortalEmail}
                                                onChange={e => setNewPortalEmail(e.target.value)}
                                            />
                                        </div>
                                    </div>

                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="block text-xs font-semibold text-slate-700">
                                                Contraseña del Cliente *
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setNewPortalPassword(generateSecureClientPassword(newClientName));
                                                    setShowPassword(true);
                                                }}
                                                className="text-[11px] font-semibold text-[#0F766E] hover:underline flex items-center gap-1 cursor-pointer"
                                            >
                                                <RefreshCw className="h-3 w-3" />
                                                Generar contraseña segura
                                            </button>
                                        </div>
                                        <div className="relative">
                                            <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                            <input
                                                type={showPassword ? 'text' : 'password'}
                                                required
                                                minLength={6}
                                                placeholder="Mínimo 6 caracteres"
                                                className="w-full text-sm font-mono rounded-xl border border-slate-200 bg-white pl-9 pr-10 py-2 focus:ring-2 focus:ring-[#0D9488]/20 focus:border-[#0D9488] focus:outline-none"
                                                value={newPortalPassword}
                                                onChange={e => setNewPortalPassword(e.target.value)}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword(p => !p)}
                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                                                title={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                                            >
                                                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsModalOpen(false);
                                            resetModalForm();
                                        }}
                                        className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={creating}
                                        className="btn-nordic-teal px-5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-70"
                                    >
                                        {creating ? (
                                            <>
                                                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Creando cliente y usuario...
                                            </>
                                        ) : (
                                            'Crear Cliente y Usuario'
                                        )}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}

            <EditClientModal
                client={editingClient}
                onClose={() => setEditingClient(null)}
                onSaved={(updated) => {
                    setClients((prev) => prev.map((c) => (c.id === updated.id ? ({ ...c, ...updated } as any) : c)));
                    void fetchClients();
                }}
            />

            <DeleteClientModal
                client={deletingClient}
                onClose={() => setDeletingClient(null)}
                onDeleted={(deletedId) => {
                    setClients((prev) => prev.filter((c) => c.id !== deletedId));
                    void fetchClients();
                }}
            />
        </div>
    );
}
