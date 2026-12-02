import { Fragment, useState, useEffect } from 'react';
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
 Play
} from 'lucide-react';
import { jsPDF } from 'jspdf';

interface ClientRecordingsHistoryProps {
 clientId: string;
 clientName: string;
 onNewRecording?: (type?: 'kickoff' | 'diagnostico' | 'seguimiento_trimestral') => void;
}

export default function ClientRecordingsHistory({
 clientId,
 clientName,
 onNewRecording
}: ClientRecordingsHistoryProps) {
 const navigate = useNavigate();
 const [recordings, setRecordings] = useState<any[]>([]);
 const [loading, setLoading] = useState(true);
 const [searchQuery, setSearchQuery] = useState('');
 const [filterType, setFilterType] = useState<string>('all');
 const [expandedId, setExpandedId] = useState<string | null>(null);
 const [audioUrlMap, setAudioUrlMap] = useState<Record<string, string>>({});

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
 }
 }, [clientId]);

 const formatDuration = (secs: number) => {
 const m = Math.floor((secs || 0) / 60);
 const s = (secs || 0) % 60;
 return `${m}m ${s.toString().padStart(2, '0')}s`;
 };

 const handleExportPDF = (rec: any) => {
 const doc = new jsPDF();
 const margin = 14;
 let yPos = 22;

 // Header Redline
 doc.setFillColor(220, 38, 38);
 doc.rect(0, 0, 210, 8, 'F');

 doc.setFont('helvetica', 'bold');
 doc.setFontSize(16);
 doc.setTextColor(9, 9, 11);
 doc.text(rec.titulo || 'Informe de Grabación de Sesión', margin, yPos);
 yPos += 7;

 doc.setFontSize(10);
 doc.setFont('helvetica', 'normal');
 doc.setTextColor(100, 116, 139);
 doc.text(`Cliente: ${clientName} • Tipo: ${(rec.meeting_type || 'diagnóstico').toUpperCase()} • Duración: ${formatDuration(rec.duracion_segundos)} • Fecha: ${new Date(rec.created_at).toLocaleDateString('es-AR')}`, margin, yPos);
 yPos += 12;

 if (rec.resumen) {
 doc.setFont('helvetica', 'bold');
 doc.setFontSize(12);
 doc.setTextColor(9, 9, 11);
 doc.text('Resumen Ejecutivo:', margin, yPos);
 yPos += 6;

 doc.setFont('helvetica', 'normal');
 doc.setFontSize(10);
 doc.setTextColor(51, 65, 85);
 const split = doc.splitTextToSize(rec.resumen, 180);
 doc.text(split, margin, yPos);
 yPos += split.length * 5 + 10;
 }

 if (Array.isArray(rec.respuestas_cuestionario) && rec.respuestas_cuestionario.length > 0) {
 doc.setFont('helvetica', 'bold');
 doc.setFontSize(12);
 doc.setTextColor(9, 9, 11);
 doc.text('Respuestas Validadas en Check out:', margin, yPos);
 yPos += 7;

 rec.respuestas_cuestionario.forEach((ans: any, idx: number) => {
 if (yPos > 260) {
 doc.addPage();
 yPos = 20;
 }
 doc.setFont('helvetica', 'bold');
 doc.setFontSize(10);
 doc.setTextColor(9, 9, 11);
 doc.text(`Respuesta #${idx + 1}:`, margin, yPos);
 yPos += 5;

 doc.setFont('helvetica', 'normal');
 doc.setFontSize(9);
 doc.setTextColor(71, 85, 105);
 const aLines = doc.splitTextToSize(String(ans), 175);
 doc.text(aLines, margin + 4, yPos);
 yPos += aLines.length * 5 + 6;
 });
 }

 doc.save(`Grabacion_${clientName.replace(/\s+/g, '_')}_${rec.id.substring(0, 6)}.pdf`);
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
 className="pl-8 pr-2.5 py-1 text-xs rounded-lg border border-slate-200 focus:border-[#0D9488] focus:outline-none w-44 sm:w-52 bg-slate-50/50"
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
 <div className="bg-white rounded-xl border border-slate-300 shadow-2xs overflow-x-auto">
 <table className="w-full border-collapse text-left text-xs">
 <thead>
 <tr className="bg-[#17324D] text-white text-[11px] uppercase tracking-wider">
 <th className="py-2 px-2.5 font-semibold border-r border-white/15 w-9 text-center">#</th>
 <th className="py-2 px-3 font-semibold border-r border-white/15">Sesión / Grabación</th>
 <th className="py-2 px-2.5 font-semibold border-r border-white/15 whitespace-nowrap">Tipo</th>
 <th className="py-2 px-2.5 font-semibold border-r border-white/15 whitespace-nowrap">Estado</th>
 <th className="py-2 px-2.5 font-semibold border-r border-white/15 whitespace-nowrap">Fecha / Hora</th>
 <th className="py-2 px-2.5 font-semibold border-r border-white/15 whitespace-nowrap text-right">Duración</th>
 <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap">Acciones</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-slate-200">
 {filtered.map((rec, idx) => {
 const isExpanded = expandedId === rec.id;
 const audioSrc = audioUrlMap[rec.id];

 return (
 <Fragment key={rec.id}>
 <tr
 className={`transition-colors ${
 idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'
 } hover:bg-teal-50/40`}
 >
 <td className="py-1.5 px-2.5 text-center font-mono text-[11px] text-slate-400 border-r border-slate-200">
 {idx + 1}
 </td>
 <td className="py-1.5 px-3 font-semibold text-slate-900 border-r border-slate-200 max-w-xs truncate">
 {rec.titulo || 'Auditoría General'}
 </td>
 <td className="py-1.5 px-2.5 border-r border-slate-200 whitespace-nowrap">
 <span
 className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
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
 </td>
 <td className="py-1.5 px-2.5 border-r border-slate-200 whitespace-nowrap">
 <span
 className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium ${
 rec.validation_status === 'accepted'
 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
 : 'bg-slate-100 text-slate-600 border border-slate-200'
 }`}
 >
 {rec.validation_status === 'accepted' ? '✓ Validado' : 'Pendiente'}
 </span>
 </td>
 <td className="py-1.5 px-2.5 border-r border-slate-200 whitespace-nowrap font-mono text-[11px] text-slate-500">
 {new Date(rec.created_at).toLocaleDateString('es-AR')}{' '}
 {new Date(rec.created_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
 </td>
 <td className="py-1.5 px-2.5 border-r border-slate-200 whitespace-nowrap text-right font-mono text-[11px] font-semibold text-slate-700">
 <span className="inline-flex items-center gap-1">
 <Clock className="w-3 h-3 text-slate-400" />
 {formatDuration(rec.duracion_segundos)}
 </span>
 </td>
 <td className="py-1.5 px-2.5 whitespace-nowrap text-right">
 <div className="inline-flex items-center gap-1.5">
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
 className="px-2 py-1 rounded bg-[#0D9488] hover:bg-[#0F766E] text-white font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
 title="Continuar grabando sobre esta sesión"
 >
 <Play className="w-2.5 h-2.5 fill-white" /> Continuar
 </button>

 <button
 onClick={() => handleExportPDF(rec)}
 className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-[11px] inline-flex items-center gap-1 cursor-pointer"
 title="Descargar entregable en PDF"
 >
 <Download className="w-3 h-3 text-slate-500" /> PDF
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
 <td colSpan={7} className="p-4 border-t border-slate-200 space-y-3">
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

