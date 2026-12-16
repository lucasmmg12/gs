import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
    Building2,
    Calendar,
    FileText,
    Activity,
    ChevronRight,
    ArrowUpRight,
    ImagePlus,
    Loader2,
    Pencil,
    Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { resizeImageFileToLogoDataUrl, saveClientLogo } from '../lib/clientLogoHelper';
import {
    EditClientModal,
    DeleteClientModal,
    type EditableClientRecord,
} from '../components/ClientEditDeleteModals';

export default function Dashboard() {
    const [clientsCount, setClientsCount] = useState(0);
    const [avgIme10, setAvgIme10] = useState<number | null>(null);
    const [sessionsCount, setSessionsCount] = useState(0);
    const [minutesCount, setMinutesCount] = useState(0);
    const [clients, setClients] = useState<any[]>([]);
    const [uploadingLogoId, setUploadingLogoId] = useState<string | null>(null);
    const [editingClient, setEditingClient] = useState<EditableClientRecord | null>(null);
    const [deletingClient, setDeletingClient] = useState<EditableClientRecord | null>(null);

    const handleUploadClientLogo = async (orgId: string, file?: File) => {
        if (!file) return;
        setUploadingLogoId(orgId);
        try {
            const dataUrl = await resizeImageFileToLogoDataUrl(file, 420);
            const res = await saveClientLogo(orgId, dataUrl);
            if (res.ok) {
                setClients((prev) => prev.map((c) => (c.id === orgId ? { ...c, logo_url: dataUrl } : c)));
            } else {
                alert(res.error || 'No se pudo guardar el logo.');
            }
        } catch (err: any) {
            alert(err?.message || 'Error procesando la imagen del logo.');
        } finally {
            setUploadingLogoId(null);
        }
    };

    const fetchDashboardStats = async () => {
        const [{ data: orgs }, { data: diagRows }, { data: interviews }] = await Promise.all([
            supabase.from('organizations').select('*').order('name'),
            (supabase.from('diagnostic_responses') as any)
                .select('organization_id, ime_score, created_at')
                .order('created_at', { ascending: false }),
            (supabase.from('gobernanza_entrevistas') as any).select('id, minutas'),
        ]);

        if (orgs) {
            setClientsCount(orgs.length);
            setClients(orgs);
        }

        // Compute real average IME (0..10) using the latest diagnostic_response per organization
        if (Array.isArray(diagRows) && diagRows.length > 0) {
            const latestByOrg = new Map<string, number>();
            for (const row of diagRows) {
                const orgId = String(row.organization_id || '');
                const score = Number(row.ime_score);
                if (orgId && !latestByOrg.has(orgId) && Number.isFinite(score) && score > 0) {
                    latestByOrg.set(orgId, score);
                }
            }
            if (latestByOrg.size > 0) {
                const values = Array.from(latestByOrg.values());
                const avgPct = values.reduce((a, b) => a + b, 0) / values.length;
                setAvgIme10(Number((avgPct / 10).toFixed(1)));
            } else {
                setAvgIme10(null);
            }
        } else {
            setAvgIme10(null);
        }

        const interviewList = Array.isArray(interviews) ? interviews : [];
        setSessionsCount(interviewList.length);
        const generatedMinutes = interviewList.filter((i: any) => {
            const m = i?.minutas;
            return m && typeof m === 'object' && (m.executiveSummary || (Array.isArray(m.topics) && m.topics.length > 0));
        }).length;
        setMinutesCount(generatedMinutes);
    };

    const industryBreakdown = (() => {
        const counts = new Map<string, number>();
        clients.forEach((c) => {
            const ind = String(c.industry || 'Sin rubro asignado').trim();
            counts.set(ind, (counts.get(ind) || 0) + 1);
        });
        const total = Math.max(1, clients.length);
        return Array.from(counts.entries())
            .map(([name, count]) => ({ name, count, pct: Math.round((count / total) * 100) }))
            .sort((a, b) => b.count - a.count);
    })();

    useEffect(() => {
        fetchDashboardStats();
    }, []);

    return (
        <div className="space-y-6 w-full pb-12">
            {/* Figma Hero Header Bento */}
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0F2438] via-[#17324D] to-[#115E59] text-white p-7 sm:p-8 shadow-[0_18px_40px_-14px_rgba(23,50,77,0.3)]">
                <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-[#2DD4BF]/15 blur-3xl" />
                <div className="relative z-10">
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
                        Panel Ejecutivo de Consultoría
                    </h1>
                </div>
            </div>

            {/* 4 Bento Metric Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="figma-card figma-card-hover p-5">
                    <div className="flex items-start justify-between">
                        <div>
                            <p className="text-xs font-medium text-slate-500">Empresas Activas</p>
                            <p className="font-display text-3xl font-bold text-[#17324D] mt-1.5" data-numeric="true">
                                {clientsCount}
                            </p>
                        </div>
                        <div className="h-10 w-10 rounded-xl bg-[#EDF3F8] text-[#17324D] flex items-center justify-center">
                            <Building2 className="h-5 w-5" />
                        </div>
                    </div>
                </div>

                <div className="figma-card figma-card-hover p-5">
                    <div className="flex items-start justify-between">
                        <div>
                            <p className="text-xs font-medium text-slate-500">Madurez Promedio (IME)</p>
                            <p className="font-display text-3xl font-bold text-[#0D9488] mt-1.5" data-numeric="true">
                                {avgIme10 !== null ? avgIme10 : '—'}{' '}
                                {avgIme10 !== null && <span className="text-sm font-medium text-slate-400">/ 10</span>}
                            </p>
                        </div>
                        <div className="h-10 w-10 rounded-xl bg-[#F0FDFA] text-[#0D9488] flex items-center justify-center">
                            <Activity className="h-5 w-5" />
                        </div>
                    </div>
                </div>

                <div className="figma-card figma-card-hover p-5">
                    <div className="flex items-start justify-between">
                        <div>
                            <p className="text-xs font-medium text-slate-500">Sesiones Grabadas</p>
                            <p className="font-display text-3xl font-bold text-[#17324D] mt-1.5" data-numeric="true">
                                {sessionsCount}
                            </p>
                        </div>
                        <div className="h-10 w-10 rounded-xl bg-[#EDF3F8] text-[#17324D] flex items-center justify-center">
                            <Calendar className="h-5 w-5" />
                        </div>
                    </div>
                </div>

                <div className="figma-card figma-card-hover p-5">
                    <div className="flex items-start justify-between">
                        <div>
                            <p className="text-xs font-medium text-slate-500">Minutas Generadas</p>
                            <p className="font-display text-3xl font-bold text-[#17324D] mt-1.5" data-numeric="true">
                                {minutesCount}
                            </p>
                        </div>
                        <div className="h-10 w-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                            <FileText className="h-5 w-5" />
                        </div>
                    </div>
                </div>
            </div>

            {/* Distribución de Cartera por Industria */}
            {industryBreakdown.length > 0 && (
                <div className="figma-card p-5 space-y-3">
                    <div className="flex items-center justify-between">
                        <h2 className="font-display text-sm font-bold text-[#17324D]">
                            Distribución de Cartera por Industria
                        </h2>
                        <span className="text-xs font-medium text-slate-400">
                            {industryBreakdown.length} {industryBreakdown.length === 1 ? 'sector activo' : 'sectores activos'}
                        </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {industryBreakdown.map((item) => (
                            <div
                                key={item.name}
                                className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1.5"
                            >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-semibold text-[#17324D] truncate" title={item.name}>
                                        {item.name}
                                    </span>
                                    <span className="font-mono font-bold text-[#0D9488] shrink-0">
                                        {item.count} ({item.pct}%)
                                    </span>
                                </div>
                                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-[#0D9488] rounded-full transition-all duration-500"
                                        style={{ width: `${item.pct}%` }}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Portfolio Bento Table */}
            <div className="figma-card overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-white">
                    <div>
                        <h2 className="font-display text-base font-bold text-[#17324D]">
                            Expedientes Corporativos en Seguimiento
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Seleccione una organización para abrir su ciclo Etapas 0 a 4 o previsualizar su Portal Ejecutivo.
                        </p>
                    </div>
                    <Link
                        to="/clients"
                        className="text-xs font-semibold text-[#0D9488] hover:text-[#0F766E] flex items-center gap-1"
                    >
                        Directorio completo <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                </div>

                <div className="divide-y divide-slate-100">
                    {clients.map((client) => (
                        <div
                            key={client.id}
                            className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors group"
                        >
                            <Link to={`/clients/${client.id}`} className="flex items-center gap-4 min-w-0 flex-1">
                                {client.logo_url ? (
                                    <div className="h-11 w-11 rounded-xl bg-white gs-logo-surface border border-slate-200 p-1 flex items-center justify-center shrink-0 overflow-hidden shadow-2xs">
                                        <img
                                            src={client.logo_url}
                                            alt={`Logo ${client.name}`}
                                            className="h-full w-full object-contain"
                                        />
                                    </div>
                                ) : (
                                    <div className="h-11 w-11 rounded-xl bg-[#EDF3F8] text-[#17324D] flex items-center justify-center font-display font-bold text-sm shrink-0 group-hover:bg-[#17324D] group-hover:text-white transition-colors">
                                        {client.name?.substring(0, 2).toUpperCase() || 'GS'}
                                    </div>
                                )}
                                <div className="min-w-0">
                                    <p className="font-display text-sm font-bold text-slate-900 group-hover:text-[#17324D] truncate">
                                        {client.name}
                                    </p>
                                    <p className="text-xs text-slate-500 truncate mt-0.5">
                                        {client.industry || 'Organización PyME'} ·{' '}
                                        <span className="text-[#0D9488] font-medium">Expediente 360° Activo</span>
                                    </p>
                                </div>
                            </Link>

                            <div className="flex items-center gap-2.5 shrink-0">
                                <label
                                    className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-600 hover:text-[#17324D] border border-slate-200 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                                    title={client.logo_url ? 'Cambiar logo del cliente' : 'Subir logo del cliente'}
                                >
                                    {uploadingLogoId === client.id ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0D9488]" />
                                    ) : (
                                        <ImagePlus className="h-3.5 w-3.5 text-[#0D9488]" />
                                    )}
                                    <span>{client.logo_url ? 'Cambiar logo' : 'Subir logo'}</span>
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
                                    className="px-3 py-1.5 rounded-lg bg-[#F0FDFA] hover:bg-teal-100/70 text-[#0F766E] border border-teal-200/80 text-xs font-semibold transition-colors"
                                >
                                    Portal Cliente
                                </Link>

                                <button
                                    type="button"
                                    onClick={() => setEditingClient(client)}
                                    className="p-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-500 hover:text-[#17324D] border border-slate-200 transition-colors cursor-pointer"
                                    title="Editar cliente"
                                >
                                    <Pencil className="h-3.5 w-3.5" />
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setDeletingClient(client)}
                                    className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition-colors cursor-pointer"
                                    title="Eliminar cliente"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                </button>

                                <Link
                                    to={`/clients/${client.id}`}
                                    className="p-2 rounded-lg text-slate-400 hover:text-[#17324D] hover:bg-slate-100 transition-all"
                                >
                                    <ChevronRight className="h-4.5 w-4.5" />
                                </Link>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <EditClientModal
                client={editingClient}
                onClose={() => setEditingClient(null)}
                onSaved={(updated) => {
                    setClients((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
                }}
            />

            <DeleteClientModal
                client={deletingClient}
                onClose={() => setDeletingClient(null)}
                onDeleted={(deletedId) => {
                    setClients((prev) => {
                        const next = prev.filter((c) => c.id !== deletedId);
                        setClientsCount(next.length);
                        return next;
                    });
                    void fetchDashboardStats();
                }}
            />
        </div>
    );
}
