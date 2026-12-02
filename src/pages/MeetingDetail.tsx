import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { ArrowLeft, Mic, Download, ShieldCheck, EyeOff, FileText } from 'lucide-react';
import ClientMeetingSession from '../components/views/ClientMeetingSession';
import { exportOfficialMinuteDocx } from '../lib/gsOfficialExporter';
import { exportOfficialMinutePdf } from '../lib/gsMinutePdfExporter';

export default function MeetingDetail() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [meeting, setMeeting] = useState<any>(null);
    const [minute, setMinute] = useState<any>(null);
    const [transcription, setTranscription] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [isPublishedToClient, setIsPublishedToClient] = useState(true);

    const fetchMeetingDetails = async () => {
        setLoading(true);
        const { data: meetingData } = await supabase
            .from('meetings')
            .select('*, organizations(*)')
            .eq('id', id as string)
            .single();

        if (meetingData) setMeeting(meetingData);

        const { data: minuteData } = await supabase
            .from('minutes')
            .select('*')
            .eq('meeting_id', id as string)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (minuteData) {
            setMinute(minuteData);
            const orgId = meetingData?.organization_id;
            const localRaw = orgId ? localStorage.getItem(`gs_minute_approvals_${orgId}`) : null;
            const localMap = localRaw ? JSON.parse(localRaw) : {};
            if (localMap[minuteData.id] !== undefined) {
                setIsPublishedToClient(localMap[minuteData.id]);
            } else {
                setIsPublishedToClient(
                    minuteData.status === 'approved' ||
                    minuteData.status === 'published' ||
                    minuteData.quality_status === 'approved'
                );
            }
        }

        const { data: audiosData } = await supabase
            .from('audios')
            .select('id')
            .eq('meeting_id', id as string);

        if (audiosData && audiosData.length > 0) {
            const audioIds = audiosData.map((a) => a.id);
            const { data: transData } = await supabase
                .from('transcriptions')
                .select('*')
                .in('audio_id', audioIds)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (transData) setTranscription(transData);
        }

        setLoading(false);
    };

    useEffect(() => {
        if (id) fetchMeetingDetails();
    }, [id]);

    const handleToggleMinuteVisibility = async () => {
        if (!minute || !meeting) return;
        const nextVal = !isPublishedToClient;
        setIsPublishedToClient(nextVal);

        const orgId = meeting.organization_id;
        const localRaw = localStorage.getItem(`gs_minute_approvals_${orgId}`);
        const localMap = localRaw ? JSON.parse(localRaw) : {};
        localMap[minute.id] = nextVal;
        localStorage.setItem(`gs_minute_approvals_${orgId}`, JSON.stringify(localMap));

        try {
            await (supabase.from('minutes') as any)
                .update({
                    status: nextVal ? 'published' : 'draft',
                    quality_status: nextVal ? 'approved' : 'in_review',
                })
                .eq('id', minute.id);
        } catch {
            // ignore
        }
    };

    if (loading) return <div className="p-8 text-center text-gray-500 font-medium">Cargando detalles de la reunión...</div>;
    if (!meeting) return <div className="p-8 text-center text-gray-500 font-medium">Reunión no encontrada.</div>;

    const minuteContent =
        typeof minute?.content === 'string'
            ? JSON.parse(minute?.content || '{}')
            : minute?.content || {};

    const rawTopics = minuteContent.temas_tratados || minuteContent.TEMAS_TRATADOS || [];
    const rawCommitments = minuteContent.compromisos || minuteContent.COMPROMISOS || [];
    const reflection = minuteContent.reflexion_general || '';

    const buildMinuteOptions = () => {
        const orgName = meeting.organizations?.name || 'EJEMPLO SAS';
        const projectCode = localStorage.getItem(`gs_project_code_${meeting.organization_id}`) || '26-028';
        const sessionMatch = (meeting.title || '').match(/(?:reuni[oó]n|sesi[oó]n|n[°º]?)\s*0*(\d+)/i);
        return {
            projectCode,
            clientName: orgName,
            revision: '0',
            sessionNumber: sessionMatch ? Number(sessionMatch[1]) : undefined,
            meetingTitle: minuteContent.titulo || meeting.title || 'Acompañamiento en Desarrollo y Tutoría Estratégica',
            meetingDate:
                minuteContent.cabecera?.fecha ||
                minuteContent.CABECERA?.FECHA ||
                new Date(meeting.meeting_date).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }),
            motivo:
                minuteContent.cabecera?.motivo ||
                minuteContent.CABECERA?.MOTIVO ||
                'Seguimiento de avances e implementación metodológica Estudio GS',
            executiveSummary: minuteContent.resumen_ejecutivo || minuteContent.RESUMEN || undefined,
            attendeesGS: minuteContent.cabecera?.asistentes_gs || ['Equipo Consultor GS'],
            attendeesClient: minuteContent.cabecera?.asistentes_cliente || [orgName],
            topicsDiscussed: rawTopics.map((t: any) => ({
                title: t.titulo || t.TITULO || 'Tema Tratado',
                intro: t.acuerdos || t.ACUERDO || undefined,
                points: [t.resumen || t.detalles || t.descripcion || t.DESCRIPCION || ''],
            })),
            commitments: rawCommitments.map((c: any) => ({
                responsible: c.responsable || c.RESPONSABLE || 'Equipo',
                task: c.accion || c.TAREA || '',
                deadline: c.fecha || c.FECHA_LIMITE || 'Próxima sesión',
            })),
            reflection:
                reflection ||
                'Sostener el ritmo de ejecución semanal convierte las definiciones estratégicas en hábitos de gestión sostenibles.',
        };
    };

    const handleDownloadPDF = () => {
        exportOfficialMinutePdf(buildMinuteOptions());
    };

    return (
        <div className="space-y-6 max-w-5xl mx-auto pb-16">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 pb-5">
                <div className="flex items-center gap-4">
                    <Link
                        to={`/clients/${meeting.organization_id}/meetings`}
                        className="p-2 rounded-lg border border-gray-200 hover:bg-gray-100 transition-colors"
                    >
                        <ArrowLeft className="h-5 w-5 text-gray-600" />
                    </Link>
                    <div>
                        <div className="flex flex-wrap items-center gap-3">
                            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950">
                                {meeting.title}
                            </h1>
                            <span className="inline-flex items-center rounded-full bg-[#17324D] px-3 py-1 text-xs font-bold text-[#5EEAD4] border border-[#0D9488]/40">
                                {meeting.organizations?.name}
                            </span>
                        </div>
                        <p className="text-xs text-zinc-500 mt-1 font-sans">
                            Fecha de sesión: {new Date(meeting.meeting_date).toLocaleDateString('es-AR')} · Control de Calidad y Publicación al Portal del Cliente
                        </p>
                    </div>
                </div>

                {minute && (
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleToggleMinuteVisibility}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all ${isPublishedToClient
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                    : 'bg-[#F0FDFA] text-[#17324D] border-teal-300 hover:bg-[#EDF3F8]'
                                }`}
                        >
                            {isPublishedToClient ? (
                                <>
                                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                                    Publicada en Portal Cliente (Verde)
                                </>
                            ) : (
                                <>
                                    <EyeOff className="w-4 h-4 text-[#0D9488]" />
                                    Borrador Interno GS (Rojo)
                                </>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={async () => {
                                await exportOfficialMinuteDocx(buildMinuteOptions());
                            }}
                            className="px-3.5 py-2 bg-blue-900 hover:bg-blue-950 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                            <FileText className="w-4 h-4 text-blue-200" />
                            Word Oficial (.DOCX)
                        </button>
                        <button
                            type="button"
                            onClick={handleDownloadPDF}
                            className="px-3.5 py-2 bg-[#17324D] hover:bg-[#17324D] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                            <Download className="w-4 h-4 text-[#14B8A6]" />
                            PDF
                        </button>
                    </div>
                )}
            </div>

            {/* Flujo Simplificado Automático (Grabar o Subir Audio -> 100 Preguntas -> Informe y Minuta) */}
            <ClientMeetingSession
                client={{
                    id: meeting.organization_id,
                    name: meeting.organizations?.name || 'Cliente',
                }}
                initialTitle={meeting.title}
                onBack={() => navigate(`/clients/${meeting.organization_id}`)}
                onDiagnosticUpdated={() => fetchMeetingDetails()}
            />

            {minute && (
                <div className="bg-white rounded-2xl border-2 border-zinc-900 shadow-sm p-8 space-y-6">
                    <div className="border-b-2 border-zinc-900 pb-4 flex flex-col sm:flex-row sm:justify-between sm:items-start gap-3">
                        <div>
                            <span className="font-display text-xs font-bold text-[#0D9488] ">
                                Consultora GS · Minuta de Seguimiento Oficial (Rev 0)
                            </span>
                            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950 mt-1">
                                {minuteContent.titulo || meeting.title}
                            </h2>
                            <p className="text-xs text-zinc-500 mt-1">
                                Empresa: <strong className="text-zinc-950 ">{meeting.organizations?.name}</strong> · Fecha:{' '}
                                {minuteContent.cabecera?.fecha ||
                                    minuteContent.CABECERA?.FECHA ||
                                    new Date(meeting.meeting_date).toLocaleDateString('es-AR')}
                            </p>
                        </div>
                        <span
                            className={`text-xs font-bold px-3 py-1 rounded-full border ${isPublishedToClient
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                    : 'bg-[#F0FDFA] text-[#17324D] border-teal-300'
                                }`}
                        >
                            {isPublishedToClient ? 'Visible en Portal Cliente' : 'Borrador Oculto al Cliente'}
                        </span>
                    </div>

                    <div className="space-y-4">
                        <h3 className="font-display text-base font-bold text-zinc-950 border-b border-zinc-200 pb-2 ">
                            Desarrollo de Pilares Tratados ({rawTopics.length})
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {rawTopics.map((tema: any, i: number) => (
                                <div key={i} className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/60 space-y-2">
                                    <h4 className="font-display text-xs font-bold text-zinc-950 ">
                                        {tema.numero || tema.NUMERO ? `${tema.numero || tema.NUMERO}. ` : ''}
                                        {tema.titulo || tema.TITULO}
                                    </h4>
                                    <p className="text-xs text-zinc-700 leading-relaxed">
                                        {tema.resumen || tema.detalles || tema.descripcion || tema.DESCRIPCION}
                                    </p>
                                    {(tema.acuerdos || tema.ACUERDO) && (
                                        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                                            <strong>Acuerdo: </strong>
                                            {tema.acuerdos || tema.ACUERDO}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    {rawCommitments.length > 0 && (
                        <div className="space-y-3">
                            <h3 className="font-display text-base font-bold text-zinc-950 border-b border-zinc-200 pb-2 ">
                                Compromisos y Próximos Pasos (30 Días)
                            </h3>
                            <div className="overflow-x-auto rounded-xl border border-zinc-200">
                                <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                        <tr className="bg-[#17324D] text-white font-display text-[10px] ">
                                            <th className="py-2.5 px-4">Acción / Compromiso</th>
                                            <th className="py-2.5 px-4">Responsable</th>
                                            <th className="py-2.5 px-4">Plazo / Fecha</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-zinc-200">
                                        {rawCommitments.map((c: any, idx: number) => (
                                            <tr key={idx} className="hover:bg-zinc-50">
                                                <td className="py-2.5 px-4 font-medium text-zinc-900">{c.accion || c.TAREA}</td>
                                                <td className="py-2.5 px-4 text-zinc-600 font-semibold">{c.responsable || c.RESPONSABLE}</td>
                                                <td className="py-2.5 px-4 font-mono font-bold text-[#0F766E]">{c.fecha || c.FECHA_LIMITE}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {reflection && (
                        <div className="p-5 rounded-xl bg-[#17324D] text-zinc-200 border border-zinc-800 space-y-1.5">
                            <span className="text-[10px] font-bold text-[#5EEAD4] block">
                                Reflexión General del Consultor GS
                            </span>
                            <p className="text-xs leading-relaxed italic">"{reflection}"</p>
                        </div>
                    )}
                </div>
            )}

            {transcription && (
                <div className="bg-white rounded-xl border-2 border-zinc-900 shadow-sm p-6 space-y-3">
                    <h3 className="font-display text-sm font-bold text-zinc-950 flex items-center gap-2">
                        <Mic className="h-4 w-4 text-[#0D9488]" /> Transcripción Cruda de la Sesión
                    </h3>
                    <pre className="text-xs bg-gray-50 p-4 rounded-lg font-mono text-gray-700 whitespace-pre-wrap max-h-60 overflow-y-auto">
                        {transcription.content_corrected || transcription.content_raw}
                    </pre>
                </div>
            )}
        </div>
    );
}
