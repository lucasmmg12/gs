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
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { resizeImageFileToLogoDataUrl, saveClientLogo } from '../lib/clientLogoHelper';

export default function Dashboard() {
    const [clientsCount, setClientsCount] = useState(0);
    const [meetingsCount, setMeetingsCount] = useState(0);
    const [minutesCount, setMinutesCount] = useState(0);
    const [clients, setClients] = useState<any[]>([]);
    const [uploadingLogoId, setUploadingLogoId] = useState<string | null>(null);

    const handleUploadClientLogo = async (orgId: string, file?: File) => {
        if (!file) return;
        setUploadingLogoId(orgId);
        try {
            const dataUrl = await resizeImageFileToLogoDataUrl(file, 256);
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
        const { data: orgs } = await supabase.from('organizations').select('*').order('name');
        if (orgs) {
            setClientsCount(orgs.length);
            setClients(orgs);
        }

        const { count: mtgCount } = await supabase
            .from('meetings')
            .select('*', { count: 'exact', head: true });
        setMeetingsCount(mtgCount || 0);

        const { count: minCount } = await supabase
            .from('minutes')
            .select('*', { count: 'exact', head: true })
            .eq('status', 'draft');
        setMinutesCount(minCount || 0);
    };

    useEffect(() => {
        fetchDashboardStats();
    }, []);

    return (
        <div className="space-y-7 max-w-7xl mx-auto pb-12">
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
                                {clientsCount || 3}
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
                                5.8 <span className="text-sm font-medium text-slate-400">/ 10</span>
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
                                {meetingsCount || 8}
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
                            <p className="text-xs font-medium text-slate-500">Minutas en Revisión</p>
                            <p className="font-display text-3xl font-bold text-[#17324D] mt-1.5" data-numeric="true">
                                {minutesCount || 1}
                            </p>
                        </div>
                        <div className="h-10 w-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                            <FileText className="h-5 w-5" />
                        </div>
                    </div>
                </div>
            </div>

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
                                    <div className="h-11 w-11 rounded-xl bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0 overflow-hidden shadow-2xs">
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
        </div>
    );
}
