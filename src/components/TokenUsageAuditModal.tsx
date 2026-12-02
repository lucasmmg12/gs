import React, { useMemo, useState } from 'react';
import {
  X,
  Activity,
  RefreshCw,
  DollarSign,
  ArrowUpRight,
  ArrowDownLeft,
  Info,
  Cpu,
  Clock,
} from 'lucide-react';
import type { AITokenUsageLog } from '../lib/gsPromptStore';

interface TokenUsageAuditModalProps {
  open: boolean;
  onClose: () => void;
  logs: AITokenUsageLog[];
  loading: boolean;
  onRefresh: () => void;
}

const ACTION_EXPLANATIONS: Record<string, string> = {
  transcribe_audio_file:
    'Conversión de audio de reunión (.m4a / .webm) a texto plano mediante GPT-4o Transcribe / Whisper.',
  transcribe_and_analyze_audio:
    'Transcripción de entrevista grabada en vivo desde el módulo de Gobernanza.',
  analyze_transcript_100:
    'Cruce completo de la transcripción contra el catálogo de 103 preguntas del Diagnóstico 360° + redacción de Minuta.',
  transcribe_and_analyze:
    'Análisis de entrevista grabada para generar resumen ejecutivo, respuestas y minuta.',
  generate_executive_report:
    'Redacción ejecutiva con IA del Informe de Diagnóstico Estratégico 360° (bloques narrativos, FODA, Porter, PESTEL y 10 ejes).',
  generate_omv_report:
    'Síntesis del Informe Preliminar de Objetivo Material Visualizado (OMV a 3 años en tiempo presente bajo metodología CVA).',
  test_anthropic_connection:
    'Ping mínimo de verificación de conectividad y validez de la API Key de Anthropic Claude.',
};

function fmtNum(n: number): string {
  return new Intl.NumberFormat('es-AR').format(Math.round(n || 0));
}

function fmtUsd(n: number): string {
  if (n === 0) return 'USD 0.0000';
  if (n < 0.01) return `USD ${n.toFixed(5)}`;
  return `USD ${n.toFixed(4)}`;
}

export const TokenUsageAuditModal: React.FC<TokenUsageAuditModalProps> = ({
  open,
  onClose,
  logs,
  loading,
  onRefresh,
}) => {
  const [providerFilter, setProviderFilter] = useState<'all' | 'openai' | 'anthropic'>('all');

  const filteredLogs = useMemo(() => {
    if (providerFilter === 'all') return logs;
    return logs.filter((l) => l.provider === providerFilter);
  }, [logs, providerFilter]);

  const totals = useMemo(() => {
    return filteredLogs.reduce(
      (acc, l) => {
        acc.prompt += l.prompt_tokens;
        acc.completion += l.completion_tokens;
        acc.total += l.total_tokens;
        acc.cost += l.estimated_cost_usd;
        return acc;
      },
      { prompt: 0, completion: 0, total: 0, cost: 0 }
    );
  }, [filteredLogs]);

  const byAction = useMemo(() => {
    const map = new Map<
      string,
      { action: string; label: string; count: number; totalTokens: number; promptTokens: number; completionTokens: number; cost: number }
    >();
    for (const l of filteredLogs) {
      const key = l.action || 'other';
      const prev = map.get(key) || {
        action: key,
        label: l.action_label || key,
        count: 0,
        totalTokens: 0,
        promptTokens: 0,
        completionTokens: 0,
        cost: 0,
      };
      prev.count += 1;
      prev.totalTokens += l.total_tokens;
      prev.promptTokens += l.prompt_tokens;
      prev.completionTokens += l.completion_tokens;
      prev.cost += l.estimated_cost_usd;
      map.set(key, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.totalTokens - a.totalTokens);
  }, [filteredLogs]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
      <div className="bg-white w-full max-w-6xl max-h-[90vh] rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-[#17324D] text-white">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Auditoría y Contabilizador Detallado de Tokens IA
              </h2>
              <p className="text-xs text-slate-500">
                Trazabilidad exacta de cada ejecución IA: cliente, operación, tokens de entrada/salida y costo estimado en USD.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#17324D]" /> Tokens Totales
              </div>
              <div className="font-display text-2xl font-bold text-slate-900 mt-1">
                {fmtNum(totals.total)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">{filteredLogs.length} ejecuciones registradas</div>
            </div>

            <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200/80">
              <div className="text-[11px] font-semibold text-sky-800 flex items-center gap-1.5">
                <ArrowUpRight className="w-3.5 h-3.5" /> Tokens de Entrada (Input)
              </div>
              <div className="font-display text-2xl font-bold text-sky-950 mt-1">
                {fmtNum(totals.prompt)}
              </div>
              <div className="text-[11px] text-sky-700 mt-0.5">Prompts, audios y transcripciones enviadas</div>
            </div>

            <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200/80">
              <div className="text-[11px] font-semibold text-teal-800 flex items-center gap-1.5">
                <ArrowDownLeft className="w-3.5 h-3.5" /> Tokens de Salida (Output)
              </div>
              <div className="font-display text-2xl font-bold text-teal-950 mt-1">
                {fmtNum(totals.completion)}
              </div>
              <div className="text-[11px] text-teal-700 mt-0.5">Informes, minutas, OMV y respuestas generadas</div>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
              <div className="text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5" /> Costo Estimado Acumulado
              </div>
              <div className="font-display text-2xl font-bold text-emerald-950 mt-1">
                {fmtUsd(totals.cost)}
              </div>
              <div className="text-[11px] text-emerald-700 mt-0.5">Tarifa oficial vigente por 1M tokens</div>
            </div>
          </div>

          {/* Info Box explaining how tokens work */}
          <div className="p-3.5 rounded-xl bg-[#EDF3F8]/70 border border-slate-200 text-xs text-slate-700 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-[#17324D] shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong className="text-[#17324D]">¿Cómo leer cada gasto?</strong> Cada ~750 palabras en español equivalen aproximadamente a <strong>1.000 tokens</strong>. Los <strong>tokens de entrada</strong> reflejan el volumen de contexto enviado (transcripción de reunión + catálogo de preguntas), mientras que los <strong>tokens de salida</strong> reflejan el texto generado por la IA (minuta, informe ejecutivo 360° u OMV).
            </div>
          </div>

          {/* Breakdown by Operation Type */}
          {byAction.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Desglose de Gasto por Tipo de Operación
                </h3>
                <div className="flex items-center gap-1.5 text-xs">
                  {(['all', 'openai', 'anthropic'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setProviderFilter(p)}
                      className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer transition-colors ${
                        providerFilter === p
                          ? 'bg-[#17324D] text-white border-[#17324D]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {p === 'all' ? 'Todos' : p === 'openai' ? 'OpenAI (GPT-5)' : 'Anthropic (Claude)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {byAction.map((item) => {
                  const pct = totals.total > 0 ? Math.round((item.totalTokens / totals.total) * 100) : 0;
                  return (
                    <div key={item.action} className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">{item.label}</span>
                        <span className="text-xs font-bold text-[#0D9488] shrink-0">
                          {fmtNum(item.totalTokens)} tok ({pct}%)
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-snug">
                        {ACTION_EXPLANATIONS[item.action] || 'Procesamiento IA del sistema metodológico GS.'}
                      </p>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-[#0D9488] rounded-full" style={{ width: `${Math.max(2, pct)}%` }} />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {item.count} {item.count === 1 ? 'llamada' : 'llamadas'} · In: {fmtNum(item.promptTokens)} / Out: {fmtNum(item.completionTokens)}
                        </span>
                        <span className="font-semibold text-emerald-700">{fmtUsd(item.cost)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Detailed Ledger Table */}
          <div className="space-y-2">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Historial Detallado de Cada Consumo ({filteredLogs.length})
            </h3>
            {filteredLogs.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                Todavía no hay consumos registrados para el filtro seleccionado. Cada vez que transcribas un audio, ejecutes el Diagnóstico 360°, generes un Informe Ejecutivo PDF, un OMV o pruebes la conexión con Claude, el detalle exacto aparecerá aquí automáticamente.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#17324D] text-white text-[11px]">
                      <th className="py-2.5 px-3 font-semibold">Fecha / Hora</th>
                      <th className="py-2.5 px-3 font-semibold">Cliente</th>
                      <th className="py-2.5 px-3 font-semibold">Operación y Detalle del Gasto</th>
                      <th className="py-2.5 px-3 font-semibold">Motor / Modelo</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Entrada</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Salida</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Total</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Costo Est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-500">
                          <div>{new Date(log.created_at).toLocaleDateString('es-AR')}</div>
                          <div className="text-[10px] flex items-center gap-1 text-slate-400">
                            <Clock className="w-2.5 h-2.5" />
                            {new Date(log.created_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                            {log.duration_ms ? ` · ${(log.duration_ms / 1000).toFixed(1)}s` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 whitespace-nowrap">
                          {log.client_name || 'Sistema GS'}
                        </td>
                        <td className="py-2.5 px-3 max-w-sm">
                          <div className="font-bold text-slate-900">{log.action_label}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                            {log.detail_summary || ACTION_EXPLANATIONS[log.action] || log.action}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              log.provider === 'anthropic'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {log.provider === 'anthropic' ? 'Claude' : 'OpenAI'}
                          </span>
                          <div className="text-[11px] font-mono text-slate-600 mt-0.5">{log.model}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-sky-700">
                          {fmtNum(log.prompt_tokens)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-teal-700">
                          {fmtNum(log.completion_tokens)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          {fmtNum(log.total_tokens)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                          {fmtUsd(log.estimated_cost_usd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default TokenUsageAuditModal;
