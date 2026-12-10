import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Quote,
  Calendar,
  Clock,
  Search,
  LocateFixed,
  Loader2,
  FileText,
  Sparkles,
  CheckCircle2,
  Volume2,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

interface SessionTranscript {
  id: string;
  titulo: string;
  created_at: string;
  duracion_segundos?: number | null;
  meeting_type?: string | null;
  audio_url?: string | null;
  transcripcion: string;
}

export interface TranscriptEvidenceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  clientId: string;
  questionCode: string;
  questionTitle: string;
  quote: string;
  sourceSessionTitle?: string;
}

interface MatchResult {
  start: number;
  end: number;
  score: number;
  quality: 'exact' | 'phrase' | 'context' | 'none';
}

// Module-level cache per clientId so subsequent quote clicks open instantaneously
const transcriptsCache = new Map<string, SessionTranscript[]>();

function stripDiacritics(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Builds a normalized (lowercase, accent-free, collapsed spaces) string
 * alongside a mapping from each normalized index back to its original character index.
 */
function buildNormalizedIndex(raw: string): { norm: string; map: number[] } {
  const chars: string[] = [];
  const map: number[] = [];
  let prevWasSpace = true;

  for (let i = 0; i < raw.length; i++) {
    const ch = stripDiacritics(raw[i]).toLowerCase();
    const isWordChar = /[a-z0-9]/.test(ch);
    if (isWordChar) {
      chars.push(ch);
      map.push(i);
      prevWasSpace = false;
    } else if (!prevWasSpace) {
      chars.push(' ');
      map.push(i);
      prevWasSpace = true;
    }
  }
  return { norm: chars.join('').trimEnd(), map };
}

function normalizeQuery(str: string): string {
  return stripDiacritics(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findQuoteMatchInText(rawText: string, rawQuote: string): MatchResult {
  if (!rawText || !rawQuote) {
    return { start: -1, end: -1, score: 0, quality: 'none' };
  }

  const { norm, map } = buildNormalizedIndex(rawText);
  const normQuote = normalizeQuery(rawQuote);
  if (!norm || !normQuote) {
    return { start: -1, end: -1, score: 0, quality: 'none' };
  }

  // Pass 1: Exact normalized substring match
  const exactIdx = norm.indexOf(normQuote);
  if (exactIdx !== -1) {
    const origStart = map[exactIdx] ?? 0;
    const endNormIdx = Math.min(norm.length - 1, exactIdx + normQuote.length - 1);
    const origEnd = Math.min(rawText.length, (map[endNormIdx] ?? origStart) + 1);
    return { start: origStart, end: origEnd, score: 1.0, quality: 'exact' };
  }

  const words = normQuote.split(' ').filter((w) => w.length >= 2);

  // Pass 2: Longest contiguous phrase match (trying 6, 5, 4, 3 word windows)
  for (let winSize = Math.min(6, words.length); winSize >= 3; winSize--) {
    for (let i = 0; i <= words.length - winSize; i++) {
      const phrase = words.slice(i, i + winSize).join(' ');
      if (phrase.length < 12) continue;
      const idx = norm.indexOf(phrase);
      if (idx !== -1) {
        const origStart = map[idx] ?? 0;
        const endNormIdx = Math.min(norm.length - 1, idx + phrase.length - 1);
        const origEnd = Math.min(rawText.length, (map[endNormIdx] ?? origStart) + 1);
        return {
          start: origStart,
          end: origEnd,
          score: 0.7 + (winSize / Math.max(words.length, 6)) * 0.25,
          quality: 'phrase',
        };
      }
    }
  }

  // Pass 3: Sliding window word-overlap match (for paraphrased quotes)
  const significantWords = Array.from(new Set(words.filter((w) => w.length >= 4)));
  if (significantWords.length >= 2) {
    const windowChars = Math.max(220, Math.min(480, rawQuote.length * 2));
    const step = 80;
    let bestScore = 0;
    let bestStart = -1;
    let bestEnd = -1;

    for (let pos = 0; pos < norm.length; pos += step) {
      const slice = norm.slice(pos, pos + windowChars);
      let hits = 0;
      for (const w of significantWords) {
        if (slice.includes(w)) hits++;
      }
      const ratio = hits / significantWords.length;
      if (ratio > bestScore) {
        bestScore = ratio;
        bestStart = pos;
        bestEnd = Math.min(norm.length - 1, pos + windowChars - 1);
      }
    }

    if (bestScore >= 0.45 && bestStart !== -1) {
      const origStart = map[bestStart] ?? 0;
      const origEnd = Math.min(rawText.length, (map[bestEnd] ?? origStart) + 1);
      return {
        start: origStart,
        end: origEnd,
        score: bestScore * 0.65,
        quality: 'context',
      };
    }
  }

  return { start: -1, end: -1, score: 0, quality: 'none' };
}

function formatDuration(secs?: number | null): string {
  if (!secs || secs <= 0) return '—';
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function formatClockTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function computeQuoteTimestamp(
  rawText: string,
  matchStart: number,
  durationSeconds?: number | null
): { seconds: number; label: string; exact: boolean } | null {
  if (matchStart < 0 || !rawText) return null;

  // 1. Check for explicit timestamp markers like [01:14:22] or [14:22] within 450 chars before the quote
  const lookback = rawText.slice(Math.max(0, matchStart - 450), matchStart + 12);
  const regex = /\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?/g;
  let lastMatch: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(lookback)) !== null) {
    lastMatch = m;
  }
  if (lastMatch) {
    const p1 = Number(lastMatch[1]);
    const p2 = Number(lastMatch[2]);
    const p3 = lastMatch[3] !== undefined ? Number(lastMatch[3]) : null;
    const secs = p3 !== null ? p1 * 3600 + p2 * 60 + p3 : p1 * 60 + p2;
    if (!Number.isNaN(secs) && (!durationSeconds || secs <= durationSeconds + 30)) {
      return { seconds: secs, label: formatClockTime(secs), exact: true };
    }
  }

  // 2. Compute proportional timestamp from total recording duration
  if (durationSeconds && durationSeconds > 0 && rawText.length > 0) {
    const ratio = Math.min(1, Math.max(0, matchStart / rawText.length));
    const estSeconds = Math.round(ratio * durationSeconds);
    return { seconds: estSeconds, label: `~${formatClockTime(estSeconds)}`, exact: false };
  }

  return null;
}

export const TranscriptEvidenceDrawer: React.FC<TranscriptEvidenceDrawerProps> = ({
  isOpen,
  onClose,
  clientId,
  questionCode,
  questionTitle,
  quote,
  sourceSessionTitle,
}) => {
  const [sessions, setSessions] = useState<SessionTranscript[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [manualSearch, setManualSearch] = useState('');
  const [showAudioPlayer, setShowAudioPlayer] = useState(false);
  const matchRef = useRef<HTMLElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // Load client transcripts once and cache
  useEffect(() => {
    if (!isOpen || !clientId) return;
    setManualSearch('');

    const cached = transcriptsCache.get(clientId);
    if (cached) {
      setSessions(cached);
      return;
    }

    let cancelled = false;
    setLoading(true);
    (supabase.from('gobernanza_entrevistas') as any)
      .select('id, titulo, created_at, duracion_segundos, meeting_type, audio_url, transcripcion')
      .eq('client_id', clientId)
      .order('created_at', { ascending: false })
      .then(({ data }: any) => {
        if (cancelled) return;
        const list: SessionTranscript[] = (data || [])
          .filter((r: any) => typeof r.transcripcion === 'string' && r.transcripcion.trim().length > 0)
          .map((r: any) => ({
            id: String(r.id),
            titulo: String(r.titulo || 'Sesión grabada'),
            created_at: String(r.created_at || ''),
            duracion_segundos: r.duracion_segundos,
            meeting_type: r.meeting_type,
            audio_url: r.audio_url || null,
            transcripcion: String(r.transcripcion),
          }));
        transcriptsCache.set(clientId, list);
        setSessions(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, clientId]);

  // Rank sessions by match quality for this quote
  const rankedSessions = useMemo(() => {
    if (!sessions.length) return [];
    const normSource = sourceSessionTitle ? normalizeQuery(sourceSessionTitle) : '';
    return sessions
      .map((s) => {
        const match = findQuoteMatchInText(s.transcripcion, quote);
        const titleBoost = normSource && normalizeQuery(s.titulo).includes(normSource) ? 0.12 : 0;
        return { session: s, match, rankScore: match.score + titleBoost };
      })
      .sort((a, b) => b.rankScore - a.rankScore);
  }, [sessions, quote, sourceSessionTitle]);

  // Auto-select the best matching session whenever drawer opens or quote changes
  useEffect(() => {
    if (!isOpen || rankedSessions.length === 0) return;
    setSelectedSessionId(rankedSessions[0].session.id);
  }, [isOpen, quote, rankedSessions]);

  const activeEntry = useMemo(() => {
    if (!rankedSessions.length) return null;
    return (
      rankedSessions.find((r) => r.session.id === selectedSessionId) || rankedSessions[0]
    );
  }, [rankedSessions, selectedSessionId]);

  // Active highlight (uses manual search if typed, otherwise the quote match)
  const activeMatch = useMemo<MatchResult>(() => {
    if (!activeEntry) return { start: -1, end: -1, score: 0, quality: 'none' };
    if (manualSearch.trim().length >= 2) {
      return findQuoteMatchInText(activeEntry.session.transcripcion, manualSearch.trim());
    }
    return activeEntry.match;
  }, [activeEntry, manualSearch]);

  const scrollToHighlight = () => {
    if (matchRef.current) {
      matchRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // Auto-scroll to highlighted quote smoothly once rendered
  useEffect(() => {
    if (!isOpen || activeMatch.start === -1) return;
    const timer = setTimeout(() => {
      scrollToHighlight();
    }, 180);
    return () => clearTimeout(timer);
  }, [isOpen, selectedSessionId, activeMatch.start, activeMatch.end]);

  const rawText = activeEntry?.session.transcripcion || '';
  const hasHighlight = activeMatch.start >= 0 && activeMatch.end > activeMatch.start;
  const quoteTimestamp = useMemo(
    () => computeQuoteTimestamp(rawText, activeMatch.start, activeEntry?.session.duracion_segundos),
    [rawText, activeMatch.start, activeEntry?.session.duracion_segundos]
  );
  const activeAudioPublicUrl = useMemo(() => {
    const rawPath = activeEntry?.session.audio_url;
    if (!rawPath) return null;
    if (/^https?:\/\//i.test(rawPath)) return rawPath;
    const { data } = supabase.storage.from('gobernanza_audios').getPublicUrl(rawPath);
    return data?.publicUrl || null;
  }, [activeEntry?.session.audio_url]);

  if (!isOpen) return null;

  const handlePlayFromTimestamp = () => {
    setShowAudioPlayer(true);
    setTimeout(() => {
      if (audioRef.current && quoteTimestamp) {
        try {
          audioRef.current.currentTime = Math.max(0, quoteTimestamp.seconds - 3);
          void audioRef.current.play();
        } catch {
          // ignore autoplay restrictions
        }
      }
    }, 120);
  };

  const beforeText = hasHighlight ? rawText.slice(0, activeMatch.start) : rawText;
  const highlightText = hasHighlight ? rawText.slice(activeMatch.start, activeMatch.end) : '';
  const afterText = hasHighlight ? rawText.slice(activeMatch.end) : '';

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex justify-end bg-slate-900/35 backdrop-blur-[2px] transition-opacity"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Evidencia en transcripción"
    >
      <aside
        className="w-full max-w-xl bg-white h-full shadow-2xl border-l border-slate-200 sm:rounded-l-2xl overflow-hidden flex flex-col animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Navy Header */}
        <div className="bg-gradient-to-r from-[#17324D] to-[#1F4263] text-white px-6 py-4 border-b-2 border-[#0D9488] shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="px-2 py-0.5 rounded bg-[#0D9488] text-white font-mono text-[10px] font-bold">
                  {questionCode}
                </span>
                <span className="text-[11px] font-semibold text-teal-200 uppercase tracking-wide">
                  Evidencia en Transcripción
                </span>
              </div>
              <h3 className="text-sm font-bold text-white leading-snug line-clamp-2">
                {questionTitle}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
              title="Cerrar panel (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Pinned Quote & Match Status */}
        <div className="px-5 py-3.5 bg-[#F0FDFA] border-b border-teal-200/80 space-y-2.5 shrink-0">
          <div className="flex items-start gap-2.5">
            <Quote className="w-4 h-4 text-[#0D9488] shrink-0 mt-0.5" />
            <p className="text-xs text-[#17324D] italic leading-relaxed font-medium flex-1">
              &ldquo;{quote}&rdquo;
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2">
              {activeMatch.quality === 'exact' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                  <CheckCircle2 className="w-3 h-3" /> Coincidencia exacta
                </span>
              )}
              {activeMatch.quality === 'phrase' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[10px] font-bold">
                  <Sparkles className="w-3 h-3" /> Pasaje exacto localizado
                </span>
              )}
              {activeMatch.quality === 'context' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                  <Sparkles className="w-3 h-3" /> Contexto aproximado
                </span>
              )}
              {activeMatch.quality === 'none' && !loading && sessions.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-semibold">
                  Sin coincidencia literal en esta sesión
                </span>
              )}
              {quoteTimestamp && (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#17324D]/10 border border-[#17324D]/20 text-[#17324D] font-mono text-[10px] font-bold"
                  title={
                    quoteTimestamp.exact
                      ? 'Marca de tiempo exacta registrada en la transcripción'
                      : 'Minuto estimado proporcional según la duración total de la grabación'
                  }
                >
                  <Clock className="w-3 h-3 text-[#0D9488]" />
                  Minuto {quoteTimestamp.label}
                  {activeEntry?.session.duracion_segundos
                    ? ` / ${formatClockTime(activeEntry.session.duracion_segundos)}`
                    : ''}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {activeAudioPublicUrl && quoteTimestamp && (
                <button
                  type="button"
                  onClick={handlePlayFromTimestamp}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-[11px] font-semibold transition-colors cursor-pointer"
                  title="Reproducir el audio desde este momento aproximado"
                >
                  <Volume2 className="w-3 h-3" />
                  Escuchar
                </button>
              )}
              {hasHighlight && (
                <button
                  type="button"
                  onClick={scrollToHighlight}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#17324D] hover:bg-[#0F2438] text-white text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <LocateFixed className="w-3 h-3 text-[#5EEAD4]" />
                  Ir a la cita
                </button>
              )}
            </div>
          </div>

          {showAudioPlayer && activeAudioPublicUrl && (
            <div className="pt-1">
              <audio
                ref={audioRef}
                controls
                src={activeAudioPublicUrl}
                className="w-full h-8"
                preload="metadata"
              />
            </div>
          )}
        </div>

        {/* Session Selector + In-Transcript Search */}
        {sessions.length > 0 && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex-1 min-w-[200px]">
              <select
                value={activeEntry?.session.id || ''}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#17324D] focus:border-[#0D9488] focus:outline-none"
              >
                {rankedSessions.map(({ session, match }) => (
                  <option key={session.id} value={session.id}>
                    {match.quality !== 'none' ? '★ ' : ''}
                    {session.titulo}
                    {session.created_at
                      ? ` (${new Date(session.created_at).toLocaleDateString('es-AR')})`
                      : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative w-44">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={manualSearch}
                onChange={(e) => setManualSearch(e.target.value)}
                placeholder="Buscar en texto..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 focus:border-[#0D9488] focus:outline-none"
              />
            </div>

            {activeEntry && (
              <div className="w-full flex items-center gap-3 text-[11px] text-slate-500 pt-0.5">
                {activeEntry.session.created_at && (
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-slate-400" />
                    {new Date(activeEntry.session.created_at).toLocaleDateString('es-AR', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3 text-slate-400" />
                  {formatDuration(activeEntry.session.duracion_segundos)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <FileText className="w-3 h-3 text-slate-400" />
                  {rawText.split(/\s+/).filter(Boolean).length.toLocaleString('es-AR')} palabras
                </span>
              </div>
            )}
          </div>
        )}

        {/* Scrollable Full Transcript */}
        <div className="flex-1 overflow-y-auto px-6 py-5 bg-white">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 text-[#0D9488] animate-spin" />
              <p className="text-xs font-medium">Buscando el pasaje exacto en las transcripciones...</p>
            </div>
          ) : sessions.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2 text-slate-500 px-6">
              <FileText className="w-7 h-7 text-slate-300" />
              <p className="text-xs font-semibold text-slate-700">
                No hay transcripciones guardadas para este cliente todavía.
              </p>
              <p className="text-[11px] text-slate-400">
                Cuando grabes o subas sesiones de audio, podrás navegar directamente al fragmento exacto aquí.
              </p>
            </div>
          ) : (
            <div className="text-[13px] text-slate-700 leading-7 whitespace-pre-wrap font-sans selection:bg-teal-100">
              {beforeText}
              {hasHighlight && (
                <mark
                  ref={matchRef}
                  className="bg-amber-200/95 text-slate-950 px-1.5 py-0.5 rounded-md font-semibold ring-2 ring-[#0D9488]/45 shadow-xs scroll-mt-24"
                >
                  {highlightText}
                </mark>
              )}
              {afterText}
            </div>
          )}
        </div>

        {/* Subtle Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
          <span>Presioná <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px]">Esc</kbd> para cerrar</span>
          <span className="font-semibold text-[#0D9488]">Powered by Grow Labs</span>
        </div>
      </aside>
    </div>,
    document.body
  );
};
