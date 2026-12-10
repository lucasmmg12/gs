import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  History,
  TrendingUp,
  TrendingDown,
  ShieldAlert,
  CheckCircle2,
  Sparkles,
  Calendar,
} from 'lucide-react';
import type { MatrixEvolutionSnapshot } from '../lib/matricesHistoryStore';

interface MatricesTimeLapseModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientName: string;
  history: MatrixEvolutionSnapshot[];
}

export const MatricesTimeLapseModal: React.FC<MatricesTimeLapseModalProps> = ({
  isOpen,
  onClose,
  clientName,
  history,
}) => {
  const [frameIdx, setFrameIdx] = useState(Math.max(0, history.length - 1));
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setFrameIdx(Math.max(0, history.length - 1));
      setIsPlaying(false);
    }
  }, [isOpen, history.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isPlaying || history.length <= 1) return;
    const timer = setInterval(() => {
      setFrameIdx((prev) => {
        if (prev >= history.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1400);
    return () => clearInterval(timer);
  }, [isPlaying, history.length]);

  if (!isOpen) return null;

  const baseline = history[0] || null;
  const active = history[Math.min(frameIdx, Math.max(0, history.length - 1))] || null;

  const handleTogglePlay = () => {
    if (history.length <= 1) return;
    if (!isPlaying && frameIdx >= history.length - 1) {
      setFrameIdx(0);
    }
    setIsPlaying((p) => !p);
  };

  // SVG chart coordinates (IME vs IRE across versions)
  const chartW = 540;
  const chartH = 150;
  const padX = 34;
  const padY = 18;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  const getX = (i: number) =>
    history.length <= 1 ? padX + plotW / 2 : padX + (i / (history.length - 1)) * plotW;
  const getY = (val: number) => padY + plotH - (Math.max(0, Math.min(100, val)) / 100) * plotH;

  const imePoints = history.map((s, i) => `${getX(i)},${getY(s.metrics.globalIme)}`).join(' ');
  const irePoints = history.map((s, i) => `${getX(i)},${getY(s.metrics.globalIre)}`).join(' ');

  const sourceBadge = (src: MatrixEvolutionSnapshot['source']) => {
    if (src === 'baseline') return 'bg-slate-100 text-slate-700 border-slate-200';
    if (src === 'master_plan') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    return 'bg-teal-50 text-[#0F766E] border-teal-200';
  };

  const sourceLabel = (src: MatrixEvolutionSnapshot['source']) => {
    if (src === 'baseline') return 'Línea Base';
    if (src === 'master_plan') return 'Master Plan';
    return 'Diagnóstico 360°';
  };

  const dIme = active && baseline ? active.metrics.globalIme - baseline.metrics.globalIme : 0;
  const dIre = active && baseline ? active.metrics.globalIre - baseline.metrics.globalIre : 0;
  const dCrit = active && baseline ? active.metrics.criticalRisksCount - baseline.metrics.criticalRisksCount : 0;
  const dFort = active && baseline ? active.fodaCounts.fortalezas - baseline.fodaCounts.fortalezas : 0;
  const dDeb = active && baseline ? active.fodaCounts.debilidades - baseline.fodaCounts.debilidades : 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Time-Lapse de Evolución Estratégica"
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#17324D] to-[#1F4263] text-white px-6 py-4 border-b-2 border-[#0D9488] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-white/10">
              <History className="w-5 h-5 text-[#5EEAD4]" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Time-Lapse &amp; Historial de Evolución — {clientName}
              </h2>
              <p className="text-xs text-slate-300">
                Evolución automática de IME, IRE, Matriz FODA y Riesgos impulsada por el Diagnóstico 360° y el Master Plan.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Playback Controls */}
        {active ? (
          <>
            <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={frameIdx <= 0}
                  onClick={() => {
                    setIsPlaying(false);
                    setFrameIdx((i) => Math.max(0, i - 1));
                  }}
                  className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer"
                  title="Versión anterior"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={history.length <= 1}
                  onClick={handleTogglePlay}
                  className="px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-white" />}
                  {isPlaying ? 'Pausar' : 'Reproducir Time-Lapse'}
                </button>
                <button
                  type="button"
                  disabled={frameIdx >= history.length - 1}
                  onClick={() => {
                    setIsPlaying(false);
                    setFrameIdx((i) => Math.min(history.length - 1, i + 1));
                  }}
                  className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 cursor-pointer"
                  title="Versión siguiente"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex-1 min-w-[200px] flex items-center gap-3">
                <span className="font-mono text-xs font-bold text-[#17324D] shrink-0">
                  v{active.versionNumber} / v{history[history.length - 1].versionNumber}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, history.length - 1)}
                  value={frameIdx}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setFrameIdx(Number(e.target.value));
                  }}
                  className="flex-1 accent-[#0D9488] cursor-pointer"
                />
                <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${sourceBadge(active.source)}`}>
                  {sourceLabel(active.source)}
                </span>
              </div>

              <div className="text-right text-[11px] text-slate-500 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                {new Date(active.timestamp).toLocaleDateString('es-AR')}{' '}
                {new Date(active.timestamp).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Live KPI Row with Delta vs Baseline */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="p-4 rounded-xl border border-slate-200 bg-white">
                  <div className="text-[11px] font-semibold text-slate-500">IME (Madurez)</div>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="font-display text-2xl font-bold text-[#17324D]">
                      {active.metrics.globalIme}%
                    </span>
                    {dIme !== 0 && (
                      <span className={`text-[11px] font-bold inline-flex items-center ${dIme > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {dIme > 0 ? <TrendingUp className="w-3 h-3 mr-0.5" /> : <TrendingDown className="w-3 h-3 mr-0.5" />}
                        {dIme > 0 ? `+${dIme}%` : `${dIme}%`}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Escala {active.metrics.globalIme10}/10</div>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-white">
                  <div className="text-[11px] font-semibold text-slate-500">IRE (Riesgo)</div>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="font-display text-2xl font-bold text-[#0D9488]">
                      {active.metrics.globalIre}%
                    </span>
                    {dIre !== 0 && (
                      <span className={`text-[11px] font-bold inline-flex items-center ${dIre < 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {dIre < 0 ? `${dIre}%` : `+${dIre}%`}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">Menor = menos riesgo</div>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-white">
                  <div className="text-[11px] font-semibold text-slate-500">Master Plan</div>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="font-display text-2xl font-bold text-emerald-700">
                      {active.metrics.masterPlanProgress}%
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {active.metrics.completedTasks}/{active.metrics.totalTasks} tareas cerradas
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-white">
                  <div className="text-[11px] font-semibold text-slate-500">Riesgos Críticos/Altos</div>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="font-display text-2xl font-bold text-[#17324D]">
                      {active.metrics.criticalRisksCount}
                    </span>
                    {dCrit !== 0 && (
                      <span className={`text-[11px] font-bold ${dCrit < 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {dCrit < 0 ? `${dCrit}` : `+${dCrit}`}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">de {active.metrics.totalRisksCount} totales</div>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-white col-span-2 lg:col-span-1">
                  <div className="text-[11px] font-semibold text-slate-500">Balance FODA</div>
                  <div className="flex items-center gap-2 mt-1.5 text-xs font-bold">
                    <span className="text-emerald-700">
                      F: {active.fodaCounts.fortalezas}
                      {dFort !== 0 ? ` (${dFort > 0 ? `+${dFort}` : dFort})` : ''}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="text-rose-700">
                      D: {active.fodaCounts.debilidades}
                      {dDeb !== 0 ? ` (${dDeb > 0 ? `+${dDeb}` : dDeb})` : ''}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    O: {active.fodaCounts.oportunidades} · A: {active.fodaCounts.amenazas}
                  </div>
                </div>
              </div>

              {/* Evolution Chart + Animated Pentagon */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-[#17324D]">Curva de Evolución IME vs IRE</h3>
                    <div className="flex items-center gap-3 text-[10px] font-bold">
                      <span className="inline-flex items-center gap-1 text-[#0D9488]">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#0D9488]" /> IME (Madurez ↑)
                      </span>
                      <span className="inline-flex items-center gap-1 text-rose-600">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> IRE (Riesgo ↓)
                      </span>
                    </div>
                  </div>
                  <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-36 overflow-visible">
                    {[0, 25, 50, 75, 100].map((tick) => (
                      <g key={tick}>
                        <line
                          x1={padX}
                          y1={getY(tick)}
                          x2={chartW - padX}
                          y2={getY(tick)}
                          stroke="#E2E8F0"
                          strokeDasharray="3 3"
                        />
                        <text x={padX - 6} y={getY(tick) + 3} textAnchor="end" fontSize="9" fill="#94A3B8">
                          {tick}%
                        </text>
                      </g>
                    ))}
                    {history.length > 1 && (
                      <>
                        <polyline fill="none" stroke="#0D9488" strokeWidth="2.5" points={imePoints} />
                        <polyline fill="none" stroke="#E11D48" strokeWidth="2.5" points={irePoints} />
                      </>
                    )}
                    {history.map((s, i) => (
                      <g key={s.id} className="cursor-pointer" onClick={() => setFrameIdx(i)}>
                        <circle
                          cx={getX(i)}
                          cy={getY(s.metrics.globalIme)}
                          r={i === frameIdx ? 5.5 : 3.5}
                          fill="#0D9488"
                          stroke="#fff"
                          strokeWidth="1.5"
                        />
                        <circle
                          cx={getX(i)}
                          cy={getY(s.metrics.globalIre)}
                          r={i === frameIdx ? 5.5 : 3.5}
                          fill="#E11D48"
                          stroke="#fff"
                          strokeWidth="1.5"
                        />
                        <text
                          x={getX(i)}
                          y={chartH - 2}
                          textAnchor="middle"
                          fontSize="9"
                          fontWeight={i === frameIdx ? '700' : '500'}
                          fill={i === frameIdx ? '#17324D' : '#94A3B8'}
                        >
                          v{s.versionNumber}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>

                {/* Animated Pentagon Bars */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-[#17324D]">Pentágono del Orden en v{active.versionNumber}</h3>
                    <span className="text-[11px] font-semibold text-[#0D9488]">{active.triggerLabel}</span>
                  </div>
                  {[
                    { label: 'Directorio y Gobernanza', val: active.metrics.pentagon.directorio },
                    { label: 'Talento y Estructura', val: active.metrics.pentagon.talento },
                    { label: 'Finanzas y Rentabilidad', val: active.metrics.pentagon.finanzas },
                    { label: 'Procesos y Calidad', val: active.metrics.pentagon.procesos },
                    { label: 'Comercial y Clientes', val: active.metrics.pentagon.comercial },
                  ].map((axis) => (
                    <div key={axis.label} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-semibold text-slate-700">{axis.label}</span>
                        <span className="font-mono font-bold text-[#17324D]">{axis.val} / 10</span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#0D9488] rounded-full transition-all duration-500"
                          style={{ width: `${Math.min(100, axis.val * 10)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Version Changelog Table */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-[#17324D] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#0D9488]" />
                  Registro de Versiones y Cambios ({history.length})
                </h3>
                <div className="space-y-2">
                  {[...history].reverse().map((snap) => {
                    const idxInAsc = history.findIndex((h) => h.id === snap.id);
                    const isSelected = idxInAsc === frameIdx;
                    return (
                      <button
                        key={snap.id}
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setFrameIdx(idxInAsc);
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#F0FDFA] border-[#0D9488] ring-1 ring-[#0D9488]/30'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-[#17324D] text-white font-mono text-[10px] font-bold">
                              v{snap.versionNumber}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${sourceBadge(snap.source)}`}>
                              {sourceLabel(snap.source)}
                            </span>
                            <span className="text-xs font-bold text-[#17324D]">{snap.triggerLabel}</span>
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">
                            {new Date(snap.timestamp).toLocaleDateString('es-AR')}{' '}
                            {new Date(snap.timestamp).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <ul className="space-y-0.5 text-[11px] text-slate-600">
                          {snap.changesSummary.map((line, i) => (
                            <li key={i} className="flex items-center gap-1.5">
                              {line.includes('mitigad') || line.includes('+') ? (
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                              ) : (
                                <ShieldAlert className="w-3 h-3 text-slate-400 shrink-0" />
                              )}
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="p-10 text-center text-xs text-slate-500">
            Aún no hay versiones registradas en el historial.
          </div>
        )}

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
          <span>Cada cambio en el Diagnóstico 360° o en el Master Plan genera automáticamente una nueva versión auditable.</span>
          <span className="font-semibold text-[#0D9488]">Powered by Grow Labs</span>
        </div>
      </div>
    </div>,
    document.body
  );
};
