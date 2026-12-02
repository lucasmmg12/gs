import React, { useEffect, useMemo, useState } from 'react';
import {
 Sparkles,
 Save,
 RotateCcw,
 CheckCircle2,
 Cpu,
 FileSpreadsheet,
 FileText,
 ShieldCheck,
 Mic,
 Sliders,
 KeyRound,
 Eye,
 EyeOff,
 Activity,
 Loader2,
 ChevronRight,
 ChevronDown,
 AlertCircle,
 History,
 Clock,
 UserCheck,
} from 'lucide-react';
import {
 DEFAULT_GS_PROMPTS,
 getStoredAISettings,
 loadAISettingsFromDb,
 loadAllGSPrompts,
 loadPromptVersions,
 loadTokenUsageLogs,
 saveAISettingsToDb,
 saveGSPrompt,
 type AITokenUsageLog,
 type GSAISettings,
 type GSPromptConfig,
 type GSPromptKey,
 type PromptVersionRecord,
} from '../lib/gsPromptStore';
import { supabase } from '../lib/supabase';
import TokenUsageAuditModal from '../components/TokenUsageAuditModal';

const PROMPT_ORDER: GSPromptKey[] = [
 'relevamiento_propuesta',
 'omb_synthesizer',
 'diagnostic_checkout',
 'minute_generator',
 'master_plan_generator',
 'client_meeting_prep',
];

export const SettingsPrompts: React.FC = () => {
 const [prompts, setPrompts] = useState<Record<GSPromptKey, GSPromptConfig>>(DEFAULT_GS_PROMPTS);
 const [selectedKey, setSelectedKey] = useState<GSPromptKey>('minute_generator');
 const [aiSettings, setAiSettings] = useState<GSAISettings>(() => getStoredAISettings());
 const [saving, setSaving] = useState(false);
 const [savingEngine, setSavingEngine] = useState(false);
 const [showClaudeKey, setShowClaudeKey] = useState(false);
 const [testingClaude, setTestingClaude] = useState(false);
 const [claudeTestResult, setClaudeTestResult] = useState<{ ok: boolean; text: string } | null>(null);
 const [tokenLogs, setTokenLogs] = useState<AITokenUsageLog[]>([]);
 const [loadingTokens, setLoadingTokens] = useState(false);
 const [tokenModalOpen, setTokenModalOpen] = useState(false);
 const [openEngine, setOpenEngine] = useState(false);
 const [openRules, setOpenRules] = useState(false);
 const [openPrompts, setOpenPrompts] = useState(false);
 const [expandedPromptKey, setExpandedPromptKey] = useState<GSPromptKey | null>(null);
 const [changeNote, setChangeNote] = useState('');
 const [promptVersions, setPromptVersions] = useState<Record<string, PromptVersionRecord[]>>({});
 const [loadingVersionsKey, setLoadingVersionsKey] = useState<string | null>(null);
 const [openHistoryKey, setOpenHistoryKey] = useState<GSPromptKey | null>(null);
 const [previewVersionId, setPreviewVersionId] = useState<string | null>(null);
 const [toast, setToast] = useState<string | null>(null);

 const refreshPromptVersions = async (key: GSPromptKey) => {
 setLoadingVersionsKey(key);
 const rows = await loadPromptVersions(key);
 setPromptVersions((prev) => ({ ...prev, [key]: rows }));
 setLoadingVersionsKey(null);
 };

 const refreshTokenLogs = async () => {
 setLoadingTokens(true);
 const rows = await loadTokenUsageLogs(200);
 setTokenLogs(rows);
 setLoadingTokens(false);
 };

 useEffect(() => {
 loadAllGSPrompts().then((loaded) => setPrompts(loaded));
 loadAISettingsFromDb().then((cfg) => setAiSettings(cfg));
 refreshTokenLogs();
 }, []);

 const tokenTotals = useMemo(() => {
 return tokenLogs.reduce(
 (acc, row) => {
 acc.total += row.total_tokens;
 acc.prompt += row.prompt_tokens;
 acc.completion += row.completion_tokens;
 acc.cost += row.estimated_cost_usd;
 return acc;
 },
 { total: 0, prompt: 0, completion: 0, cost: 0 }
 );
 }, [tokenLogs]);

 const currentPrompt = prompts[selectedKey] || DEFAULT_GS_PROMPTS[selectedKey];

 const showFeedback = (msg: string) => {
 setToast(msg);
 setTimeout(() => setToast(null), 4000);
 };

 const handleSaveCurrentPrompt = async () => {
 setSaving(true);
 const [res] = await Promise.all([
 saveGSPrompt(
 {
 ...currentPrompt,
 ai_provider: aiSettings.preferredProvider,
 model_name:
 aiSettings.preferredProvider === 'openai' ? aiSettings.openaiModel : aiSettings.anthropicModel,
 },
 {
 changeType: 'edit',
 changeNote: changeNote.trim() || undefined,
 }
 ),
 saveAISettingsToDb(aiSettings),
 ]);
 setChangeNote('');
 await loadAllGSPrompts().then((loaded) => setPrompts(loaded));
 await refreshPromptVersions(selectedKey);
 setSaving(false);
 showFeedback(
 res.persistedToDb
 ? `Prompt guardado como v${res.versionNumber || 1} por ${res.editorName || 'Consultor GS'} y registrado en historial.`
 : `Prompt "${currentPrompt.title}" guardado localmente.`
 );
 };

 const handleRestoreFactoryPrompt = async () => {
 const factory = DEFAULT_GS_PROMPTS[selectedKey];
 const next = { ...prompts, [selectedKey]: { ...factory, updated_at: new Date().toISOString() } };
 setPrompts(next);
 const res = await saveGSPrompt(next[selectedKey], {
 changeType: 'restore_factory',
 changeNote: 'Restauración al estándar oficial de fábrica GS PyME 2.0',
 });
 await loadAllGSPrompts().then((loaded) => setPrompts(loaded));
 await refreshPromptVersions(selectedKey);
 showFeedback(
 `Restaurada Base GS como v${res.versionNumber || 1} por ${res.editorName || 'Consultor GS'}.`
 );
 };

 const handleRestoreVersion = async (key: GSPromptKey, ver: PromptVersionRecord) => {
 setSaving(true);
 const target = prompts[key];
 const updated: GSPromptConfig = {
 ...target,
 prompt_text: ver.prompt_text,
 updated_at: new Date().toISOString(),
 };
 setPrompts((prev) => ({ ...prev, [key]: updated }));
 const res = await saveGSPrompt(updated, {
 changeType: 'restore_version',
 changeNote: `Restaurado desde versión v${ver.version_number} (${ver.changed_by_name})`,
 });
 await loadAllGSPrompts().then((loaded) => setPrompts(loaded));
 await refreshPromptVersions(key);
 setSaving(false);
 showFeedback(
 `Volviste a v${ver.version_number}. Registrado como v${res.versionNumber || ''} por ${res.editorName || 'Consultor GS'}.`
 );
 };

 const handleSaveAISettingsOnly = async () => {
 setSavingEngine(true);
 const res = await saveAISettingsToDb(aiSettings);
 setSavingEngine(false);
 showFeedback(
 res.persistedToDb
 ? 'Motor IA, modelo activo y API Key guardados en Supabase.'
 : 'Configuración de motor IA guardada localmente.'
 );
 };

 const handleTestClaude = async () => {
 if (!aiSettings.anthropicApiKey?.trim()) {
 setClaudeTestResult({ ok: false, text: 'Ingresá primero tu API Key de Anthropic (sk-ant-...).' });
 return;
 }
 setTestingClaude(true);
 setClaudeTestResult(null);
 try {
 await saveAISettingsToDb(aiSettings);
 const { data, error } = await supabase.functions.invoke('gobernanza-ai', {
 body: {
 action: 'test_anthropic_connection',
 payload: {
 api_key: aiSettings.anthropicApiKey.trim(),
 model: aiSettings.anthropicModel,
 },
 },
 });
 if (error || !data?.success) {
 setClaudeTestResult({
 ok: false,
 text: data?.error || error?.message || 'No se pudo conectar con Anthropic API.',
 });
 } else {
 setClaudeTestResult({
 ok: true,
 text: `Conexión exitosa con ${data.modelUsed} (${data.tokens} tokens de prueba).`,
 });
 refreshTokenLogs();
 }
 } catch (err: any) {
 setClaudeTestResult({ ok: false, text: err?.message || 'Error probando conexión con Claude.' });
 } finally {
 setTestingClaude(false);
 }
 };

 return (
 <div className="max-w-7xl mx-auto space-y-6 pb-12">
 {/* Header */}
 <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
 <div className="space-y-1">
 <div className="flex items-center gap-2">
 <span className="px-2.5 py-0.5 rounded-full bg-[#EDF3F8] text-[#17324D] text-[10px] font-bold border border-[#CBD5E1]">
 Exclusivo Consultores Estudio GS
 </span>
 <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold ">
 Sistema Metodológico PyME 2.0
 </span>
 </div>
 <h1 className="font-display text-2xl font-bold text-slate-900 flex items-center gap-2.5">
 <Sliders className="w-6 h-6 text-[#17324D]" />
 Centro de Prompts IA & Estándares Documentales GS
 </h1>
 <p className="text-xs text-slate-600 max-w-3xl">
 Personalice exactamente las instrucciones metodológicas con las que la IA procesa grabaciones, redacta Minutas Oficiales (.DOCX), completa las 78/100 preguntas del Diagnóstico 360° y estructura el Workbook del Master Plan (.XLSX de 6 hojas). Los clientes nunca tienen acceso a esta sección.
 </p>
 </div>

 {toast && (
 <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold flex items-center gap-2 shrink-0">
 <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
 <span>{toast}</span>
 </div>
 )}
 </div>

 {/* Clickable Token Counter Banner */}
 <button
 type="button"
 onClick={() => {
 setTokenModalOpen(true);
 refreshTokenLogs();
 }}
 className="w-full text-left bg-white hover:bg-slate-50/80 rounded-2xl border border-slate-200 hover:border-[#0D9488]/60 p-4 shadow-xs transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer group"
 >
 <div className="flex items-center gap-3.5">
 <div className="p-2.5 rounded-xl bg-[#17324D] text-[#5EEAD4] shrink-0">
 <Activity className="w-5 h-5" />
 </div>
 <div>
 <div className="flex items-center gap-2">
 <span className="font-display text-sm font-bold text-slate-900">
 Contabilizador de Tokens IA
 </span>
 <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold">
 En vivo · {tokenLogs.length} ejecuciones
 </span>
 </div>
 <p className="text-xs text-slate-500 mt-0.5">
 Tocá aquí para auditar el detalle completo de cada gasto de tokens (cliente, operación, entrada/salida y costo USD).
 </p>
 </div>
 </div>

 <div className="flex flex-wrap items-center gap-4 md:gap-6">
 <div>
 <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Tokens Totales</div>
 <div className="font-display text-lg font-bold text-slate-900">
 {new Intl.NumberFormat('es-AR').format(tokenTotals.total)}
 </div>
 </div>
 <div className="h-8 w-px bg-slate-200 hidden sm:block" />
 <div>
 <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Entrada / Salida</div>
 <div className="text-xs font-mono font-semibold text-slate-700">
 {new Intl.NumberFormat('es-AR').format(tokenTotals.prompt)} / {new Intl.NumberFormat('es-AR').format(tokenTotals.completion)}
 </div>
 </div>
 <div className="h-8 w-px bg-slate-200 hidden sm:block" />
 <div>
 <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Costo Estimado</div>
 <div className="font-display text-lg font-bold text-emerald-700">
 USD {tokenTotals.cost < 0.01 ? tokenTotals.cost.toFixed(5) : tokenTotals.cost.toFixed(4)}
 </div>
 </div>
 <div className="flex items-center gap-1 text-xs font-bold text-[#0D9488] group-hover:translate-x-0.5 transition-transform">
 Ver detalle <ChevronRight className="w-4 h-4" />
 </div>
 </div>
 </button>

 {/* Collapsible 1: Motor de Inteligencia Artificial y Política de Consumo */}
 <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
 <button
 type="button"
 onClick={() => setOpenEngine((v) => !v)}
 className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/80 transition-colors cursor-pointer text-left"
 >
 <div className="flex items-center gap-3">
 <div className="p-2 rounded-xl bg-[#EDF3F8] text-[#17324D]">
 <Cpu className="w-4 h-4" />
 </div>
 <div>
 <div className="flex flex-wrap items-center gap-2">
 <h2 className="font-display text-sm font-bold text-slate-900">
 Motor de Inteligencia Artificial y Política de Consumo
 </h2>
 <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
 Activo: {aiSettings.preferredProvider === 'anthropic' ? `Claude (${aiSettings.anthropicModel})` : `OpenAI (${aiSettings.openaiModel})`}
 </span>
 {aiSettings.anthropicApiKey?.trim() && (
 <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
 Claude API Key lista
 </span>
 )}
 </div>
 <p className="text-xs text-slate-500 mt-0.5">
 Configurá el proveedor activo (OpenAI GPT-5.5 o Anthropic Claude), API Key y prefijo de proyecto GS.
 </p>
 </div>
 </div>
 <ChevronDown className={`w-5 h-5 text-slate-400 shrink-0 transition-transform duration-200 ${openEngine ? 'rotate-180 text-[#17324D]' : ''}`} />
 </button>

 {openEngine && (
 <div className="px-5 pb-5 pt-2 border-t border-slate-100 space-y-4">
 <div className="flex justify-end">
 <button
 type="button"
 disabled={savingEngine}
 onClick={handleSaveAISettingsOnly}
 className="px-3.5 py-1.5 bg-slate-900 hover:bg-[#17324D] text-white rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
 >
 {savingEngine && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
 Guardar Motor
 </button>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
 <button
 type="button"
 onClick={() => setAiSettings((s) => ({ ...s, preferredProvider: 'openai' }))}
 className={`p-4 rounded-xl border-2 text-left transition-all cursor-pointer ${
 aiSettings.preferredProvider === 'openai'
 ? 'border-[#17324D] bg-[#EDF3F8]/40'
 : 'border-slate-200 hover:border-slate-300 bg-white'
 }`}
 >
 <div className="flex items-center justify-between">
 <span className="font-display text-xs font-bold text-slate-900 ">
 OpenAI (Familia GPT-5 + Whisper)
 </span>
 <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
 Recomendado · Incluido
 </span>
 </div>
 <p className="text-[11px] text-slate-600 mt-1.5 leading-relaxed">
 Máxima precisión con <strong>GPT-5.5</strong> para Diagnóstico 360°, Informes Ejecutivos, OMV y transcripciones largas sin bloqueos de cupo.
 </p>
 </button>

 <button
 type="button"
 onClick={() => setAiSettings((s) => ({ ...s, preferredProvider: 'anthropic' }))}
 className={`p-4 rounded-xl border-2 text-left transition-all cursor-pointer ${
 aiSettings.preferredProvider === 'anthropic'
 ? 'border-[#17324D] bg-[#EDF3F8]/40'
 : 'border-slate-200 hover:border-slate-300 bg-white'
 }`}
 >
 <div className="flex items-center justify-between">
 <span className="font-display text-xs font-bold text-slate-900 ">
 Anthropic Claude (Sonnet 4)
 </span>
 <span
 className={`px-2 py-0.5 rounded text-[10px] font-bold ${
 aiSettings.anthropicApiKey?.trim()
 ? 'bg-emerald-100 text-emerald-800'
 : 'bg-amber-100 text-amber-800'
 }`}
 >
 {aiSettings.anthropicApiKey?.trim() ? 'API Key Lista' : 'Requiere API Key'}
 </span>
 </div>
 <p className="text-[11px] text-slate-600 mt-1.5 leading-relaxed">
 Redacción narrativa premium para Minutas, OMV e Informes. Ingresá tu API Key de Anthropic abajo para operar directo con Claude.
 </p>
 </button>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
 <div>
 <label className="block font-semibold text-slate-700 mb-1">Modelo OpenAI Activo (Familia GPT-5)</label>
 <select
 value={aiSettings.openaiModel}
 onChange={(e) => setAiSettings((s) => ({ ...s, openaiModel: e.target.value }))}
 className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white font-medium text-slate-800"
 >
 <option value="gpt-5.5">gpt-5.5 (Flagship — Mejor Familia GPT-5)</option>
 <option value="gpt-5.4">gpt-5.4 (Alto Rendimiento)</option>
 <option value="gpt-5">gpt-5 (Estándar Familia 5)</option>
 <option value="gpt-5-mini">gpt-5-mini (Económico / Rápido)</option>
 <option value="gpt-4.1">gpt-4.1 (Contexto Extendido)</option>
 <option value="gpt-4o">gpt-4o (Clásico)</option>
 </select>
 </div>
 <div>
 <label className="block font-semibold text-slate-700 mb-1">Modelo Claude (Anthropic)</label>
 <select
 value={aiSettings.anthropicModel}
 onChange={(e) => setAiSettings((s) => ({ ...s, anthropicModel: e.target.value }))}
 className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white font-medium text-slate-800"
 >
 <option value="claude-sonnet-4-20250514">Claude Sonnet 4 (Recomendado)</option>
 <option value="claude-3-7-sonnet-20250219">Claude 3.7 Sonnet</option>
 <option value="claude-3-5-sonnet-latest">Claude 3.5 Sonnet</option>
 </select>
 </div>
 <div>
 <label className="block font-semibold text-slate-700 mb-1">Prefijo Código Proyecto GS</label>
 <input
 type="text"
 value={aiSettings.defaultProjectPrefix}
 onChange={(e) => setAiSettings((s) => ({ ...s, defaultProjectPrefix: e.target.value }))}
 placeholder="Ej: 26-030"
 className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono font-semibold text-slate-900"
 />
 </div>
 </div>

 {/* Anthropic Claude API Key Input & Live Tester */}
 <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
 <KeyRound className="w-3.5 h-3.5 text-[#17324D]" />
 API Key de Anthropic (Claude)
 </label>
 <span className="text-[11px] text-slate-500">
 Se guarda en Supabase para que el backend llame a Claude automáticamente cuando lo selecciones.
 </span>
 </div>
 <div className="flex flex-col sm:flex-row gap-2">
 <div className="relative flex-1">
 <input
 type={showClaudeKey ? 'text' : 'password'}
 value={aiSettings.anthropicApiKey || ''}
 onChange={(e) =>
 setAiSettings((s) => ({
 ...s,
 anthropicApiKey: e.target.value,
 anthropicApiKeyConfigured: Boolean(e.target.value.trim()),
 }))
 }
 placeholder="sk-ant-api03-..."
 className="w-full rounded-lg border border-slate-300 bg-white pl-3 pr-9 py-2 text-xs font-mono text-slate-900"
 />
 <button
 type="button"
 onClick={() => setShowClaudeKey((v) => !v)}
 className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
 title={showClaudeKey ? 'Ocultar API Key' : 'Mostrar API Key'}
 >
 {showClaudeKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
 </button>
 </div>
 <button
 type="button"
 disabled={testingClaude}
 onClick={handleTestClaude}
 className="px-3.5 py-2 rounded-lg border border-[#17324D]/30 bg-white hover:bg-[#EDF3F8] text-[#17324D] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
 >
 {testingClaude ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#0D9488]" />}
 Probar conexión Claude
 </button>
 </div>
 {claudeTestResult && (
 <div
 className={`text-[11px] font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
 claudeTestResult.ok
 ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
 : 'bg-rose-50 text-rose-800 border border-rose-200'
 }`}
 >
 {claudeTestResult.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
 <span>{claudeTestResult.text}</span>
 </div>
 )}
 </div>
 </div>
 )}
 </div>

 {/* Collapsible 2: Reglas de Oro Operativas GS */}
 <div className="bg-slate-900 text-white rounded-2xl shadow-xs overflow-hidden">
 <button
 type="button"
 onClick={() => setOpenRules((v) => !v)}
 className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
 >
 <div className="flex items-center gap-3">
 <div className="p-2 rounded-xl bg-white/10 text-[#5EEAD4]">
 <ShieldCheck className="w-4 h-4" />
 </div>
 <div>
 <div className="font-display text-sm font-bold text-white">
 Reglas de Oro Operativas GS
 </div>
 <p className="text-xs text-slate-400 mt-0.5">
 Audio en texto plano, validación humana obligatoria (Semáforo Verde) y formatos oficiales homologados.
 </p>
 </div>
 </div>
 <ChevronDown className={`w-5 h-5 text-slate-400 shrink-0 transition-transform duration-200 ${openRules ? 'rotate-180 text-[#5EEAD4]' : ''}`} />
 </button>

 {openRules && (
 <div className="px-5 pb-5 pt-2 border-t border-slate-800 space-y-3">
 <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
 <li className="flex items-start gap-2">
 <Mic className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
 <span>
 <strong>Audio en texto plano:</strong> Whisper transcribe sin separar hablantes (sin diarización). Hablar pausado y sin superposiciones.
 </span>
 </li>
 <li className="flex items-start gap-2">
 <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
 <span>
 <strong>Validación humana obligatoria:</strong> La IA redacta borradores, pero nada llega al Portal del Cliente sin el Semáforo en <strong>VERDE</strong>.
 </span>
 </li>
 <li className="flex items-start gap-2">
 <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
 <span>
 <strong>Formatos homologados:</strong> Exportación estricta en <code>.DOCX</code> (Minuta Rev0, OMV & Diagnóstico 360° Rev10), <code>.PDF</code> y <code>.XLSX</code> de 6 hojas con fórmulas vivas.
 </span>
 </li>
 </ul>
 <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-400">
 Importante: Mantener la estructura de salida de los prompts garantiza que las tablas Word y fórmulas Excel no pierdan campos.
 </div>
 </div>
 )}
 </div>

 {/* Collapsible 3: Prompts Metodológicos Editables (6) */}
 <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
 <button
 type="button"
 onClick={() => setOpenPrompts((v) => !v)}
 className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/80 transition-colors cursor-pointer text-left"
 >
 <div className="flex items-center gap-3">
 <div className="p-2 rounded-xl bg-[#EDF3F8] text-[#17324D]">
 <Sparkles className="w-4 h-4" />
 </div>
 <div>
 <div className="flex items-center gap-2">
 <h2 className="font-display text-sm font-bold text-slate-900">
 Prompts Metodológicos Editables ({PROMPT_ORDER.length})
 </h2>
 <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">
 Etapas 0 a 4 · Transversal
 </span>
 </div>
 <p className="text-xs text-slate-500 mt-0.5">
 Desplegá para revisar, editar o restaurar cualquiera de las 6 instrucciones del sistema (System Prompts).
 </p>
 </div>
 </div>
 <ChevronDown className={`w-5 h-5 text-slate-400 shrink-0 transition-transform duration-200 ${openPrompts ? 'rotate-180 text-[#17324D]' : ''}`} />
 </button>

 {openPrompts && (
 <div className="px-5 pb-5 pt-2 border-t border-slate-100 space-y-2.5">
 {PROMPT_ORDER.map((key) => {
 const item = prompts[key];
 const isExpanded = expandedPromptKey === key;
 return (
 <div
 key={key}
 className={`rounded-xl border transition-all overflow-hidden ${
 isExpanded ? 'border-[#17324D] bg-white shadow-xs' : 'border-slate-200 bg-slate-50/40'
 }`}
 >
 <button
 type="button"
 onClick={() => {
 const nextKey = expandedPromptKey === key ? null : key;
 setSelectedKey(key);
 setExpandedPromptKey(nextKey);
 if (nextKey) {
 refreshPromptVersions(key);
 }
 }}
 className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer text-left"
 >
 <div className="min-w-0">
 <div className="flex flex-wrap items-center gap-2 mb-1">
 <span
 className={`px-2 py-0.5 rounded text-[10px] font-bold ${
 isExpanded ? 'bg-[#17324D] text-white' : 'bg-slate-200/80 text-slate-700'
 }`}
 >
 {item.stageBadge}
 </span>
 <span className="text-[10px] font-mono text-slate-400">{item.prompt_key}</span>
 </div>
 <h4 className="font-display text-xs font-bold text-slate-900">{item.title}</h4>
 <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">{item.description}</p>
 </div>
 <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${isExpanded ? 'rotate-180 text-[#17324D]' : ''}`} />
 </button>

 {isExpanded && (
 <div className="px-4 pb-4 pt-3 border-t border-slate-100 space-y-3 bg-white">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <span className="text-[11px] text-slate-500">
 Última edición: {new Date(item.updated_at).toLocaleString('es-AR')} · <strong>{item.updated_by}</strong>
 </span>
 <div className="flex flex-wrap items-center gap-2">
 <button
 type="button"
 onClick={() => {
 const nextOpen = openHistoryKey === key ? null : key;
 setOpenHistoryKey(nextOpen);
 if (nextOpen) refreshPromptVersions(key);
 }}
 className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
 openHistoryKey === key
 ? 'bg-[#EDF3F8] border-[#17324D] text-[#17324D]'
 : 'border-slate-300 hover:bg-slate-50 text-slate-700'
 }`}
 >
 <History className="w-3.5 h-3.5" />
 Historial ({(promptVersions[key] || []).length})
 </button>
 <button
 type="button"
 onClick={handleRestoreFactoryPrompt}
 className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
 title="Restaurar prompt oficial de fábrica Estudio GS"
 >
 <RotateCcw className="w-3.5 h-3.5" />
 Restaurar Base GS
 </button>
 <button
 type="button"
 disabled={saving}
 onClick={handleSaveCurrentPrompt}
 className="px-3.5 py-1.5 rounded-lg bg-[#17324D] hover:bg-[#0D9488] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs disabled:opacity-60 cursor-pointer"
 >
 <Save className="w-3.5 h-3.5" />
 {saving ? 'Guardando...' : 'Guardar Prompt'}
 </button>
 </div>
 </div>

 <input
 type="text"
 value={changeNote}
 onChange={(e) => setChangeNote(e.target.value)}
 placeholder="Nota breve del cambio (opcional, ej: 'Ajuste de tono ejecutivo en sección 3')..."
 className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700"
 />

 <textarea
 rows={14}
 value={item.prompt_text}
 onChange={(e) =>
 setPrompts((prev) => ({
 ...prev,
 [key]: { ...item, prompt_text: e.target.value },
 }))
 }
 className="w-full rounded-xl border border-slate-300 focus:border-[#17324D] focus:ring-1 focus:ring-[#17324D] p-4 font-mono text-xs text-slate-800 leading-relaxed bg-slate-50/60"
 />

 {/* Immutable Version History & Rollback Drawer */}
 {openHistoryKey === key && (
 <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
 <div className="flex items-center justify-between">
 <h5 className="font-display text-xs font-bold text-[#17324D] flex items-center gap-1.5">
 <History className="w-3.5 h-3.5" />
 Registro Inmutable de Versiones (BD Supabase)
 </h5>
 {loadingVersionsKey === key && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
 </div>

 {(promptVersions[key] || []).length === 0 ? (
 <p className="text-[11px] text-slate-500">
 Todavía no hay cambios registrados para este prompt. Apenas guardes una edición, quedará asentada con usuario, fecha/hora y el texto completo para poder volver atrás en cualquier momento.
 </p>
 ) : (
 <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
 {(promptVersions[key] || []).map((ver, idx) => {
 const isLatest = idx === 0;
 const isPreviewing = previewVersionId === ver.id;
 return (
 <div key={ver.id} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
 <div className="flex flex-wrap items-center justify-between gap-2">
 <div className="flex flex-wrap items-center gap-2 text-[11px]">
 <span className={`px-2 py-0.5 rounded font-bold ${isLatest ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
 v{ver.version_number}{isLatest ? ' · Vigente' : ''}
 </span>
 <span className="px-2 py-0.5 rounded bg-[#EDF3F8] text-[#17324D] font-semibold">
 {ver.change_type === 'restore_version'
 ? 'Restauración'
 : ver.change_type === 'restore_factory'
 ? 'Base GS'
 : 'Edición'}
 </span>
 <span className="flex items-center gap-1 font-semibold text-slate-800">
 <UserCheck className="w-3 h-3 text-[#0D9488]" />
 {ver.changed_by_name}
 {ver.changed_by_email ? ` (${ver.changed_by_email})` : ''}
 </span>
 <span className="flex items-center gap-1 text-slate-500">
 <Clock className="w-3 h-3" />
 {new Date(ver.created_at).toLocaleString('es-AR')}
 </span>
 </div>

 <div className="flex items-center gap-1.5">
 <button
 type="button"
 onClick={() => setPreviewVersionId(isPreviewing ? null : ver.id)}
 className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
 >
 {isPreviewing ? 'Ocultar prompt' : 'Ver prompt'}
 </button>
 {!isLatest && (
 <button
 type="button"
 disabled={saving}
 onClick={() => handleRestoreVersion(key, ver)}
 className="px-2.5 py-1 rounded bg-[#17324D] hover:bg-[#0D9488] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
 >
 <RotateCcw className="w-3 h-3" />
 Volver a v{ver.version_number}
 </button>
 )}
 </div>
 </div>

 {ver.change_note && (
 <p className="text-[11px] text-slate-600 italic">Nota: {ver.change_note}</p>
 )}

 {isPreviewing && (
 <pre className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700 whitespace-pre-wrap max-h-56 overflow-y-auto">
 {ver.prompt_text}
 </pre>
 )}
 </div>
 );
 })}
 </div>
 )}
 </div>
 )}
 </div>
 )}
 </div>
 );
 })}
 </div>
 )}
 </div>

 <TokenUsageAuditModal
 open={tokenModalOpen}
 onClose={() => setTokenModalOpen(false)}
 logs={tokenLogs}
 loading={loadingTokens}
 onRefresh={refreshTokenLogs}
 />
 </div>
 );
};

export default SettingsPrompts;

