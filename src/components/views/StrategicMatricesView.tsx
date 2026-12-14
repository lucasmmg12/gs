import React, { useState } from 'react';
import { 
 ArrowLeft, Printer, ShieldAlert, CheckCircle2, 
 TrendingUp, AlertOctagon, FileText, 
 Activity, Award, Loader2, History
} from 'lucide-react';
import type { FullDiagnosticResults } from '../../lib/diagnosticEngine';
import type { Client } from '../../data/mockData';
import { INITIAL_RISKS } from '../../data/masterPlanData';
import { exportGsOfficialExecutivePdf } from '../../lib/gsExecutivePdfGenerator';
import type { MatrixEvolutionSnapshot } from '../../lib/matricesHistoryStore';
import { MatricesTimeLapseModal } from '../MatricesTimeLapseModal';

interface StrategicMatricesViewProps {
 client: Client;
 results: FullDiagnosticResults;
 diagnosticAnswers?: Record<number, string>;
 matricesHistory?: MatrixEvolutionSnapshot[];
 onBackToQuestions: () => void;
 onOpenMasterPlan?: () => void;
}

type ActiveTab = 'overview' | 'foda_tows' | 'pestel_porter' | 'risks' | 'full_report';

export const StrategicMatricesView: React.FC<StrategicMatricesViewProps> = ({
 client,
 results,
 diagnosticAnswers,
 matricesHistory = [],
 onBackToQuestions,
 onOpenMasterPlan
}) => {
 const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
 const [riskSubTab, setRiskSubTab] = useState<'master_plan_risks' | 'session_risks'>('session_risks');
 const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
 const [pdfError, setPdfError] = useState<string | null>(null);
 const [timeLapseOpen, setTimeLapseOpen] = useState(false);
 const [selectedVersionId, setSelectedVersionId] = useState<string>('live');

 const selectedSnapshot =
 selectedVersionId === 'live'
 ? null
 : matricesHistory.find((s) => s.id === selectedVersionId) || null;

 const displayedFoda = selectedSnapshot ? selectedSnapshot.fodaSnapshot : results.foda;
 const displayedRisks = selectedSnapshot ? selectedSnapshot.risksSnapshot : results.risks;

 const renderVersionHistoryBar = (label: string) => {
 if (matricesHistory.length === 0) return null;
 return (
 <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <div className="flex items-center gap-2">
 <History className="w-3.5 h-3.5 text-[#0D9488]" />
 <span className="text-xs font-bold text-[#17324D]">
 Historial de Versiones — {label} ({matricesHistory.length})
 </span>
 </div>
 <button
 type="button"
 onClick={() => setTimeLapseOpen(true)}
 className="px-2.5 py-1 rounded-lg bg-[#17324D] hover:bg-[#0F2438] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
 >
 <History className="w-3 h-3 text-[#5EEAD4]" />
 Ver Time-Lapse Completo
 </button>
 </div>
 <div className="flex flex-wrap items-center gap-1.5">
 <button
 type="button"
 onClick={() => setSelectedVersionId('live')}
 className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
 selectedVersionId === 'live'
 ? 'bg-[#0D9488] text-white border-[#0D9488]'
 : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
 }`}
 >
 Actual (en vivo)
 </button>
 {[...matricesHistory].reverse().slice(0, 8).map((snap) => (
 <button
 key={snap.id}
 type="button"
 onClick={() => setSelectedVersionId(snap.id)}
 className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
 selectedVersionId === snap.id
 ? 'bg-[#17324D] text-white border-[#17324D]'
 : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
 }`}
 title={`${snap.triggerLabel} · ${new Date(snap.timestamp).toLocaleString('es-AR')}`}
 >
 v{snap.versionNumber} · {new Date(snap.timestamp).toLocaleDateString('es-AR')}
 </button>
 ))}
 </div>
 {selectedSnapshot && (
 <div className="pt-1.5 border-t border-slate-200 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
 <span className="font-bold text-[#17324D]">
 Viendo v{selectedSnapshot.versionNumber} ({selectedSnapshot.triggerLabel}):
 </span>
 {selectedSnapshot.changesSummary.map((ch, i) => (
 <span key={i} className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-medium">
 {ch}
 </span>
 ))}
 </div>
 )}
 </div>
 );
 };

 const handleExportExecutivePdf = async () => {
 if (isGeneratingPdf) return;
 setIsGeneratingPdf(true);
 setPdfError(null);
 try {
 await exportGsOfficialExecutivePdf({
 client: {
 id: client.id,
 name: client.name,
 industry: client.industry,
 client_lead_name: (client as any).client_lead_name || (client as any).contactName,
 logo_url: (client as any).logo_url,
 },
 results,
 diagnosticAnswers,
 });
 } catch (err: any) {
 console.error('[StrategicMatricesView] Error generando Informe Ejecutivo GS:', err);
 setPdfError(err?.message || 'No se pudo generar el Informe Ejecutivo GS. Intentá nuevamente.');
 } finally {
 setIsGeneratingPdf(false);
 }
 };

 return (
 <div className="space-y-5 w-full animate-in fade-in duration-300">
 {/* Barra Compacta de Herramientas */}
 <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white px-5 py-3.5 rounded-2xl border border-slate-200 shadow-2xs">
 <div className="flex items-center gap-3">
 <button
 type="button"
 onClick={onBackToQuestions}
 className="p-2 hover:bg-slate-100 rounded-xl text-slate-600 transition-colors border border-slate-200 cursor-pointer"
 title="Volver al Diagnóstico 360°"
 >
 <ArrowLeft className="w-4 h-4 text-[#0D9488]" />
 </button>
 <div className="flex flex-wrap items-center gap-2.5">
 <h2 className="text-base sm:text-lg font-bold font-display text-[#17324D]">
 Matrices Estratégicas 360°
 </h2>
 <span className="px-2.5 py-0.5 text-[11px] font-bold font-display rounded-full bg-[#17324D] text-white">
 {results.maturityStatus.label}
 </span>
 </div>
 </div>

 <div className="flex flex-wrap items-center gap-2">
 <button
 type="button"
 onClick={() => setTimeLapseOpen(true)}
 className="px-3.5 py-2.5 bg-[#F0FDFA] hover:bg-teal-100/70 border border-teal-300 text-[#0F766E] rounded-xl text-xs font-bold font-display flex items-center gap-2 transition-colors cursor-pointer"
 title="Ver Time-Lapse e historial de evolución de IME, IRE, FODA y Riesgos"
 >
 <History className="w-4 h-4 text-[#0D9488]" />
 Time-Lapse
 {matricesHistory.length > 0 && (
 <span className="px-1.5 py-0.2 rounded-full bg-[#0D9488] text-white text-[10px] font-bold">
 {matricesHistory.length}
 </span>
 )}
 </button>
 <button
 type="button"
 onClick={handleExportExecutivePdf}
 disabled={isGeneratingPdf}
 className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-60 disabled:cursor-wait text-[#17324D] rounded-xl text-xs font-bold font-display flex items-center gap-2 shadow-2xs transition-colors cursor-pointer"
 title="Genera el Informe Ejecutivo Oficial de Diagnóstico Estratégico GS (PDF A4) con las transcripciones y respuestas del diagnóstico"
 >
 {isGeneratingPdf ? (
 <Loader2 className="w-4 h-4 text-[#0D9488] animate-spin" />
 ) : (
 <Printer className="w-4 h-4 text-[#0D9488]" />
 )}
 {isGeneratingPdf ? 'Generando Informe GS...' : 'Imprimir Informe'}
 </button>
 <button
 type="button"
 onClick={() => setActiveTab('full_report')}
 className="px-5 py-2.5 bg-[#0D9488] hover:bg-[#0F766E] text-white rounded-xl text-xs font-bold font-display flex items-center gap-2 shadow-crimson transition-all hover:scale-105"
 >
 <FileText className="w-4 h-4" />
 Ver Informe Completo
 </button>
 </div>
 </div>
 {pdfError && (
 <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-center justify-between">
 <span>{pdfError}</span>
 <button type="button" onClick={() => setPdfError(null)} className="text-red-500 hover:text-red-700 font-bold ml-4">Cerrar</button>
 </div>
 )}

 {/* Navegación por Pestañas */}
 <div className="flex items-center gap-2 border-b-2 border-zinc-200 pb-2 overflow-x-auto text-xs font-bold font-display ">
 <button
 onClick={() => setActiveTab('overview')}
 className={`px-4 py-2.5 rounded-xl transition-all whitespace-nowrap ${
 activeTab === 'overview'
 ? 'bg-[#17324D] text-white shadow-md border border-zinc-900'
 : 'text-zinc-600 hover:bg-zinc-100'
 }`}
 >
 1. Cuadro IME, IRE y Pentágono
 </button>

 <button
 onClick={() => setActiveTab('foda_tows')}
 className={`px-4 py-2.5 rounded-xl transition-all whitespace-nowrap ${
 activeTab === 'foda_tows'
 ? 'bg-[#17324D] text-white shadow-md border border-zinc-900'
 : 'text-zinc-600 hover:bg-zinc-100'
 }`}
 >
 2. Matriz FODA y TOWS
 </button>

 <button
 onClick={() => setActiveTab('pestel_porter')}
 className={`px-4 py-2.5 rounded-xl transition-all whitespace-nowrap ${
 activeTab === 'pestel_porter'
 ? 'bg-[#17324D] text-white shadow-md border border-zinc-900'
 : 'text-zinc-600 hover:bg-zinc-100'
 }`}
 >
 3. PESTEL y 5 Fuerzas de Porter
 </button>

 <button
 onClick={() => setActiveTab('risks')}
 className={`px-4 py-2.5 rounded-xl transition-all whitespace-nowrap ${
 activeTab === 'risks'
 ? 'bg-[#17324D] text-white shadow-md border border-zinc-900'
 : 'text-zinc-600 hover:bg-zinc-100'
 }`}
 >
 4. Matriz de Riesgo ({results.risks.length})
 </button>

 <button
 onClick={() => setActiveTab('full_report')}
 className={`px-4 py-2.5 rounded-xl transition-all whitespace-nowrap ${
 activeTab === 'full_report'
 ? 'bg-[#0D9488] text-white shadow-crimson border border-[#0D9488]'
 : 'text-[#0F766E] hover:bg-[#F0FDFA]'
 }`}
 >
 5. Informe Completo
 </button>
 </div>

 {/* CONTENIDO DE PESTAÑAS */}

 {/* PESTAÑA 1: OVERVIEW IME, IRE Y PENTÁGONO */}
 {activeTab === 'overview' && (
 <div className="space-y-6">
 {/* Tarjetas Superiores de Indicadores Principales */}
 <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs">
 <span className="font-display text-xs font-bold text-zinc-500 block">IME Global</span>
 <div className="flex items-baseline gap-2 mt-2">
 <span className="font-display text-4xl font-bold text-zinc-950">{results.globalIme}%</span>
 <span className="font-display text-sm font-bold text-[#0D9488]">({results.globalIme10} / 10)</span>
 </div>
 <p className="text-[11px] text-zinc-400 mt-1 font-medium">
 Índice de Madurez Empresarial (Meta: 7.5 - 8.0)
 </p>
 </div>

 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs">
 <span className="font-display text-xs font-bold text-[#0D9488] block">IRE Global</span>
 <div className="flex items-baseline gap-2 mt-2">
 <span className="font-display text-4xl font-bold text-[#0D9488]">{results.globalIre}%</span>
 <span className="font-display text-xs font-bold text-zinc-400 ">Riesgo</span>
 </div>
 <p className="text-[11px] text-zinc-400 mt-1 font-medium">
 Índice de Riesgo Empresario (Inverso)
 </p>
 </div>

 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs">
 <span className="font-display text-xs font-bold text-zinc-500 block">Riesgos Críticos</span>
 <div className="flex items-baseline gap-2 mt-2">
 <span className="font-display text-4xl font-bold text-zinc-950">
 {results.risks.filter(r => r.severityLevel === 'Extremo' || r.severityLevel === 'Alto').length}
 </span>
 <span className="text-xs font-medium text-zinc-500">de {results.risks.length} detectados</span>
 </div>
 <p className="text-[11px] text-zinc-400 mt-1 font-medium">
 Exigen mitigación en el Master Plan
 </p>
 </div>

 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs">
 <span className="font-display text-xs font-bold text-zinc-500 block">Preguntas Evaluadas</span>
 <div className="flex items-baseline gap-2 mt-2">
 <span className="font-display text-4xl font-bold text-zinc-950">{results.totalAnswered}</span>
 <span className="font-display text-xs font-bold text-zinc-500">/ {results.totalQuestions}</span>
 </div>
 <p className="text-[11px] text-zinc-400 mt-1 font-medium">
 Avance total acumulado: {results.progressPercentage}%
 </p>
 </div>
 </div>

 {/* Grilla: Pentágono del Orden y Cuadro Eje por Eje */}
 <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
 {/* Pentágono del Orden (Escala 1 a 10) */}
 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs lg:col-span-1 space-y-4">
 <div className="flex items-center justify-between border-b-2 border-zinc-100 pb-3">
 <h3 className="font-display text-base font-bold text-zinc-950 flex items-center gap-2">
 <Award className="w-4 h-4 text-[#0D9488]" />
 Pentágono del Orden (1 a 10)
 </h3>
 <span className="font-display text-[10px] font-bold bg-[#17324D] text-[#5EEAD4] px-2.5 py-0.5 rounded ">
 Trimestral
 </span>
 </div>

 <p className="text-xs text-zinc-600 leading-relaxed font-medium">
 Mapeo de madurez en los 5 ejes estratégicos de la tutoría. Al alcanzar un puntaje de 7.5 a 8.0, la empresa alcanza la autonomía operativa.
 </p>

 <div className="space-y-3.5 pt-2">
 {[
 { label: 'Directorio y Gobernanza', score: results.pentagon.directorio },
 { label: 'Talento y Estructura', score: results.pentagon.talento },
 { label: 'Finanzas y Rentabilidad', score: results.pentagon.finanzas },
 { label: 'Procesos y Calidad', score: results.pentagon.procesos },
 { label: 'Comercial y Clientes', score: results.pentagon.comercial }
 ].map(axis => (
 <div key={axis.label} className="space-y-1">
 <div className="flex justify-between text-xs font-bold">
 <span className="text-zinc-800 font-display ">{axis.label}</span>
 <span className="font-display text-zinc-950 text-sm">{axis.score} / 10</span>
 </div>
 <div className="w-full bg-zinc-100 h-2.5 rounded-full overflow-hidden border border-zinc-200">
 <div
 className="bg-[#0D9488] h-full rounded-full transition-all duration-500 shadow-[0_0_8px_rgba(13,148,136,0.35)]"
 style={{ width: `${(axis.score / 10) * 100}%` }}
 />
 </div>
 </div>
 ))}
 </div>

 <div className="bg-[#17324D] p-4 rounded-xl border border-zinc-800 text-xs text-zinc-200 mt-4">
 <strong className="font-display text-sm font-bold text-[#5EEAD4] block">
 Promedio Actual: {results.pentagon.promedioGeneral} / 10
 </strong>
 <p className="text-[11px] text-zinc-400 mt-1 font-medium">
 La remedición formal del Pentágono se realiza cada 3 meses para monitorear el impacto de la tutoría.
 </p>
 </div>
 </div>

 {/* Cuadro de Indicadores IME / IRE por las 10 Áreas */}
 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs lg:col-span-2 space-y-4">
 <div className="flex items-center justify-between border-b-2 border-zinc-100 pb-3">
 <h3 className="font-display text-base font-bold text-zinc-950 flex items-center gap-2">
 <Activity className="w-4 h-4 text-[#0D9488]" />
 Cuadro de Madurez y Riesgo por Área (10 Ejes)
 </h3>
 </div>

 <div className="overflow-x-auto">
 <table className="w-full text-xs text-left">
 <thead className="bg-[#17324D] text-white font-display text-[11px]">
 <tr>
 <th className="py-3 px-3">Eje Temático</th>
 <th className="py-3 px-3">Pentágono</th>
 <th className="py-3 px-3 text-center">Respondidas</th>
 <th className="py-3 px-3 text-center">IME (0-100%)</th>
 <th className="py-3 px-3 text-center">Escala (1-10)</th>
 <th className="py-3 px-3 text-center">IRE (Riesgo)</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-zinc-200">
 {results.areaScores.map(area => (
 <tr key={area.areaId} className="hover:bg-zinc-50">
 <td className="py-3 px-3 font-bold text-zinc-900">
 {area.areaNumber}. {area.areaName}
 </td>
 <td className="py-3 px-3 text-zinc-600 font-medium">
 <span className="px-2 py-0.5 bg-zinc-100 rounded text-[10px] font-bold font-display ">
 {area.pentagonAxis}
 </span>
 </td>
 <td className="py-3 px-3 text-center font-mono font-bold text-zinc-700">
 {area.answeredCount} / {area.totalQuestions}
 </td>
 <td className="py-3 px-3 text-center">
 <span className="font-bold font-display text-zinc-900 bg-zinc-100 px-2.5 py-0.5 rounded border border-zinc-200">
 {area.imeScore}%
 </span>
 </td>
 <td className="py-3 px-3 text-center font-bold font-display text-zinc-900">
 {area.imeScale10}
 </td>
 <td className="py-3 px-3 text-center">
 <span className={`font-bold font-display px-2.5 py-0.5 rounded ${
 area.ireScore >= 60 
 ? 'text-[#0F766E] bg-[#F0FDFA] border border-teal-200/80' 
 : area.ireScore >= 40 
 ? 'text-amber-700 bg-amber-50 border border-amber-200' 
 : 'text-emerald-700 bg-emerald-50 border border-emerald-200'
 }`}>
 {area.ireScore}%
 </span>
 </td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 </div>
 </div>
 </div>
 )}

 {/* PESTAÑA 2: FODA Y MATRIZ TOWS */}
 {activeTab === 'foda_tows' && (
 <div className="space-y-6">
 {/* Matriz FODA */}
 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4">
 <div>
 <h3 className="font-display text-lg font-bold text-zinc-950 ">
 Matriz FODA Automática
 </h3>
 <p className="text-xs text-zinc-500 font-medium">
 Actualizada automáticamente desde el Diagnóstico 360° y el avance del Master Plan.
 </p>
 </div>

 {renderVersionHistoryBar('Matriz FODA')}

 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 {/* Fortalezas */}
 <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
 <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
 <h4 className="font-display text-xs font-bold text-zinc-950 flex items-center gap-2">
 <CheckCircle2 className="w-4 h-4 text-emerald-600" />
 Fortalezas ({displayedFoda.fortalezas.length})
 </h4>
 <span className="text-[10px] bg-zinc-100 text-zinc-700 font-bold px-2 py-0.5 rounded ">Interno</span>
 </div>
 <ul className="space-y-2 text-xs text-zinc-800">
 {displayedFoda.fortalezas.length === 0 ? (
 <li className="text-zinc-400 italic">No se han registrado fortalezas aún.</li>
 ) : (
 displayedFoda.fortalezas.map((f, i) => (
 <li key={i} className="flex items-start gap-2 font-medium">
 <span className="font-bold text-[#0D9488]">•</span>
 <span>{f.text} <strong className="text-[10px] text-zinc-500">({f.questionCode})</strong></span>
 </li>
 ))
 )}
 </ul>
 </div>

 {/* Oportunidades */}
 <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
 <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
 <h4 className="font-display text-xs font-bold text-zinc-950 flex items-center gap-2">
 <TrendingUp className="w-4 h-4 text-[#0D9488]" />
 Oportunidades ({displayedFoda.oportunidades.length})
 </h4>
 <span className="text-[10px] bg-[#F0FDFA] text-[#0F766E] font-bold px-2 py-0.5 rounded ">Externo</span>
 </div>
 <ul className="space-y-2 text-xs text-zinc-800">
 {displayedFoda.oportunidades.length === 0 ? (
 <li className="text-zinc-400 italic">No se han detectado oportunidades externas.</li>
 ) : (
 displayedFoda.oportunidades.map((o, i) => (
 <li key={i} className="flex items-start gap-2 font-medium">
 <span className="font-bold text-[#0D9488]">•</span>
 <span>{o.text} <strong className="text-[10px] text-zinc-500">({o.questionCode})</strong></span>
 </li>
 ))
 )}
 </ul>
 </div>

 {/* Debilidades */}
 <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
 <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
 <h4 className="font-display text-xs font-bold text-zinc-950 flex items-center gap-2">
 <AlertOctagon className="w-4 h-4 text-amber-600" />
 Debilidades ({displayedFoda.debilidades.length})
 </h4>
 <span className="text-[10px] bg-amber-50 text-amber-800 font-bold px-2 py-0.5 rounded ">Interno</span>
 </div>
 <ul className="space-y-2 text-xs text-zinc-800">
 {displayedFoda.debilidades.length === 0 ? (
 <li className="text-zinc-400 italic">No se han registrado debilidades internas.</li>
 ) : (
 displayedFoda.debilidades.map((d, i) => (
 <li key={i} className="flex items-start gap-2 font-medium">
 <span className="font-bold text-amber-600">•</span>
 <span>{d.text} <strong className="text-[10px] text-zinc-500">({d.questionCode})</strong></span>
 </li>
 ))
 )}
 </ul>
 </div>

 {/* Amenazas */}
 <div className="bg-white border border-rose-200 rounded-xl p-5 space-y-3">
 <div className="flex items-center justify-between border-b border-red-100 pb-2">
 <h4 className="font-display text-xs font-bold text-[#0F766E] flex items-center gap-2">
 <ShieldAlert className="w-4 h-4 text-[#0D9488]" />
 Amenazas ({displayedFoda.amenazas.length})
 </h4>
 <span className="text-[10px] bg-[#EDF3F8] text-[#17324D] font-bold px-2 py-0.5 rounded ">Riesgo</span>
 </div>
 <ul className="space-y-2 text-xs text-zinc-800">
 {displayedFoda.amenazas.length === 0 ? (
 <li className="text-zinc-400 italic">No se han registrado amenazas de entorno.</li>
 ) : (
 displayedFoda.amenazas.map((a, i) => (
 <li key={i} className="flex items-start gap-2 font-medium">
 <span className="font-bold text-[#0D9488]">•</span>
 <span>{a.text} <strong className="text-[10px] text-[#0F766E]">({a.questionCode})</strong></span>
 </li>
 ))
 )}
 </ul>
 </div>
 </div>
 </div>

 {/* Matriz TOWS (Cruces Estratégicos) */}
 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4">
 <div>
 <h3 className="font-display text-lg font-bold text-zinc-950 ">
 Matriz TOWS (Cruce de Estrategias)
 </h3>
 <p className="text-xs text-zinc-500 font-medium">
 Líneas de acción cruzando fortalezas y debilidades contra oportunidades y amenazas del entorno.
 </p>
 </div>

 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 {results.tows.map((t, idx) => (
 <div key={idx} className="p-5 rounded-xl border-2 border-zinc-200 bg-zinc-50/70 space-y-2">
 <div className="flex items-center justify-between">
 <span className="px-2.5 py-0.5 bg-[#17324D] text-white text-[10px] font-bold font-display rounded">
 Estrategia {t.type}
 </span>
 </div>
 <h4 className="font-display text-sm font-bold text-zinc-950 ">{t.title}</h4>
 <p className="text-xs text-zinc-600 font-medium">{t.description}</p>
 <div className="pt-2 border-t border-zinc-200">
 <span className="font-display text-[10px] font-bold text-zinc-500 block mb-1">
 Factores de Apoyo FODA:
 </span>
 <ul className="space-y-0.5 text-[11px] text-zinc-600 font-medium">
 {t.sourceFODA.map((sf, sidx) => (
 <li key={sidx} className="truncate">• {sf}</li>
 ))}
 </ul>
 </div>
 </div>
 ))}
 </div>
 </div>
 </div>
 )}

 {/* PESTAÑA 3: PESTEL Y PORTER */}
 {activeTab === 'pestel_porter' && (
 <div className="space-y-6">
 {/* PESTEL */}
 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4">
 <div>
 <h3 className="font-display text-lg font-bold text-zinc-950 ">
 Análisis PESTEL
 </h3>
 <p className="text-xs text-zinc-500 font-medium">
 Factores del macroentorno (Político, Económico, Social, Tecnológico, Ecológico, Legal).
 </p>
 </div>

 <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
 {[
 { key: 'politico', name: 'Político' },
 { key: 'economico', name: 'Económico' },
 { key: 'social', name: 'Social' },
 { key: 'tecnologico', name: 'Tecnológico' },
 { key: 'ecologico', name: 'Ecológico' },
 { key: 'legal', name: 'Legal y Normativo' }
 ].map(cat => {
 const items = results.pestel[cat.key] || [];
 return (
 <div key={cat.key} className="p-5 rounded-xl border-2 border-zinc-200 bg-white space-y-2">
 <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
 <span className="font-display text-xs font-bold text-zinc-950 ">
 {cat.name}
 </span>
 <span className="text-[10px] text-zinc-400 font-mono font-bold">({items.length})</span>
 </div>

 {items.length === 0 ? (
 <p className="text-xs text-zinc-400 italic">Sin impactos específicos detectados.</p>
 ) : (
 <ul className="space-y-1.5 text-xs text-zinc-700 font-medium">
 {items.map((it, i) => (
 <li key={i} className="flex items-start gap-1.5">
 <span className="text-[#0D9488] font-bold">•</span>
 <span>{it.impactText}</span>
 </li>
 ))}
 </ul>
 )}
 </div>
 );
 })}
 </div>
 </div>

 {/* 5 Fuerzas de Porter */}
 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-4">
 <div>
 <h3 className="font-display text-lg font-bold text-zinc-950 ">
 Las 5 Fuerzas de Porter
 </h3>
 <p className="text-xs text-zinc-500 font-medium">
 Evaluación del nivel de competencia y presión estructural de la industria.
 </p>
 </div>

 <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
 {results.porter.map((p, idx) => (
 <div key={idx} className="p-5 rounded-xl border-2 border-zinc-200 bg-zinc-50/60 space-y-2">
 <div className="flex items-center justify-between">
 <span className={`text-[10px] font-bold font-display px-2.5 py-0.5 rounded ${
 p.intensity === 'Alta' 
 ? 'bg-[#0D9488] text-white' 
 : p.intensity === 'Media' 
 ? 'bg-zinc-800 text-white' 
 : 'bg-zinc-200 text-zinc-800'
 }`}>
 Presión {p.intensity}
 </span>
 </div>
 <h4 className="font-display text-xs font-bold text-zinc-950 ">{p.name}</h4>
 <p className="text-xs text-zinc-600 font-medium">{p.description}</p>
 <div className="pt-2 border-t border-zinc-200">
 {p.factors.map((f, fidx) => (
 <p key={fidx} className="text-[11px] text-zinc-500 italic">• {f}</p>
 ))}
 </div>
 </div>
 ))}
 </div>
 </div>
 </div>
 )}

 {/* PESTAÑA 4: MATRIZ DE RIESGO */}
 {activeTab === 'risks' && (
 <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-2xs space-y-5">
 {renderVersionHistoryBar('Matriz de Riesgos')}
 <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b-2 border-zinc-100 pb-4 gap-3">
 <div>
 <h3 className="font-display text-lg font-bold text-zinc-950 ">
 Matriz de Riesgo Organizacional (IRE)
 </h3>
 <p className="text-xs text-zinc-500 font-medium">
 Gestión de riesgos organizacionales, cálculo dual (Inherente vs Residual) y alertas tempranas.
 </p>
 </div>
 <div className="flex items-center gap-3">
 <div className="flex items-center gap-1 bg-zinc-100 p-1 rounded-xl font-display text-xs font-bold ">
 <button
 type="button"
 onClick={() => setRiskSubTab('master_plan_risks')}
 className={`px-3 py-1.5 rounded-lg transition-all ${
 riskSubTab === 'master_plan_risks' ? 'bg-[#17324D] text-white shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
 }`}
 >
 Matriz MPE (27 Riesgos)
 </button>
 <button
 type="button"
 onClick={() => setRiskSubTab('session_risks')}
 className={`px-3 py-1.5 rounded-lg transition-all ${
 riskSubTab === 'session_risks' ? 'bg-[#17324D] text-white shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
 }`}
 >
 Detectados en Sesión ({results.risks.length})
 </button>
 </div>
 <div className="text-right pl-3 border-l border-zinc-200">
 <span className="font-display text-[10px] text-zinc-400 block font-bold ">IRE Global</span>
 <span className="font-display text-2xl font-bold text-[#0D9488]">{results.globalIre}%</span>
 </div>
 </div>
 </div>

 {/* Subpestaña 1: 27 Riesgos del Master Plan (Excel Oficial) */}
 {riskSubTab === 'master_plan_risks' ? (
 <div className="space-y-4">
 <div className="flex items-center justify-between text-xs text-zinc-600 bg-zinc-50 p-3 rounded-xl border border-zinc-200 font-medium">
 <span>
 Registro de <strong>27 Riesgos Organizacionales</strong> vinculados a las iniciativas de mitigación del Master Plan.
 </span>
 <div className="flex items-center gap-2 text-[10px] font-display font-bold ">
 <span className="px-2 py-0.5 rounded bg-[#0D9488] text-white">Extremo (15-25)</span>
 <span className="px-2 py-0.5 rounded bg-amber-500 text-white">Alto (10-14)</span>
 <span className="px-2 py-0.5 rounded bg-zinc-700 text-white">Medio (5-9)</span>
 </div>
 </div>

 <div className="overflow-x-auto">
 <table className="w-full text-xs text-left">
 <thead className="bg-[#17324D] text-white font-display text-[11px]">
 <tr>
 <th className="py-3 px-3">Código</th>
 <th className="py-3 px-3">Categoría</th>
 <th className="py-3 px-3">Riesgo / Causa</th>
 <th className="py-3 px-3 text-center">Inh. (P×I)</th>
 <th className="py-3 px-3">Estrategia y Mitigación MPE</th>
 <th className="py-3 px-3">Responsable</th>
 <th className="py-3 px-3 text-center">Res. (P×I)</th>
 <th className="py-3 px-3">Alerta Temprana</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-zinc-200">
 {INITIAL_RISKS.map(r => (
 <tr key={r.id} className="hover:bg-zinc-50">
 <td className="py-2.5 px-3 font-mono font-bold text-[#0D9488]">{r.code}</td>
 <td className="py-2.5 px-3 font-bold text-zinc-900 whitespace-nowrap">{r.category}</td>
 <td className="py-2.5 px-3 max-w-xs font-medium text-zinc-800">
 <span className="font-bold text-zinc-950 block">{r.riskName}</span>
 <span className="text-[11px] text-zinc-500">{r.cause}</span>
 </td>
 <td className="py-2.5 px-3 text-center">
 <span className={`px-2 py-0.5 rounded font-display text-[10px] font-bold ${
 r.levelInherent >= 16
 ? 'bg-[#0D9488] text-white'
 : r.levelInherent >= 10
 ? 'bg-amber-500 text-white'
 : 'bg-zinc-800 text-white'
 }`}>
 {r.levelInherent} ({r.probInherent}×{r.impInherent})
 </span>
 </td>
 <td className="py-2.5 px-3 max-w-xs text-zinc-700 font-medium text-[11px]">
 <span className="font-bold text-zinc-900 block font-display ">{r.strategy}</span>
 {r.mitigationActions}
 </td>
 <td className="py-2.5 px-3 text-zinc-700 font-semibold whitespace-nowrap">{r.responsibleRole}</td>
 <td className="py-2.5 px-3 text-center">
 <span className="px-2 py-0.5 rounded font-display text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
 {r.levelResidual} ({r.probResidual}×{r.impResidual})
 </span>
 </td>
 <td className="py-2.5 px-3 text-zinc-500 italic text-[11px] font-medium max-w-xs">{r.earlyWarningKpi}</td>
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 </div>
 ) : (
 /* Subpestaña 2: Riesgos Detectados en Sesión Actual */
 <div className="overflow-x-auto">
 <table className="w-full text-xs text-left">
 <thead className="bg-[#17324D] text-white font-display text-[11px]">
 <tr>
 <th className="py-3 px-3">Código</th>
 <th className="py-3 px-3">Categoría</th>
 <th className="py-3 px-3">Descripción del Riesgo</th>
 <th className="py-3 px-3 text-center">Probabilidad</th>
 <th className="py-3 px-3 text-center">Impacto</th>
 <th className="py-3 px-3 text-center">Severidad</th>
 <th className="py-3 px-3">Acción Sugerida Master Plan</th>
 </tr>
 </thead>
 <tbody className="divide-y divide-zinc-200">
 {displayedRisks.length === 0 ? (
 <tr>
 <td colSpan={7} className="py-4 text-center text-zinc-400 italic">
 No se han detectado riesgos mayores con las respuestas actuales.
 </td>
 </tr>
 ) : (
 displayedRisks.map(r => (
 <tr key={r.id} className="hover:bg-zinc-50">
 <td className="py-3 px-3 font-mono font-bold text-[#0D9488]">{r.code}</td>
 <td className="py-3 px-3 font-bold text-zinc-900">{r.category}</td>
 <td className="py-3 px-3 text-zinc-700 max-w-xs font-medium">{r.description}</td>
 <td className="py-3 px-3 text-center font-semibold text-zinc-800">{r.probability}</td>
 <td className="py-3 px-3 text-center font-semibold text-zinc-800">{r.impact}</td>
 <td className="py-3 px-3 text-center">
 <span className={`px-2.5 py-0.5 rounded font-display text-[10px] font-bold ${
 r.severityLevel === 'Extremo' 
 ? 'bg-[#0D9488] text-white' 
 : r.severityLevel === 'Alto' 
 ? 'bg-[#17324D] text-[#5EEAD4] border border-red-700' 
 : 'bg-zinc-100 text-zinc-800'
 }`}>
 {r.severityLevel} ({r.severityScore})
 </span>
 </td>
 <td className="py-3 px-3 text-zinc-600 italic text-[11px] font-medium">
 <div className="flex items-center justify-between gap-2">
 <span>{r.suggestedAction}</span>
 {onOpenMasterPlan && (
 <button
 type="button"
 onClick={onOpenMasterPlan}
 className="shrink-0 not-italic px-2 py-1 rounded-md bg-[#F0FDFA] hover:bg-teal-100 text-[#0F766E] border border-teal-200 text-[10px] font-bold transition-colors cursor-pointer"
 title="Abrir Master Plan para gestionar esta acción de mitigación"
 >
 Master Plan →
 </button>
 )}
 </div>
 </td>
 </tr>
 ))
 )}
 </tbody>
 </table>
 </div>
 )}
 </div>
 )}

 {/* PESTAÑA 5: INFORME DE DIAGNÓSTICO COMPLETO */}
 {activeTab === 'full_report' && (
 <div className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-2xs space-y-8 w-full font-sans">
 {/* Encabezado Formal del Informe */}
 <div className="border-b-4 border-zinc-950 pb-6 flex items-start justify-between gap-4">
 <div className="flex items-center gap-4">
 {(client as any).logo_url && (
 <img
 src={(client as any).logo_url}
 alt={client.name}
 className="h-16 max-w-[140px] object-contain shrink-0"
 />
 )}
 <div>
 <span className="font-display text-xs font-bold text-[#0D9488] block">
 Consultora GS — Metodología de Tutoría
 </span>
 <h1 className="font-display text-3xl font-bold text-zinc-950 mt-1 ">
 Informe Oficial de Diagnóstico Integral 360°
 </h1>
 <p className="text-xs text-zinc-500 mt-1 font-medium">
 Empresa: <strong className="text-zinc-950 font-bold ">{client.name}</strong> • Industria: {client.industry} • Fecha: {new Date().toLocaleDateString('es-AR')}
 </p>
 </div>
 </div>
 <div className="text-right flex flex-col items-end gap-2">
 <div>
 <span className="font-display text-xs font-bold text-zinc-400 block ">Dictamen Oficial</span>
 <span className="inline-block px-3 py-1 rounded-lg text-xs font-bold font-display mt-1 bg-[#17324D] text-white border border-zinc-700">
 {results.maturityStatus.label}
 </span>
 </div>
 <button
 type="button"
 onClick={handleExportExecutivePdf}
 disabled={isGeneratingPdf}
 className="px-4 py-2 bg-[#7A1C24] hover:bg-[#5E141B] disabled:opacity-60 text-white rounded-xl text-xs font-bold font-display flex items-center gap-2 shadow-xs transition-colors"
 >
 {isGeneratingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
 {isGeneratingPdf ? 'Generando PDF Oficial GS...' : 'Exportar Informe Ejecutivo GS (PDF)'}
 </button>
 </div>
 </div>

 {/* Resumen Ejecutivo */}
 <section className="space-y-3">
 <h2 className="font-display text-lg font-bold text-zinc-950 border-b-2 border-zinc-200 pb-1">
 1. Resumen Ejecutivo
 </h2>
 <p className="text-xs text-zinc-700 leading-relaxed font-medium">
 El presente informe sintetiza el estado real de profesionalización y ordenamiento de <strong>{client.name}</strong> tras el ciclo de evaluación diagnóstica. Se relevaron las 10 áreas funcionales bajo la metodología del Pentágono del Orden.
 </p>
 <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-[#17324D] text-white p-5 rounded-xl border border-zinc-800 text-center">
 <div>
 <span className="font-display text-[10px] text-zinc-400 font-bold block">Madurez (IME)</span>
 <span className="font-display text-2xl font-bold text-white">{results.globalIme}%</span>
 </div>
 <div>
 <span className="font-display text-[10px] text-zinc-400 font-bold block">Escala Pentágono</span>
 <span className="font-display text-2xl font-bold text-white">{results.globalIme10} / 10</span>
 </div>
 <div>
 <span className="font-display text-[10px] text-[#5EEAD4] font-bold block">Riesgo (IRE)</span>
 <span className="font-display text-2xl font-bold text-[#14B8A6]">{results.globalIre}%</span>
 </div>
 <div>
 <span className="font-display text-[10px] text-zinc-400 font-bold block">Riesgos Críticos</span>
 <span className="font-display text-2xl font-bold text-white">
 {results.risks.filter(r => r.severityLevel === 'Extremo' || r.severityLevel === 'Alto').length}
 </span>
 </div>
 </div>
 </section>

 {/* Análisis de los 5 Ejes del Pentágono */}
 <section className="space-y-3">
 <h2 className="font-display text-lg font-bold text-zinc-950 border-b-2 border-zinc-200 pb-1">
 2. Diagnóstico por Ejes del Pentágono del Orden
 </h2>
 <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
 {[
 { name: 'Directorio y Gobernanza', score: results.pentagon.directorio, desc: 'Toma de decisiones, protocolo de socios y rol del dueño.' },
 { name: 'Talento y Estructura', score: results.pentagon.talento, desc: 'Organigrama funcional, mandos medios y descripciones de puesto.' },
 { name: 'Finanzas y Rentabilidad', score: results.pentagon.finanzas, desc: 'Flujo de caja, costos fijos y punto de equilibrio.' },
 { name: 'Procesos y Calidad ISO', score: results.pentagon.procesos, desc: 'Estandarización, manuales, checklists y abastecimiento.' },
 { name: 'Comercial y Clientes', score: results.pentagon.comercial, desc: 'Funnel comercial, propuesta de valor y concentración de cartera.' }
 ].map(ax => (
 <div key={ax.name} className="p-4 rounded-xl border-2 border-zinc-200 bg-white space-y-1">
 <div className="flex justify-between items-center">
 <span className="font-display font-bold text-zinc-950 text-xs">{ax.name}</span>
 <span className="font-display text-xs font-bold text-[#0D9488]">{ax.score} / 10</span>
 </div>
 <p className="text-[11px] text-zinc-500 font-medium">{ax.desc}</p>
 </div>
 ))}
 </div>
 </section>

 {/* Recomendaciones Clave para el Master Plan */}
 <section className="space-y-3">
 <h2 className="font-display text-lg font-bold text-zinc-950 border-b-2 border-zinc-200 pb-1">
 3. Próximos Pasos: Paso al Master Plan Estratégico
 </h2>
 <p className="text-xs text-zinc-700 leading-relaxed font-medium">
 Las brechas detectadas habilitan de forma directa el inicio de la siguiente etapa del ciclo de tutoría: la construcción del <strong>Master Plan Estratégico</strong> sobre los 5 ejes, asignando iniciativas, responsables y plazos con seguimiento trimestral.
 </p>
 </section>
 </div>
 )}

 <MatricesTimeLapseModal
 isOpen={timeLapseOpen}
 onClose={() => setTimeLapseOpen(false)}
 clientName={client.name}
 history={matricesHistory}
 />
 </div>
 );
};
