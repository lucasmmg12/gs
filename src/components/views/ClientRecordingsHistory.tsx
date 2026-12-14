import { Fragment, useState, useEffect, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { persistentRecorder } from '../../lib/persistentRecorder';
import { 
 Download, 
 FileText, 
 Search, 
 Clock, 
 RefreshCw,
 ChevronDown,
 ChevronUp,
 Volume2,
 Target,
 Play,
 Loader2,
 ClipboardList,
 CheckCircle2
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DIAGNOSTIC_AREAS } from '../../data/diagnosticQuestions';
import { loadOrgWorkspaceFromDb } from '../../lib/gsCloudSync';
import { analyzeMeetingForCheckout } from '../../lib/diagnosticCheckoutEngine';
import { buildOfficialMinutePdfBlob } from '../../lib/gsMinutePdfExporter';

interface ClientRecordingsHistoryProps {
 clientId: string;
 clientName: string;
 onNewRecording?: (type?: 'kickoff' | 'diagnostico' | 'seguimiento_trimestral') => void;
 headerAction?: ReactNode;
}

export default function ClientRecordingsHistory({
 clientId,
 clientName,
 onNewRecording,
 headerAction
}: ClientRecordingsHistoryProps) {
 const navigate = useNavigate();
 const [recordings, setRecordings] = useState<any[]>([]);
 const [loading, setLoading] = useState(true);
 const [searchQuery, setSearchQuery] = useState('');
 const [filterType, setFilterType] = useState<string>('all');
 const [expandedId, setExpandedId] = useState<string | null>(null);
 const [audioUrlMap, setAudioUrlMap] = useState<Record<string, string>>({});
 const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);
 const [exportingMinuteId, setExportingMinuteId] = useState<string | null>(null);
 const [clientLogoUrl, setClientLogoUrl] = useState<string | null>(null);
 const minuteBlobCacheRef = useRef<Record<string, { blob: Blob; fileName: string; logoKey: string }>>({});
 const bgPreGeneratingRef = useRef<Set<string>>(new Set());

 const fetchRecordings = async () => {
 setLoading(true);
 try {
 const { data, error } = await (supabase
 .from('gobernanza_entrevistas') as any)
 .select('*')
 .eq('client_id', clientId)
 .order('created_at', { ascending: false });

 if (error) throw error;
 setRecordings(data || []);

 // Generate signed or public URLs for storage audios
 if (data && data.length > 0) {
 const urlMap: Record<string, string> = {};
 for (const item of data) {
 if (item.audio_url) {
 const { data: publicUrlData } = supabase.storage
 .from('gobernanza_audios')
 .getPublicUrl(item.audio_url);
 
 if (publicUrlData?.publicUrl) {
 urlMap[item.id] = publicUrlData.publicUrl;
 }
 }
 }
 setAudioUrlMap(urlMap);
 }
 } catch (err: any) {
 console.error('Error fetching client recordings:', err.message);
 } finally {
 setLoading(false);
 }
 };

 useEffect(() => {
 if (clientId) {
 fetchRecordings();
 (supabase.from('organizations') as any)
 .select('logo_url')
 .eq('id', clientId)
 .maybeSingle()
 .then(({ data }: any) => {
 setClientLogoUrl(data?.logo_url ? String(data.logo_url) : null);
 })
 .catch(() => {});
 }
 }, [clientId]);

 const hasPersistedMinute = (rec: any): boolean => {
 const m = rec?.minutas;
 if (!m || typeof m !== 'object') return false;
 return Boolean(
 (typeof m.executiveSummary === 'string' && m.executiveSummary.trim().length > 20) ||
 (Array.isArray(m.topics) && m.topics.length > 0) ||
 (Array.isArray(m.topicsDiscussed) && m.topicsDiscussed.length > 0)
 );
 };

 // Pre-generación silenciosa en segundo plano para cualquier grabación nueva que aún no tenga minuta guardada
 useEffect(() => {
 if (!clientId || recordings.length === 0) return;
 const nextMissing = recordings.find((r) => {
 const hasText = String(r.transcripcion || r.transcripcion_raw || '').trim().length > 50;
 return hasText && !hasPersistedMinute(r) && !bgPreGeneratingRef.current.has(r.id);
 });
 if (!nextMissing) return;

 bgPreGeneratingRef.current.add(nextMissing.id);
 const rawT = String(nextMissing.transcripcion || nextMissing.transcripcion_raw || '').trim();
 const sample =
 rawT.length > 24000
 ? `${rawT.slice(0, 8000)}\n[...]\n${rawT.slice(Math.floor(rawT.length / 2 - 4000), Math.floor(rawT.length / 2 + 4000))}\n[...]\n${rawT.slice(-8000)}`
 : rawT;

 supabase.functions
 .invoke('gobernanza-ai', {
 body: {
 action: 'analyze_transcript_100',
 payload: {
 organization_id: clientId,
 client_name: clientName,
 meeting_title: nextMissing.titulo || `Sesión — ${clientName}`,
 duration_seconds: nextMissing.duracion_segundos || 1800,
 transcript: sample,
 catalog: [],
 skip_minute: false,
 },
 },
 })
 .then(async ({ data }) => {
 const rawMin = data?.analysis?.minute || data?.minute;
 if (!rawMin) return;
 const parsedTopics =
 Array.isArray(rawMin.topicsDiscussed) && rawMin.topicsDiscussed.length > 0
 ? rawMin.topicsDiscussed
 : Array.isArray(rawMin.topics) && rawMin.topics.length > 0
 ? rawMin.topics
 : [];
 const minuteData = {
 meetingTitle:
 nextMissing.meeting_type === 'kickoff'
 ? 'Acompañamiento en Desarrollo y Tutoría Estratégica (Kickoff)'
 : 'Acompañamiento en Desarrollo y Tutoría Estratégica',
 motivo:
 rawMin.motivo ||
 `Sesión de relevamiento y seguimiento metodológico junto a ${clientName} (${nextMissing.titulo || 'Diagnóstico 360°'}).`,
 executiveSummary:
 rawMin.executiveSummary ||
 nextMissing.resumen ||
 `Síntesis de la sesión "${nextMissing.titulo || 'Reunión'}" con ${clientName}.`,
 attendeesGS:
 Array.isArray(rawMin.attendeesGS) && rawMin.attendeesGS.length > 0
 ? rawMin.attendeesGS
 : ['Equipo Consultora GS'],
 attendeesClient:
 Array.isArray(rawMin.attendeesClient) && rawMin.attendeesClient.length > 0
 ? rawMin.attendeesClient
 : [`Directorio ${clientName}`],
 topics: parsedTopics,
 commitments: Array.isArray(rawMin.commitments) ? rawMin.commitments : [],
 reflection: rawMin.methodologicalReflection || rawMin.reflection || '',
 generatedAt: new Date().toISOString(),
 };
 await (supabase.from('gobernanza_entrevistas') as any)
 .update({
 minutas: minuteData,
 ...(nextMissing.resumen ? {} : { resumen: minuteData.executiveSummary }),
 })
 .eq('id', nextMissing.id);
 setRecordings((prev) =>
 prev.map((item) =>
 item.id === nextMissing.id
 ? { ...item, minutas: minuteData, resumen: item.resumen || minuteData.executiveSummary }
 : item
 )
 );
 })
 .catch(() => {});
 }, [clientId, clientName, recordings]);

 const triggerDownloadBlob = (blob: Blob, fileName: string) => {
 const url = URL.createObjectURL(blob);
 const a = document.createElement('a');
 a.href = url;
 a.download = fileName;
 document.body.appendChild(a);
 a.click();
 document.body.removeChild(a);
 setTimeout(() => URL.revokeObjectURL(url), 2500);
 };

 const handleDownloadOrGenerateMinute = async (rec: any, sessionIdx: number) => {
 if (exportingMinuteId === rec.id) return;
 const logoKey = clientLogoUrl || '';

 // 0ms instant hit if already rendered in this session
 const cached = minuteBlobCacheRef.current[rec.id];
 if (cached && cached.logoKey === logoKey) {
 triggerDownloadBlob(cached.blob, cached.fileName);
 return;
 }

 setExportingMinuteId(rec.id);
 try {
 const createdDate = new Date(rec.created_at);
 const meetingDateLong = createdDate.toLocaleDateString('es-AR', {
 day: 'numeric',
 month: 'long',
 year: 'numeric',
 });
 const shortDate = `${String(createdDate.getDate()).padStart(2, '0')}-${String(createdDate.getMonth() + 1).padStart(2, '0')}-${String(createdDate.getFullYear()).slice(-2)}`;
 const projectCode = localStorage.getItem(`gs_project_code_${clientId}`) || '26-028';
 const fullTranscript = String(rec.transcripcion || rec.transcripcion_raw || '').trim();

 let minuteData: any = hasPersistedMinute(rec) ? rec.minutas : null;

 // Generate ONCE via AI from the transcript and persist to Supabase gobernanza_entrevistas.minutas
 if (!minuteData) {
 let analysis: any = null;
 if (fullTranscript.length > 30) {
 try {
 analysis = await analyzeMeetingForCheckout({
 sessionId: rec.id,
 clientId,
 clientName,
 meetingTitle: rec.titulo || `Sesión — ${clientName}`,
 durationSeconds: rec.duracion_segundos || 1800,
 transcript: fullTranscript.slice(0, 28000),
 });
 } catch (err) {
 console.warn('[ClientRecordingsHistory] AI minute fallback:', err);
 }
 }

 const rawMinute = analysis?.minute;
 const parsedTopics =
 Array.isArray(rawMinute?.topicsDiscussed) && rawMinute.topicsDiscussed.length > 0
 ? rawMinute.topicsDiscussed
 : Array.isArray(rawMinute?.topics) && rawMinute.topics.length > 0
 ? rawMinute.topics
 : null;

 minuteData = {
 meetingTitle:
 rec.meeting_type === 'kickoff'
 ? 'Acompañamiento en Desarrollo y Tutoría Estratégica (Kickoff)'
 : 'Acompañamiento en Desarrollo y Tutoría Estratégica',
 motivo:
 rawMinute?.motivo ||
 `Sesión de relevamiento y seguimiento metodológico junto a ${clientName} (${rec.titulo || 'Diagnóstico 360°'}).`,
 executiveSummary:
 rawMinute?.executiveSummary ||
 analysis?.executiveSummary ||
 rec.resumen ||
 `Síntesis de la sesión "${rec.titulo || 'Reunión de trabajo'}" mantenida junto al equipo de ${clientName}.`,
 attendeesGS:
 Array.isArray(rawMinute?.attendeesGS) && rawMinute.attendeesGS.length > 0
 ? rawMinute.attendeesGS
 : ['Equipo Consultora GS'],
 attendeesClient:
 Array.isArray(rawMinute?.attendeesClient) && rawMinute.attendeesClient.length > 0
 ? rawMinute.attendeesClient
 : [`Directorio ${clientName}`],
 topics:
 parsedTopics || [
 {
 title: 'Desarrollo de la Sesión',
 intro: rec.resumen || `Principales ejes abordados junto a ${clientName}.`,
 points: [
 'Revisión de situación actual, prioridades operativas y avances del proceso.',
 ],
 },
 ],
 commitments:
 Array.isArray(rawMinute?.commitments) && rawMinute.commitments.length > 0
 ? rawMinute.commitments
 : [
 {
 responsible: `Directorio ${clientName}`,
 task: 'Revisar acuerdos de la sesión y confirmar próximos entregables.',
 deadline: 'Antes de la próxima sesión',
 },
 {
 responsible: 'Consultora GS',
 task: 'Consolidar avances en el expediente del cliente y preparar la siguiente reunión.',
 deadline: 'Próxima sesión',
 },
 ],
 reflection:
 rawMinute?.methodologicalReflection ||
 rawMinute?.reflection ||
 `Cada encuentro consolida un norte compartido para ${clientName}, transformando la experiencia cotidiana en decisiones y procesos sostenibles.`,
 generatedAt: new Date().toISOString(),
 };

 // Persist ONCE in Supabase so future downloads never re-run AI
 try {
 await (supabase.from('gobernanza_entrevistas') as any)
 .update({
 minutas: minuteData,
 ...(rec.resumen ? {} : { resumen: minuteData.executiveSummary }),
 })
 .eq('id', rec.id);

 setRecordings((prev) =>
 prev.map((item) =>
 item.id === rec.id
 ? {
 ...item,
 minutas: minuteData,
 resumen: item.resumen || minuteData.executiveSummary,
 }
 : item
 )
 );
 } catch (persistErr) {
 console.warn('[ClientRecordingsHistory] Could not persist minutas:', persistErr);
 }
 }

 // Render official GS Minute PDF (takes ~40ms from persisted JSON) and cache the Blob
 const { blob, fileName } = await buildOfficialMinutePdfBlob({
 projectCode,
 revision: '0',
 sessionNumber: Math.max(1, recordings.length - sessionIdx),
 shortDate,
 clientName,
 clientLogoUrl: clientLogoUrl || undefined,
 meetingTitle: minuteData.meetingTitle || 'Acompañamiento en Desarrollo y Tutoría Estratégica',
 meetingDate: meetingDateLong,
 motivo: minuteData.motivo || `Seguimiento metodológico junto a ${clientName}.`,
 executiveSummary: minuteData.executiveSummary || rec.resumen || '',
 attendeesGS: Array.isArray(minuteData.attendeesGS) ? minuteData.attendeesGS : ['Equipo Consultora GS'],
 attendeesClient: Array.isArray(minuteData.attendeesClient)
 ? minuteData.attendeesClient
 : [`Directorio ${clientName}`],
 topicsDiscussed: Array.isArray(minuteData.topics)
 ? minuteData.topics
 : Array.isArray(minuteData.topicsDiscussed)
 ? minuteData.topicsDiscussed
 : [],
 commitments: Array.isArray(minuteData.commitments) ? minuteData.commitments : [],
 reflection: minuteData.reflection || minuteData.methodologicalReflection || '',
 });

 minuteBlobCacheRef.current[rec.id] = { blob, fileName, logoKey };
 triggerDownloadBlob(blob, fileName);
 } finally {
 setExportingMinuteId(null);
 }
 };

 const formatDuration = (secs: number) => {
 const m = Math.floor((secs || 0) / 60);
 const s = (secs || 0) % 60;
 return `${m}m ${s.toString().padStart(2, '0')}s`;
 };

 const handleExportPDF = async (rec: any) => {
 setExportingPdfId(rec.id);
 try {
 const fullTranscript = String(rec.transcripcion || rec.transcripcion_raw || '').trim();
 const wordCount = fullTranscript ? fullTranscript.split(/\s+/).filter(Boolean).length : 0;

 // 1. Gather answered diagnostic questions (from cloud workspace + localStorage + rec.respuestas_cuestionario)
 const questionLookup = new Map<number, { title: string; areaName: string }>();
 DIAGNOSTIC_AREAS.forEach((area) => {
 area.questions.forEach((q) => {
 questionLookup.set(q.id, { title: q.title, areaName: `${area.number}. ${area.name}` });
 });
 });

 let qualMap: Record<number, { answer: string; quote?: string; sourceSessionTitle?: string }> = {};
 try {
 const localRaw = localStorage.getItem(`gs_qualitative_answers_${clientId}`);
 if (localRaw) qualMap = { ...qualMap, ...JSON.parse(localRaw) };
 } catch {
 // ignore
 }
 try {
 const cloudWs = await loadOrgWorkspaceFromDb(clientId);
 if (cloudWs?.qualitativeAnswers) {
 Object.entries(cloudWs.qualitativeAnswers).forEach(([k, v]: [string, any]) => {
 if (v?.answer) {
 qualMap[Number(k)] = {
 answer: v.answer,
 quote: v.quote,
 sourceSessionTitle: v.sourceSessionTitle,
 };
 }
 });
 }
 } catch {
 // ignore
 }

 // 2. Generate/enrich executive summary, insights, topics & commitments if missing
 let executiveSummary = String(rec.resumen || '').trim();
 let insightsList: string[] = [];
 let topicsList: { title: string; points: string[] }[] = [];
 let commitmentsList: { responsible: string; task: string; deadline: string }[] = [];
 let methodologicalReflection = '';

 if (fullTranscript && (!executiveSummary || executiveSummary.length < 40)) {
 try {
 const analysis = await analyzeMeetingForCheckout({
 sessionId: rec.id,
 clientId,
 clientName,
 meetingTitle: rec.titulo || `Sesión — ${clientName}`,
 durationSeconds: rec.duracion_segundos || 1800,
 transcript: fullTranscript.slice(0, 26000),
 });
 if (analysis?.minute) {
 executiveSummary = analysis.minute.executiveSummary || executiveSummary;
 topicsList = (analysis.minute.topicsDiscussed || []).map((t) => ({
 title: t.title,
 points: t.points || [],
 }));
 commitmentsList = (analysis.minute.commitments || []).map((c) => ({
 responsible: c.responsible,
 task: c.task,
 deadline: c.deadline,
 }));
 methodologicalReflection = analysis.minute.methodologicalReflection || '';
 insightsList = (analysis.minute.agreements || []).slice(0, 8);
 }
 if (Array.isArray(analysis?.suggestions) && analysis.suggestions.length > 0) {
 analysis.suggestions.forEach((d) => {
 const qId = d.questionId;
 const ansText = d.reason || (d as any).quote || (d as any).suggestedLabel || '';
 if (qId && ansText && !qualMap[qId]) {
 qualMap[qId] = {
 answer: ansText,
 quote: (d as any).quote || ansText,
 sourceSessionTitle: rec.titulo,
 };
 }
 });
 }
 } catch (aiErr) {
 console.warn('[ClientRecordingsHistory] AI enrichment fallback:', aiErr);
 }
 }

 // Build matched questions rows (prioritizing those tied to this session, else all client answers)
 const allQualEntries = Object.entries(qualMap)
 .map(([k, v]) => ({ qId: Number(k), ...v }))
 .filter((e) => e.answer && e.answer.trim().length > 0)
 .sort((a, b) => a.qId - b.qId);

 const sessionTitleLower = String(rec.titulo || '').toLowerCase();
 const sessionSpecific = allQualEntries.filter(
 (e) => e.sourceSessionTitle && sessionTitleLower && e.sourceSessionTitle.toLowerCase().includes(sessionTitleLower.slice(0, 12))
 );
 const displayedQuestions = sessionSpecific.length > 0 ? sessionSpecific : allQualEntries;

 if (!executiveSummary) {
 executiveSummary = fullTranscript
 ? `Sesión de trabajo con ${clientName} (${formatDuration(rec.duracion_segundos)}, ${wordCount.toLocaleString('es-AR')} palabras transcritas). El registro completo de la conversación y las respuestas del Diagnóstico 360° consolidadas se detallan en las secciones siguientes.`
 : `Sesión registrada para ${clientName} sin transcripción cargada aún.`;
 }

 if (insightsList.length === 0) {
 const topAreas = Array.from(
 new Set(
 displayedQuestions
 .map((q) => questionLookup.get(q.qId)?.areaName)
 .filter(Boolean) as string[]
 )
 ).slice(0, 5);
 insightsList = [
 `Cobertura relevada: ${displayedQuestions.length} preguntas del Diagnóstico 360° documentadas con evidencia.`,
 topAreas.length > 0
 ? `Áreas organizacionales con mayor foco en el relevamiento: ${topAreas.join(', ')}.`
 : `Tipo de encuentro: ${(rec.meeting_type || 'Diagnóstico 360°').toUpperCase()} (${formatDuration(rec.duracion_segundos)}).`,
 wordCount > 0
 ? `Volumen de conversación analizado: ${wordCount.toLocaleString('es-AR')} palabras (${fullTranscript.length.toLocaleString('es-AR')} caracteres) disponibles íntegramente en la sección de Transcripción Completa.`
 : 'Sesión pendiente de transcripción de audio.',
 ];
 }

 // 3. Build PDF with exact system aesthetic (#17324D navy + #0D9488 teal)
 const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
 const pageW = doc.internal.pageSize.getWidth();
 const pageH = doc.internal.pageSize.getHeight();
 const marginX = 16;
 const contentW = pageW - marginX * 2;

 const NAVY: [number, number, number] = [23, 50, 77]; // #17324D
 const TEAL: [number, number, number] = [13, 148, 136]; // #0D9488
 const TEAL_DARK: [number, number, number] = [15, 118, 110]; // #0F766E
 const TEXT_MAIN: [number, number, number] = [30, 41, 59];
 const TEXT_MUTED: [number, number, number] = [100, 116, 139];

 const dateStr = `${new Date(rec.created_at).toLocaleDateString('es-AR')} · ${new Date(rec.created_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs`;
 const typeLabel =
 rec.meeting_type === 'kickoff'
 ? 'Kickoff / OMV'
 : rec.meeting_type === 'seguimiento_trimestral'
 ? 'Seguimiento Trimestral'
 : 'Diagnóstico 360°';

 // Header Banner (#17324D + #0D9488 stripe)
 doc.setFillColor(...NAVY);
 doc.rect(0, 0, pageW, 32, 'F');
 doc.setFillColor(...TEAL);
 doc.rect(0, 32, pageW, 1.5, 'F');

 doc.setFont('helvetica', 'bold');
 doc.setFontSize(8.5);
 doc.setTextColor(94, 234, 212);
 doc.text('CONSULTORA GS · INFORME DE SESIÓN, INSIGHTS Y DIAGNÓSTICO 360°', marginX, 12);

 doc.setFont('helvetica', 'bold');
 doc.setFontSize(15);
 doc.setTextColor(255, 255, 255);
 const titleLines = doc.splitTextToSize(rec.titulo || `Sesión — ${clientName}`, contentW);
 doc.text(titleLines[0], marginX, 22);

 doc.setFont('helvetica', 'normal');
 doc.setFontSize(9);
 doc.setTextColor(203, 213, 225);
 doc.text(`Empresa Cliente: ${clientName}`, marginX, 28.5);

 // Metadata strip (#F0FDFA)
 let y = 40;
 doc.setFillColor(240, 253, 250);
 doc.setDrawColor(153, 246, 228);
 doc.setLineWidth(0.3);
 doc.roundedRect(marginX, y, contentW, 16, 2, 2, 'FD');

 const colW = contentW / 4;
 const metaItems = [
 ['TIPO DE SESIÓN', typeLabel],
 ['FECHA Y HORA', dateStr],
 ['DURACIÓN', formatDuration(rec.duracion_segundos)],
 ['TRANSCRIPCIÓN', wordCount > 0 ? `${wordCount.toLocaleString('es-AR')} palabras` : 'Sin texto'],
 ];
 metaItems.forEach(([k, v], i) => {
 const x = marginX + i * colW + 4;
 doc.setFont('helvetica', 'bold');
 doc.setFontSize(7);
 doc.setTextColor(...TEAL_DARK);
 doc.text(k, x, y + 6);
 doc.setFont('helvetica', 'bold');
 doc.setFontSize(8.5);
 doc.setTextColor(...NAVY);
 doc.text(v, x, y + 12.2);
 });

 y += 23;

 const ensureSpace = (neededMm: number) => {
 if (y + neededMm > pageH - 22) {
 doc.addPage();
 y = 20;
 }
 };

 const addSectionHeading = (num: string, title: string) => {
 ensureSpace(14);
 doc.setFont('helvetica', 'bold');
 doc.setFontSize(11);
 doc.setTextColor(...NAVY);
 doc.text(`${num}. ${title}`, marginX, y);
 y += 2;
 doc.setDrawColor(...TEAL);
 doc.setLineWidth(0.5);
 doc.line(marginX, y, marginX + 55, y);
 y += 5.5;
 };

 // SECTION 1: Executive Summary & Insights
 addSectionHeading('1', 'Síntesis Explicativa e Insights de la Charla');

 doc.setFont('helvetica', 'normal');
 doc.setFontSize(9.5);
 doc.setTextColor(...TEXT_MAIN);
 const sumLines = doc.splitTextToSize(executiveSummary, contentW);
 sumLines.forEach((line: string) => {
 ensureSpace(5);
 doc.text(line, marginX, y);
 y += 4.6;
 });
 y += 3;

 if (insightsList.length > 0) {
 ensureSpace(16);
 doc.setFillColor(237, 243, 248);
 doc.setDrawColor(203, 213, 225);
 doc.setLineWidth(0.25);

 const insightBlocks = insightsList.map((ins) => doc.splitTextToSize(`•  ${ins}`, contentW - 8));
 const totalInsightLines = insightBlocks.reduce((acc, b) => acc + b.length, 0);
 const boxH = totalInsightLines * 4.4 + 11;
 ensureSpace(boxH + 4);
 doc.roundedRect(marginX, y, contentW, boxH, 2, 2, 'FD');

 doc.setFont('helvetica', 'bold');
 doc.setFontSize(8.5);
 doc.setTextColor(...NAVY);
 doc.text('INSIGHTS Y CLAVES ESTRATÉGICAS DE LA CONVERSACIÓN', marginX + 4, y + 5.5);

 let iy = y + 10.5;
 doc.setFont('helvetica', 'normal');
 doc.setFontSize(8.8);
 doc.setTextColor(...TEXT_MAIN);
 insightBlocks.forEach((lines) => {
 lines.forEach((ln: string) => {
 doc.text(ln, marginX + 4, iy);
 iy += 4.4;
 });
 });
 y += boxH + 6;
 }

 if (topicsList.length > 0) {
 ensureSpace(14);
 doc.setFont('helvetica', 'bold');
 doc.setFontSize(9.5);
 doc.setTextColor(...TEAL_DARK);
 doc.text('Temas Desarrollados en Sesión:', marginX, y);
 y += 5;
 topicsList.forEach((t) => {
 ensureSpace(10);
 doc.setFont('helvetica', 'bold');
 doc.setFontSize(9);
 doc.setTextColor(...NAVY);
 doc.text(t.title, marginX + 2, y);
 y += 4.5;
 doc.setFont('helvetica', 'normal');
 doc.setFontSize(8.6);
 doc.setTextColor(...TEXT_MAIN);
 (t.points || []).forEach((pt) => {
 const ptLines = doc.splitTextToSize(`–  ${pt.replace(/\*\*/g, '')}`, contentW - 6);
 ptLines.forEach((ln: string) => {
 ensureSpace(4.5);
 doc.text(ln, marginX + 4, y);
 y += 4.2;
 });
 });
 y += 2;
 });
 }

 if (commitmentsList.length > 0) {
 ensureSpace(22);
 autoTable(doc, {
 startY: y,
 margin: { left: marginX, right: marginX },
 theme: 'grid',
 head: [['Responsable', 'Compromiso / Próximo Paso', 'Plazo']],
 body: commitmentsList.map((c) => [c.responsible, c.task, c.deadline]),
 styles: { font: 'helvetica', fontSize: 8.3, cellPadding: 2.5, textColor: TEXT_MAIN },
 headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold' },
 alternateRowStyles: { fillColor: [248, 250, 252] },
 });
 y = ((doc as any).lastAutoTable?.finalY || y + 20) + 6;
 }

 if (methodologicalReflection) {
 const refLines = doc.splitTextToSize(`Lectura Metodológica GS: ${methodologicalReflection}`, contentW - 8);
 const refH = refLines.length * 4.4 + 6;
 ensureSpace(refH + 4);
 doc.setFillColor(240, 253, 250);
 doc.setDrawColor(...TEAL);
 doc.setLineWidth(0.3);
 doc.roundedRect(marginX, y, contentW, refH, 2, 2, 'FD');
 doc.setFont('helvetica', 'italic');
 doc.setFontSize(8.8);
 doc.setTextColor(...NAVY);
 doc.text(refLines, marginX + 4, y + 4.8);
 y += refH + 7;
 }

 // SECTION 2: Diagnostic 360 Questions Filled
 addSectionHeading(
 '2',
 `Preguntas del Diagnóstico 360° Respondidas (${displayedQuestions.length})`
 );

 if (displayedQuestions.length > 0) {
 autoTable(doc, {
 startY: y,
 margin: { left: marginX, right: marginX },
 theme: 'grid',
 head: [['#', 'Área / Pregunta Relevada', 'Respuesta y Evidencia Registrada']],
 body: displayedQuestions.map((item) => {
 const meta = questionLookup.get(item.qId);
 const qLabel = meta ? `[${meta.areaName}]\n${meta.title}` : `Pregunta #${item.qId}`;
 const ansBody = item.quote && item.quote !== item.answer
 ? `${item.answer}\nCita: "${item.quote}"`
 : item.answer;
 return [`P${item.qId}`, qLabel, ansBody];
 }),
 styles: {
 font: 'helvetica',
 fontSize: 8,
 cellPadding: 2.4,
 textColor: TEXT_MAIN,
 valign: 'top',
 overflow: 'linebreak',
 },
 headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold' },
 alternateRowStyles: { fillColor: [248, 250, 252] },
 columnStyles: {
 0: { cellWidth: 12, fontStyle: 'bold', textColor: TEAL_DARK, halign: 'center' },
 1: { cellWidth: 68, fontStyle: 'bold', textColor: NAVY },
 2: { cellWidth: contentW - 80 },
 },
 });
 y = ((doc as any).lastAutoTable?.finalY || y + 25) + 8;
 } else if (Array.isArray(rec.respuestas_cuestionario) && rec.respuestas_cuestionario.length > 0) {
 autoTable(doc, {
 startY: y,
 margin: { left: marginX, right: marginX },
 theme: 'grid',
 head: [['#', 'Respuesta Validada en Check-Out']],
 body: rec.respuestas_cuestionario.map((ans: any, idx: number) => [`#${idx + 1}`, String(ans)]),
 styles: { font: 'helvetica', fontSize: 8.2, cellPadding: 2.5, textColor: TEXT_MAIN },
 headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontStyle: 'bold' },
 columnStyles: { 0: { cellWidth: 14, halign: 'center', fontStyle: 'bold' } },
 });
 y = ((doc as any).lastAutoTable?.finalY || y + 25) + 8;
 } else {
 doc.setFont('helvetica', 'italic');
 doc.setFontSize(8.8);
 doc.setTextColor(...TEXT_MUTED);
 doc.text('Aún no hay preguntas del Diagnóstico 360° vinculadas a esta sesión.', marginX, y);
 y += 8;
 }

 // Institutional Footer on EVERY page + "Powered by Grow Labs"
 const totalPages = doc.getNumberOfPages();
 for (let p = 1; p <= totalPages; p++) {
 doc.setPage(p);
 doc.setDrawColor(226, 232, 240);
 doc.setLineWidth(0.25);
 doc.line(marginX, pageH - 14, pageW - marginX, pageH - 14);

 doc.setFont('helvetica', 'normal');
 doc.setFontSize(7.5);
 doc.setTextColor(...TEXT_MUTED);
 doc.text(`${clientName} · ${(rec.titulo || 'Sesión').slice(0, 48)}`, marginX, pageH - 9);

 doc.setFont('helvetica', 'normal');
 doc.setFontSize(7.5);
 doc.setTextColor(...TEXT_MUTED);
 doc.text(`Página ${p} de ${totalPages}`, pageW / 2, pageH - 9, { align: 'center' });

 doc.setFont('helvetica', 'bold');
 doc.setFontSize(7.5);
 doc.setTextColor(...TEAL);
 doc.text('Powered by Grow Labs', pageW - marginX, pageH - 9, { align: 'right' });
 }

 const slugClient = clientName.trim().replace(/[^a-zA-Z0-9ÁÉÍÓÚáéíóúÑñ]+/g, '_');
 const slugTitle = (rec.titulo || 'Sesion').trim().replace(/[^a-zA-Z0-9ÁÉÍÓÚáéíóúÑñ]+/g, '_').slice(0, 32);
 doc.save(`${slugClient}_${slugTitle}_Insights_y_Respuestas.pdf`);
 } finally {
 setExportingPdfId(null);
 }
 };

 const handleDownloadTranscriptTxt = (rec: any) => {
 const fullTranscript = (rec.transcripcion || rec.transcripcion_raw || '').trim();
 const wordCount = fullTranscript ? fullTranscript.split(/\s+/).filter(Boolean).length : 0;
 const createdDate = new Date(rec.created_at);
 const dateStr = `${createdDate.toLocaleDateString('es-AR')} · ${createdDate.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs`;
 const typeLabel =
 rec.meeting_type === 'kickoff'
 ? 'Kickoff / OMV'
 : rec.meeting_type === 'seguimiento_trimestral'
 ? 'Seguimiento Trimestral'
 : 'Diagnóstico 360°';

 const content = [
 'CONSULTORA GS · TRANSCRIPCIÓN COMPLETA DE SESIÓN',
 '========================================================================',
 `Empresa Cliente : ${clientName}`,
 `Sesión          : ${rec.titulo || 'Sesión grabada'}`,
 `Tipo de Sesión  : ${typeLabel}`,
 `Fecha y Hora    : ${dateStr}`,
 `Duración        : ${formatDuration(rec.duracion_segundos)}`,
 `Extensión       : ${wordCount.toLocaleString('es-AR')} palabras`,
 '========================================================================',
 '',
 fullTranscript || 'No se encontró texto transcrito para esta grabación.',
 '',
 '------------------------------------------------------------------------',
 'Powered by Grow Labs',
 ].join('\n');

 const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
 const url = URL.createObjectURL(blob);
 const a = document.createElement('a');
 const slugClient = clientName.trim().replace(/[^a-zA-Z0-9ÁÉÍÓÚáéíóúÑñ]+/g, '_');
 const slugTitle = (rec.titulo || 'Sesion').trim().replace(/[^a-zA-Z0-9ÁÉÍÓÚáéíóúÑñ]+/g, '_').slice(0, 32);
 a.href = url;
 a.download = `${slugClient}_${slugTitle}_Transcripcion.txt`;
 a.click();
 URL.revokeObjectURL(url);
 };

 const filtered = recordings.filter(r => {
 const matchesType = filterType === 'all' || (r.meeting_type || 'diagnostico') === filterType;
 const matchesSearch = !searchQuery.trim() || 
 (r.titulo || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
 (r.resumen || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
 (r.transcripcion || '').toLowerCase().includes(searchQuery.toLowerCase());
 return matchesType && matchesSearch;
 });

 return (
 <div className="space-y-3">
 {/* Compact Header with Search & Filter */}
 <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white px-4 py-3 rounded-xl border border-slate-200 shadow-2xs">
 <div className="flex items-center gap-2.5 min-w-0">
 <Volume2 className="w-4 h-4 text-[#0D9488] shrink-0" />
 <h2 className="font-display text-sm font-bold text-slate-900 tracking-tight truncate">
 Historial de Grabaciones ({filtered.length})
 </h2>
 </div>

 <div className="flex flex-wrap items-center gap-2">
 <div className="relative">
 <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
 <input
 type="text"
 value={searchQuery}
 onChange={e => setSearchQuery(e.target.value)}
 placeholder="Buscar grabación..."
 className="pl-8 pr-2.5 py-1 text-xs rounded-lg border border-slate-200 focus:border-[#0D9488] focus:outline-none w-40 sm:w-48 bg-slate-50/50"
 />
 </div>

 <select
 value={filterType}
 onChange={e => setFilterType(e.target.value)}
 className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 focus:border-[#0D9488] focus:outline-none font-medium bg-slate-50/50 text-slate-700"
 >
 <option value="all">Todos los Tipos</option>
 <option value="kickoff">Kick off (OMV)</option>
 <option value="diagnostico">Diagnóstico 360°</option>
 <option value="seguimiento_trimestral">Seguimiento Trimestral</option>
 </select>

 <button
 onClick={fetchRecordings}
 className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
 title="Actualizar listado"
 >
 <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
 </button>
 {headerAction}
 </div>
 </div>

 {/* Compact Excel-Style Spreadsheet Table */}
 {loading ? (
 <div className="bg-white p-8 rounded-xl border border-slate-200 text-center space-y-2">
 <RefreshCw className="w-5 h-5 text-[#0D9488] animate-spin mx-auto" />
 <p className="text-xs font-semibold text-slate-500">Cargando grabaciones del cliente...</p>
 </div>
 ) : filtered.length === 0 ? (
 <div className="bg-white p-8 rounded-xl border border-dashed border-slate-200 text-center space-y-2.5">
 <FileText className="w-6 h-6 text-slate-400 mx-auto" />
 <p className="text-xs font-medium text-slate-600">
 No se encontraron grabaciones registradas con los filtros actuales.
 </p>
 {onNewRecording && (
 <button
 onClick={() => onNewRecording('diagnostico')}
 className="px-3.5 py-1.5 bg-[#0D9488] hover:bg-[#0F766E] text-white rounded-lg text-xs font-semibold shadow-xs transition-all cursor-pointer"
 >
 Iniciar Primera Grabación
 </button>
 )}
 </div>
 ) : (
 <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-x-auto">
 <table className="w-full border-collapse text-left text-xs">
 <thead>
 <tr className="bg-[#17324D] text-white text-[10.5px] uppercase tracking-wider">
 <th className="py-2 px-2 font-semibold border-r border-white/15 w-8 text-center">#</th>
 <th className="py-2 px-2.5 font-semibold border-r border-white/15">Sesión / Grabación</th>
 <th className="py-2 px-2 font-semibold border-r border-white/15 whitespace-nowrap">Fecha</th>
 <th className="py-2 px-2 font-semibold border-r border-white/15 whitespace-nowrap text-right">Duración</th>
 <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap">Acciones</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-slate-200">
 {filtered.map((rec, idx) => {
 const isExpanded = expandedId === rec.id;
 const audioSrc = audioUrlMap[rec.id];
 const recDate = new Date(rec.created_at);
 const compactDate = recDate.toLocaleDateString('es-AR', {
 day: '2-digit',
 month: '2-digit',
 year: '2-digit'
 });
 const compactTime = recDate.toLocaleTimeString('es-AR', {
 hour: '2-digit',
 minute: '2-digit',
 hour12: false
 });

 return (
 <Fragment key={rec.id}>
 <tr
 className={`transition-colors ${
 idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'
 } hover:bg-teal-50/40`}
 >
 <td className="py-2 px-2 text-center font-mono text-[11px] text-slate-400 border-r border-slate-200">
 {idx + 1}
 </td>
 <td className="py-2 px-2.5 border-r border-slate-200 min-w-0">
 <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
 <span
 className="font-semibold text-slate-900 truncate max-w-[240px] xl:max-w-[340px]"
 title={rec.titulo || 'Auditoría General'}
 >
 {rec.titulo || 'Auditoría General'}
 </span>
 <div className="inline-flex items-center gap-1 shrink-0">
 <span
 className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-semibold leading-none ${
 rec.meeting_type === 'kickoff'
 ? 'bg-purple-50 text-purple-700 border border-purple-200'
 : rec.meeting_type === 'seguimiento_trimestral'
 ? 'bg-blue-50 text-blue-700 border border-blue-200'
 : 'bg-teal-50 text-[#0F766E] border border-teal-200'
 }`}
 >
 {rec.meeting_type === 'kickoff'
 ? 'Kickoff'
 : rec.meeting_type === 'seguimiento_trimestral'
 ? 'Seguimiento'
 : 'Diagnóstico'}
 </span>
 <span
 className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-medium leading-none ${
 rec.validation_status === 'accepted'
 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
 : 'bg-slate-100 text-slate-500 border border-slate-200'
 }`}
 >
 {rec.validation_status === 'accepted' ? '✓ Validado' : 'Pendiente'}
 </span>
 </div>
 </div>
 </td>
 <td className="py-2 px-2 border-r border-slate-200 whitespace-nowrap font-mono text-[10.5px] text-slate-500">
 {compactDate} <span className="text-slate-400">{compactTime}</span>
 </td>
 <td className="py-2 px-2 border-r border-slate-200 whitespace-nowrap text-right font-mono text-[10.5px] font-semibold text-slate-700">
 <span className="inline-flex items-center gap-1">
 <Clock className="w-3 h-3 text-slate-400" />
 {formatDuration(rec.duracion_segundos)}
 </span>
 </td>
 <td className="py-2 px-2 whitespace-nowrap text-right">
 <div className="inline-flex items-center gap-1">
 <button
 type="button"
 onClick={async () => {
 await persistentRecorder.loadExistingSessionToContinue({
 id: rec.id,
 clientId,
 clientName,
 title: rec.titulo || `Sesión - ${clientName}`,
 meetingType: rec.meeting_type || 'diagnostico',
 transcript: rec.transcripcion || rec.transcripcion_raw || '',
 durationSeconds: rec.duracion_segundos || 0,
 });
 navigate(`/clients/${clientId}/meetings/live`);
 }}
 className="px-2 py-1 rounded bg-[#0D9488] hover:bg-[#0F766E] text-white font-semibold text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
 title="Continuar grabando sobre esta sesión"
 >
 <Play className="w-2.5 h-2.5 fill-white" /> Continuar
 </button>

 <button
 type="button"
 disabled={exportingMinuteId === rec.id}
 onClick={() => handleDownloadOrGenerateMinute(rec, idx)}
 className={`px-1.5 py-1 rounded border font-medium text-[10.5px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 transition-colors ${
 hasPersistedMinute(rec)
 ? 'border-amber-200 bg-amber-50/70 hover:bg-amber-100/70 text-amber-900'
 : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
 }`}
 title={
 hasPersistedMinute(rec)
 ? 'Descargar Minuta Oficial GS (ya generada — descarga instantánea)'
 : 'Generar Minuta Oficial GS desde la transcripción (se genera una sola vez y queda guardada)'
 }
 >
 {exportingMinuteId === rec.id ? (
 <Loader2 className="w-3 h-3 animate-spin text-[#D87850]" />
 ) : hasPersistedMinute(rec) ? (
 <CheckCircle2 className="w-3 h-3 text-emerald-600" />
 ) : (
 <ClipboardList className="w-3 h-3 text-[#D87850]" />
 )}
 {exportingMinuteId === rec.id ? '...' : 'Minuta'}
 </button>

 <button
 disabled={exportingPdfId === rec.id}
 onClick={() => handleExportPDF(rec)}
 className="px-1.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-[10.5px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
 title="Descargar PDF con insights y preguntas del Diagnóstico 360° respondidas"
 >
 {exportingPdfId === rec.id ? (
 <Loader2 className="w-3 h-3 animate-spin text-[#0D9488]" />
 ) : (
 <Download className="w-3 h-3 text-[#0D9488]" />
 )}
 {exportingPdfId === rec.id ? '...' : 'PDF'}
 </button>

 <button
 type="button"
 disabled={!(rec.transcripcion || rec.transcripcion_raw || '').trim()}
 onClick={() => handleDownloadTranscriptTxt(rec)}
 className="px-1.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-[10.5px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
 title="Descargar transcripción completa en texto plano (.TXT)"
 >
 <FileText className="w-3 h-3 text-slate-500" />
 TXT
 </button>

 <button
 onClick={() => setExpandedId(isExpanded ? null : rec.id)}
 className={`p-1 rounded border transition-colors cursor-pointer ${
 isExpanded
 ? 'bg-[#17324D] text-white border-[#17324D]'
 : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
 }`}
 title={isExpanded ? 'Contraer' : 'Ver audio y transcripción'}
 >
 {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
 </button>
 </div>
 </td>
 </tr>

 {isExpanded && (
 <tr className="bg-slate-50/90">
 <td colSpan={5} className="p-4 border-t border-slate-200 space-y-3">
 {audioSrc && (
 <div className="bg-white px-3 py-2 rounded-lg border border-slate-200 flex items-center gap-3">
 <Volume2 className="w-4 h-4 text-[#0D9488] shrink-0" />
 <audio controls src={audioSrc} className="w-full h-8" preload="none">
 Tu navegador no soporta el elemento de audio.
 </audio>
 </div>
 )}

 {rec.resumen && (
 <div className="space-y-1">
 <h4 className="font-display text-xs font-bold text-slate-900 flex items-center gap-1.5">
 <FileText className="w-3.5 h-3.5 text-[#0D9488]" /> Resumen Ejecutivo
 </h4>
 <p className="text-xs text-slate-700 bg-white p-3 rounded-lg border border-slate-200 leading-relaxed">
 {rec.resumen}
 </p>
 </div>
 )}

 {rec.omv_deliverable?.vision_3_years && (
 <div className="bg-purple-50/50 p-3 rounded-lg border border-purple-200">
 <span className="font-display text-xs font-bold text-purple-800 flex items-center gap-1.5">
 <Target className="w-3.5 h-3.5" /> Entregable OMV (Visión a 3 Años)
 </span>
 <p className="text-xs font-medium text-slate-800 mt-1">
 "{rec.omv_deliverable.vision_3_years}"
 </p>
 </div>
 )}

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white p-3 rounded-lg border border-slate-200 text-xs">
 <div>
 <span className="text-[10px] font-semibold text-slate-400">
 Validado en Check out por:
 </span>
 <p className="font-semibold text-slate-900 mt-0.5">
 {rec.validated_by || 'Aprobación del Director General'}
 </p>
 </div>
 <div>
 <span className="text-[10px] font-semibold text-slate-400">
 Observaciones / Feedback:
 </span>
 <p className="text-slate-600 mt-0.5">
 {rec.client_feedback || 'Sin observaciones adicionales.'}
 </p>
 </div>
 </div>

 {rec.transcripcion && (
 <details className="border border-slate-200 rounded-lg bg-white p-2.5">
 <summary className="text-xs font-semibold text-slate-700 cursor-pointer hover:text-[#0D9488]">
 Ver Transcripción Completa de Whisper
 </summary>
 <div className="mt-2 p-3 bg-slate-50 rounded-lg text-xs font-mono text-slate-700 max-h-56 overflow-y-auto whitespace-pre-wrap leading-relaxed border border-slate-100">
 {rec.transcripcion}
 </div>
 </details>
 )}
 </td>
 </tr>
 )}
 </Fragment>
 );
 })}
 </tbody>
 </table>
 </div>
 )}
 </div>
 );
}

