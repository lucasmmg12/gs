import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Sparkles,
  Loader2,
  PlusCircle,
  Pencil,
  Trash2,
  Check,
  RotateCcw,
  SlidersHorizontal,
  AlertCircle,
} from 'lucide-react';
import { DIAGNOSTIC_AREAS, type DiagnosticArea } from '../data/diagnosticQuestions';
import {
  countActiveCustomizations,
  EMPTY_QUESTION_CUSTOMIZATION,
  getNextAddedQuestionId,
  requestIndustryQuestionSuggestions,
  type DiagnosticQuestionCustomization,
  type IndustryAdaptationSuggestion,
} from '../lib/diagnosticQuestionCustomizations';

interface IndustryQuestionAdapterModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientId: string;
  clientName: string;
  industry: string;
  effectiveAreas: DiagnosticArea[];
  customizations: DiagnosticQuestionCustomization;
  onUpdateCustomizations: (next: DiagnosticQuestionCustomization) => void;
}

const INDUSTRY_PRESET_PROMPTS: { label: string; prompt: string }[] = [
  {
    label: 'Salud / Clínicas',
    prompt:
      'Adaptar el cuestionario para una clínica/sanatorio privado: reemplazar referencias a obras/construcción por prestaciones médicas, auditoría de historias clínicas, facturación a obras sociales/prepagas, habilitaciones sanitarias, bioseguridad y gestión de guardias/turnos.',
  },
  {
    label: 'Arquitectura / Constructora',
    prompt:
      'Enfocar las preguntas en estudios de arquitectura y constructoras: gestión de obra, subcontratistas, redeterminación de costos por inflación, certificaciones de avance, BIM/Revit, seguridad e higiene en obra y licitaciones mineras/privadas.',
  },
  {
    label: 'Agroindustria / Bodegas',
    prompt:
      'Adaptar a una PyME agroindustrial/vitivinícola: estacionalidad de cosecha y capital de trabajo, trazabilidad de lotes, calidad SENASA/INV, stock de insumos agrícolas, exportación/tipo de cambio y mantenimiento de planta.',
  },
  {
    label: 'Minería / Serv. Industriales',
    prompt:
      'Adaptar a un proveedor de servicios industriales/mineros: homologación de proveedores ante operadoras, estándares HSEQ, certificaciones ISO, mantenimiento de flota/equipos, contratos de largo plazo y cumplimiento laboral tercerizado.',
  },
  {
    label: 'Software / Servicios B2B',
    prompt:
      'Adaptar a una empresa de tecnología y servicios B2B: quitar preguntas de obra física o stock de materiales, y agregar foco en ingresos recurrentes (MRR/ARR), churn, SLA de soporte, propiedad intelectual, ciberseguridad y escalabilidad de delivery.',
  },
];

export const IndustryQuestionAdapterModal: React.FC<IndustryQuestionAdapterModalProps> = ({
  isOpen,
  onClose,
  clientId,
  clientName,
  industry,
  effectiveAreas,
  customizations,
  onUpdateCustomizations,
}) => {
  const [activeView, setActiveView] = useState<'prompt' | 'active'>('prompt');
  const [promptText, setPromptText] = useState<string>(
    customizations.lastPrompt ||
      `Analizá las 103 preguntas estándar para "${clientName}" (industria: ${industry || 'PyME'}). Sugerí modificar las preguntas que usan terminología de otros rubros, quitar las que no aplican y agregar preguntas críticas específicas de este sector.`
  );
  const [loading, setLoading] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [loading]);
  const [aiSummary, setAiSummary] = useState<string>('');
  const [aiModelUsed, setAiModelUsed] = useState<string>('');
  const [suggestions, setSuggestions] = useState<IndustryAdaptationSuggestion[]>([]);
  const [appliedUids, setAppliedUids] = useState<Set<string>>(new Set());
  const [dismissedUids, setDismissedUids] = useState<Set<string>>(new Set());

  const baseQuestionLookup = useMemo(() => {
    const map = new Map<number, { code: string; title: string; areaName: string; areaId: string }>();
    DIAGNOSTIC_AREAS.forEach((a) => {
      a.questions.forEach((q) => {
        map.set(q.id, { code: q.code, title: q.title, areaName: `${a.number}. ${a.name}`, areaId: a.id });
      });
    });
    return map;
  }, []);

  const areaNameLookup = useMemo(() => {
    const map = new Map<string, string>();
    DIAGNOSTIC_AREAS.forEach((a) => map.set(a.id, `${a.number}. ${a.name}`));
    return map;
  }, []);

  if (!isOpen) return null;

  const activeCount = countActiveCustomizations(customizations);
  const visibleSuggestions = suggestions.filter((s) => !dismissedUids.has(s.uid));
  const pendingSuggestions = visibleSuggestions.filter((s) => !appliedUids.has(s.uid));

  const handleAnalyze = async () => {
    if (!promptText.trim() || loading) return;
    setLoading(true);
    setErrorMsg(null);
    setSuggestions([]);
    setAppliedUids(new Set());
    setDismissedUids(new Set());
    setAiSummary('');
    try {
      const res = await requestIndustryQuestionSuggestions({
        organizationId: clientId,
        clientName,
        industry: industry || 'PyME',
        consultantPrompt: promptText.trim(),
        effectiveAreas,
      });
      setAiSummary(res.summary);
      setAiModelUsed(res.aiModelUsed || 'gpt-5.5');
      setSuggestions(res.suggestions);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo completar el análisis con IA.');
    } finally {
      setLoading(false);
    }
  };

  const applySingleSuggestion = (
    current: DiagnosticQuestionCustomization,
    s: IndustryAdaptationSuggestion
  ): DiagnosticQuestionCustomization => {
    const now = new Date().toISOString();
    const next: DiagnosticQuestionCustomization = {
      modified: { ...(current.modified || {}) },
      removedIds: [...(current.removedIds || [])],
      added: [...(current.added || [])],
      lastPrompt: promptText.trim(),
      updatedAt: now,
    };

    if (s.type === 'modify' && s.targetQuestionId && s.newTitle) {
      next.removedIds = next.removedIds.filter((id) => id !== s.targetQuestionId);
      next.modified[s.targetQuestionId] = {
        title: s.newTitle,
        guide: s.newGuide,
        kpi: s.newKpi,
        reason: s.reason,
        updatedAt: now,
      };
    } else if (s.type === 'remove' && s.targetQuestionId) {
      if (!next.removedIds.includes(s.targetQuestionId)) {
        next.removedIds.push(s.targetQuestionId);
      }
      delete next.modified[s.targetQuestionId];
    } else if (s.type === 'add' && s.newTitle) {
      const newId = getNextAddedQuestionId(next);
      const customIdx = next.added.length + 1;
      next.added.push({
        id: newId,
        code: `C${customIdx}`,
        areaId: s.areaId,
        title: s.newTitle,
        guide: s.newGuide,
        kpi: s.newKpi,
        reason: s.reason,
        createdAt: now,
      });
    }

    return next;
  };

  const handleApplyOne = (s: IndustryAdaptationSuggestion) => {
    const next = applySingleSuggestion(customizations, s);
    onUpdateCustomizations(next);
    setAppliedUids((prev) => new Set(prev).add(s.uid));
  };

  const handleApplyAllPending = () => {
    let acc = customizations;
    const newApplied = new Set(appliedUids);
    for (const s of pendingSuggestions) {
      acc = applySingleSuggestion(acc, s);
      newApplied.add(s.uid);
    }
    onUpdateCustomizations(acc);
    setAppliedUids(newApplied);
  };

  const handleRevertModified = (qId: number) => {
    const nextMod = { ...(customizations.modified || {}) };
    delete nextMod[qId];
    onUpdateCustomizations({ ...customizations, modified: nextMod, updatedAt: new Date().toISOString() });
  };

  const handleRestoreRemoved = (qId: number) => {
    onUpdateCustomizations({
      ...customizations,
      removedIds: (customizations.removedIds || []).filter((id) => id !== qId),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDeleteAdded = (qId: number) => {
    onUpdateCustomizations({
      ...customizations,
      added: (customizations.added || []).filter((a) => a.id !== qId),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleResetAll = () => {
    onUpdateCustomizations({ ...EMPTY_QUESTION_CUSTOMIZATION, updatedAt: new Date().toISOString() });
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Adaptar preguntas del Diagnóstico 360° a la industria"
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#17324D] text-white px-6 py-4 border-b-2 border-[#0D9488] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base font-bold text-white">
              Personalizar las 103 Preguntas según la Industria ({industry || 'PyME'})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 pb-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveView('prompt')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeView === 'prompt'
                  ? 'bg-[#17324D] text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Prompt & Sugerencias IA
            </button>
            <button
              type="button"
              onClick={() => setActiveView('active')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeView === 'active'
                  ? 'bg-[#17324D] text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Cambios activos en este cliente ({activeCount})
            </button>
          </div>

          {activeCount > 0 && (
            <button
              type="button"
              onClick={handleResetAll}
              className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Restaurar estándar (103)
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {activeView === 'prompt' ? (
            <>
              {/* Prompt Box */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#17324D]">
                    Indicaciones para adaptar el Diagnóstico 360° a este cliente / industria
                  </label>
                  <span className="text-[11px] text-slate-400">
                    Solo impacta a <strong>{clientName}</strong>
                  </span>
                </div>

                {/* Preset Industry Chips */}
                <div className="flex flex-wrap gap-1.5">
                  {INDUSTRY_PRESET_PROMPTS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setPromptText(preset.prompt)}
                      className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-teal-50 text-slate-700 hover:text-[#0F766E] border border-slate-200 hover:border-teal-300 text-[11px] font-medium transition-colors cursor-pointer"
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={4}
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  placeholder="Describí la industria, modelo de negocio, regulaciones o dolores específicos del cliente para que GPT-5 sugiera qué preguntas modificar, agregar o quitar..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs text-slate-800 leading-relaxed focus:border-[#0D9488] focus:ring-2 focus:ring-[#0D9488]/20 focus:outline-none"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500">
                    La IA analizará las <strong>{effectiveAreas.reduce((acc, a) => acc + a.questions.length, 0)} preguntas activas</strong> y propondrá cambios para tu aprobación manual.
                  </span>
                  <button
                    type="button"
                    disabled={loading || promptText.trim().length < 5}
                    onClick={handleAnalyze}
                    className="px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Analizando catálogo con GPT-5...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        Analizar y Sugerir Cambios (GPT-5)
                      </>
                    )}
                  </button>
                </div>
              </div>

              {loading && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3">
                  <Loader2 className="w-5 h-5 text-[#0D9488] animate-spin shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#17324D]">
                        {elapsedSec < 4
                          ? 'Enviando las 103 preguntas del Diagnóstico 360° a GPT-5...'
                          : elapsedSec < 12
                          ? `Evaluando brechas y terminología específica de ${industry || 'la industria'}...`
                          : 'Estructurando sugerencias de modificar, agregar y quitar...'}
                      </span>
                      <span className="font-mono text-[11px] font-bold text-[#0D9488] shrink-0">
                        {elapsedSec}s
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden mt-2">
                      <div
                        className="h-full bg-[#0D9488] rounded-full transition-all duration-700"
                        style={{ width: `${Math.min(92, 15 + elapsedSec * 5)}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* AI Results */}
              {aiSummary && (
                <div className="p-4 rounded-xl bg-[#F0FDFA] border border-teal-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-[#0F766E]">
                      Criterio de Adaptación Sugerido
                    </span>
                    {aiModelUsed && (
                      <span className="px-2 py-0.5 rounded bg-white border border-teal-200 font-mono text-[10px] font-bold text-[#17324D]">
                        Modelo: {aiModelUsed}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{aiSummary}</p>
                </div>
              )}

              {visibleSuggestions.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[#17324D]">
                      Sugerencias propuestas ({visibleSuggestions.length})
                    </h3>
                    {pendingSuggestions.length > 0 && (
                      <button
                        type="button"
                        onClick={handleApplyAllPending}
                        className="px-3 py-1.5 rounded-lg bg-[#17324D] hover:bg-[#0F2438] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5 text-[#5EEAD4]" />
                        Aplicar todas ({pendingSuggestions.length})
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {visibleSuggestions.map((s) => {
                      const isApplied = appliedUids.has(s.uid);
                      const orig = s.targetQuestionId ? baseQuestionLookup.get(s.targetQuestionId) : undefined;
                      const areaLabel = orig?.areaName || areaNameLookup.get(s.areaId) || s.areaId;

                      const badgeStyle =
                        s.type === 'modify'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : s.type === 'add'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-rose-50 text-rose-800 border-rose-200';

                      const typeLabel =
                        s.type === 'modify' ? 'Modificar' : s.type === 'add' ? 'Agregar nueva' : 'Quitar';

                      return (
                        <div
                          key={s.uid}
                          className={`p-4 rounded-xl border transition-all ${
                            isApplied
                              ? 'bg-emerald-50/40 border-emerald-200'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1.5 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold inline-flex items-center gap-1 ${badgeStyle}`}
                                >
                                  {s.type === 'modify' && <Pencil className="w-2.5 h-2.5" />}
                                  {s.type === 'add' && <PlusCircle className="w-2.5 h-2.5" />}
                                  {s.type === 'remove' && <Trash2 className="w-2.5 h-2.5" />}
                                  {typeLabel}
                                </span>
                                {orig && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#17324D] text-white font-mono text-[10px] font-bold">
                                    P{s.targetQuestionId} · {orig.code}
                                  </span>
                                )}
                                <span className="text-[11px] font-semibold text-slate-500">{areaLabel}</span>
                              </div>

                              {orig && (
                                <p
                                  className={`text-xs ${
                                    s.type === 'remove' || s.type === 'modify'
                                      ? 'text-slate-400 line-through'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {orig.title}
                                </p>
                              )}

                              {s.newTitle && (
                                <p className="text-xs font-bold text-[#17324D] leading-snug">{s.newTitle}</p>
                              )}

                              {s.newGuide && (
                                <p className="text-[11px] text-slate-500 italic">Guía: {s.newGuide}</p>
                              )}

                              <p className="text-[11px] text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100">
                                <strong className="text-slate-700">Motivo:</strong> {s.reason}
                              </p>
                            </div>

                            <div className="flex flex-col gap-1.5 shrink-0">
                              {isApplied ? (
                                <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1">
                                  <Check className="w-3 h-3" /> Aplicado
                                </span>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleApplyOne(s)}
                                    className="px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Aplicar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDismissedUids((prev) => new Set(prev).add(s.uid))}
                                    className="px-3 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-500 text-[11px] font-medium cursor-pointer"
                                  >
                                    Descartar
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Active Customizations Tab */
            <div className="space-y-4">
              {activeCount === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-slate-200 text-center space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700">
                    Este cliente utiliza actualmente el cuestionario estándar de 103 preguntas.
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Usá la pestaña &ldquo;Prompt &amp; Sugerencias IA&rdquo; para adaptar preguntas a su industria.
                  </p>
                </div>
              ) : (
                <>
                  {Object.keys(customizations.modified || {}).length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-amber-800">
                        Preguntas modificadas ({Object.keys(customizations.modified).length})
                      </h4>
                      {Object.entries(customizations.modified).map(([idStr, entry]) => {
                        const qId = Number(idStr);
                        const orig = baseQuestionLookup.get(qId);
                        return (
                          <div
                            key={qId}
                            className="p-3.5 rounded-xl bg-amber-50/40 border border-amber-200 flex items-start justify-between gap-3"
                          >
                            <div className="space-y-1">
                              <span className="text-[10px] font-mono font-bold text-amber-900">
                                P{qId} · {orig?.areaName}
                              </span>
                              {orig && <p className="text-[11px] text-slate-400 line-through">{orig.title}</p>}
                              <p className="text-xs font-bold text-[#17324D]">{entry.title}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRevertModified(qId)}
                              className="px-2.5 py-1 rounded-lg border border-amber-300 bg-white hover:bg-amber-50 text-amber-800 text-[11px] font-semibold cursor-pointer shrink-0"
                            >
                              Revertir
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {(customizations.added || []).length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-emerald-800">
                        Preguntas agregadas ({customizations.added.length})
                      </h4>
                      {customizations.added.map((q) => (
                        <div
                          key={q.id}
                          className="p-3.5 rounded-xl bg-emerald-50/40 border border-emerald-200 flex items-start justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <span className="text-[10px] font-mono font-bold text-emerald-900">
                              {q.code} · {areaNameLookup.get(q.areaId) || q.areaId}
                            </span>
                            <p className="text-xs font-bold text-[#17324D]">{q.title}</p>
                            {q.guide && <p className="text-[11px] text-slate-500 italic">{q.guide}</p>}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteAdded(q.id)}
                            className="px-2.5 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            Eliminar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {(customizations.removedIds || []).length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold text-rose-800">
                        Preguntas ocultas / quitadas ({customizations.removedIds.length})
                      </h4>
                      {customizations.removedIds.map((qId) => {
                        const orig = baseQuestionLookup.get(qId);
                        return (
                          <div
                            key={qId}
                            className="p-3.5 rounded-xl bg-rose-50/40 border border-rose-200 flex items-start justify-between gap-3"
                          >
                            <div className="space-y-0.5">
                              <span className="text-[10px] font-mono font-bold text-rose-900">
                                P{qId} · {orig?.areaName}
                              </span>
                              <p className="text-xs text-slate-600">{orig?.title || `Pregunta #${qId}`}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRestoreRemoved(qId)}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold cursor-pointer shrink-0"
                            >
                              Restaurar
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
          <span>Los cambios se sincronizan automáticamente en la nube solo para este cliente.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#17324D] hover:bg-[#0F2438] text-white text-xs font-semibold cursor-pointer"
          >
            Listo
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
