import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { requestScreenWakeLock, releaseScreenWakeLock } from './wakeLock';
import {
  saveLocalChunk,
  uploadChunkToStorage,
  compileSessionAudioBlob,
  getRawSessionChunks,
  getPendingCloudWindowChunks,
  CLOUD_WINDOW_INDEX_OFFSET,
  sendChunkToEdgeTranscriber,
  getCompatibleAudioMimeType,
} from './audioChunker';
import { WhisperLiveStreamer, type LiveStreamStatus } from './whisperLiveStream';

export type PersistentRecorderStatus = 'idle' | 'starting' | 'recording' | 'paused';

export interface PersistentSessionSnapshot {
  sessionId: string;
  clientId: string;
  clientName: string;
  meetingTitle: string;
  meetingType: string;
  status: PersistentRecorderStatus;
  duration: number;
  chunksCount: number;
  syncedChunks: number;
  pendingCloudWindows: number;
  isOnline: boolean;
  liveTranscript: string;
  interimText: string;
  streamStatus: LiveStreamStatus;
  micError: string | null;
  compiledAudioUrl: string | null;
  lastSavedAt: string | null;
}

/**
 * Extracts the EBML + Segment + Tracks header from WebM chunk #0 (everything up to the first Cluster 0x1F 0x43 0xB6 0x75).
 * Prepending these header bytes to subsequent MediaRecorder slices turns every 20s window into a 100% valid,
 * standalone WebM file accepted by OpenAI Whisper / gpt-4o-transcribe.
 */
async function extractWebmHeaderBytes(firstChunk: Blob): Promise<Uint8Array | null> {
  try {
    const ab = await firstChunk.arrayBuffer();
    const u8 = new Uint8Array(ab);
    // WebM must start with EBML ID: 1A 45 DF A3
    if (u8.length < 32 || u8[0] !== 0x1a || u8[1] !== 0x45 || u8[2] !== 0xdf || u8[3] !== 0xa3) {
      return null;
    }
    // Search for first Cluster ID: 1F 43 B6 75
    for (let i = 4; i < u8.length - 4; i++) {
      if (u8[i] === 0x1f && u8[i + 1] === 0x43 && u8[i + 2] === 0xb6 && u8[i + 3] === 0x75) {
        return u8.slice(0, i);
      }
    }
    return null;
  } catch {
    return null;
  }
}

interface PersistedDraftPayload {
  sessionId: string;
  clientId: string;
  clientName: string;
  meetingTitle: string;
  meetingType: string;
  duration: number;
  chunksCount: number;
  syncedChunks: number;
  liveTranscript: string;
  updatedAt: string;
}

const DRAFT_PREFIX = 'gs_recording_draft_v2_';

function getDraftKey(clientId: string): string {
  return `${DRAFT_PREFIX}${clientId}`;
}

class PersistentRecordingManager {
  private state: PersistentSessionSnapshot = {
    sessionId: crypto.randomUUID(),
    clientId: '',
    clientName: '',
    meetingTitle: '',
    meetingType: 'diagnostico',
    status: 'idle',
    duration: 0,
    chunksCount: 0,
    syncedChunks: 0,
    pendingCloudWindows: 0,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    liveTranscript: '',
    interimText: '',
    streamStatus: 'idle',
    micError: null,
    compiledAudioUrl: null,
    lastSavedAt: null,
  };

  private listeners = new Set<() => void>();
  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private liveStreamer: WhisperLiveStreamer | null = null;
  private realtimeChannel: any = null;
  private tickTimer: any = null;
  private cloudSyncTimer: any = null;
  private retryTimer: any = null;
  private chunkIndex = 0;

  // Rolling 20s valid WebM window buffer + offline retry queue (zero lost audio!)
  private webmHeaderBytes: Uint8Array | null = null;
  private windowBlobs: Blob[] = [];
  private windowSeqIndex = 0;
  private activeMimeType = 'audio/webm;codecs=opus';
  private pendingCloudQueue: Array<{
    record: Awaited<ReturnType<typeof saveLocalChunk>>;
    meetingTitle: string;
    durationSeconds: number;
  }> = [];
  private isDrainingQueue = false;

  // Wall-clock accurate timing + OS sleep/suspend gap detector
  private baseDurationSeconds = 0;
  private segmentStartMs: number | null = null;
  private lastTickMs: number | null = null;
  private isIntentionalStop = false;
  private globalsRegistered = false;

  constructor() {
    this.registerBrowserLifecycleGuards();
  }

  private registerBrowserLifecycleGuards() {
    if (this.globalsRegistered || typeof window === 'undefined') return;
    this.globalsRegistered = true;

    const persistBeforeSuspend = () => {
      if (this.state.status === 'recording') {
        this.recalculateWallClockDuration();
        this.flushActiveMediaRecorderBuffer();
        if (this.windowBlobs.length > 0 && this.state.clientId && this.state.sessionId) {
          void this.flushCloudWindow(this.state.clientId, this.state.sessionId);
        }
        this.saveDraftLocally();
        void this.syncDraftToSupabase('recording');
      } else if (this.state.liveTranscript.trim() || this.state.duration > 0) {
        this.saveDraftLocally();
      }
    };

    // 1. Flush audio chunk & persist draft whenever user switches browser tabs, minimizes, or OS sleeps
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        persistBeforeSuspend();
      } else if (document.visibilityState === 'visible') {
        if (this.audioContext?.state === 'suspended') {
          this.audioContext.resume().catch(() => {});
        }
        if (this.state.status === 'recording') {
          void this.checkRecorderHealthAfterWake('visibilitychange');
        }
        void this.drainPendingCloudQueue();
      }
    });

    // 2. Chrome Page Lifecycle API (fires right before OS freezes tab / enters sleep, and on resume)
    document.addEventListener('freeze', () => {
      persistBeforeSuspend();
    });
    document.addEventListener('resume', () => {
      if (this.audioContext?.state === 'suspended') {
        this.audioContext.resume().catch(() => {});
      }
      if (this.state.status === 'recording') {
        void this.checkRecorderHealthAfterWake('resume');
      }
      void this.drainPendingCloudQueue();
    });

    window.addEventListener('pagehide', () => {
      persistBeforeSuspend();
    });

    // 3. Network reconnect watcher: immediately drain any offline-buffered 20s audio windows to Supabase!
    window.addEventListener('online', () => {
      this.setState({ isOnline: true });
      void this.drainPendingCloudQueue();
      if (this.state.status === 'recording' || this.state.status === 'paused') {
        void this.syncDraftToSupabase(this.state.status === 'recording' ? 'recording' : 'paused');
      }
    });
    window.addEventListener('offline', () => {
      this.setState({ isOnline: false });
    });

    // 4. Warn & flush if user accidentally reloads/closes browser tab while recording
    window.addEventListener('beforeunload', (e) => {
      if (this.state.status === 'recording') {
        persistBeforeSuspend();
        e.preventDefault();
        e.returnValue = 'Hay una grabación de sesión en curso. Tu avance ya fue respaldado, ¿deseas salir?';
      } else if (this.state.liveTranscript.trim() || this.state.duration > 0) {
        this.saveDraftLocally();
      }
    });
  }

  /**
   * Detects OS sleep/hibernation wake-up, compensates wall-clock gap so duration isn't inflated
   * with sleeping minutes, re-acquires Wake Lock & AudioContext, and safely pauses with a clear
   * recovery notice if the OS killed the microphone hardware during sleep.
   */
  public async checkRecorderHealthAfterWake(source: 'tick' | 'visibilitychange' | 'resume' = 'visibilitychange') {
    if (this.state.status !== 'recording') return;

    const now = Date.now();
    let sleepGapSec = 0;
    if (this.lastTickMs !== null) {
      const gapMs = now - this.lastTickMs;
      // A >15s gap between 1s ticks indicates OS sleep/suspension or deep tab freeze
      if (gapMs > 15000) {
        sleepGapSec = Math.floor((gapMs - 1000) / 1000);
        if (this.segmentStartMs !== null) {
          this.segmentStartMs += gapMs - 1000;
        }
      }
    }
    this.lastTickMs = now;

    // Re-acquire Screen Wake Lock & resume AudioContext
    void requestScreenWakeLock();
    if (this.audioContext?.state === 'suspended') {
      await this.audioContext.resume().catch(() => {});
    }

    const tracks = this.mediaStream?.getAudioTracks() || [];
    const hasDeadTrack = tracks.length === 0 || tracks.some((t) => t.readyState === 'ended');
    const recorderDead = !this.mediaRecorder || this.mediaRecorder.state !== 'recording';

    if (hasDeadTrack || recorderDead) {
      const sleepText =
        sleepGapSec > 0
          ? `El equipo entró en modo reposo (~${sleepGapSec >= 60 ? `${Math.round(sleepGapSec / 60)} min` : `${sleepGapSec}s`}) y el sistema operativo detuvo el micrófono.`
          : 'El sistema operativo interrumpió el micrófono tras la suspensión.';
      await this.pauseRecording(
        `${sleepText} Todo el audio previo quedó respaldado localmente y en Supabase. Pulsá "Continuar Grabación" para seguir donde dejaste.`
      );
      return;
    }

    // Hardware survived sleep! Flush buffer, sync draft & drain any queued cloud chunks immediately
    this.flushActiveMediaRecorderBuffer();
    this.saveDraftLocally();
    void this.syncDraftToSupabase('recording');
    void this.drainPendingCloudQueue();

    if (sleepGapSec > 0 && source !== 'tick') {
      console.info(`[PersistentRecorder] Recovered from OS sleep (${sleepGapSec}s) with live mic intact.`);
    }
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public getSnapshot = (): PersistentSessionSnapshot => {
    return this.state;
  };

  public getAnalyserNode(): AnalyserNode | null {
    return this.analyser;
  }

  private setState(patch: Partial<PersistentSessionSnapshot>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private recalculateWallClockDuration() {
    if (this.segmentStartMs !== null) {
      const elapsed = Math.max(0, Math.floor((Date.now() - this.segmentStartMs) / 1000));
      const total = this.baseDurationSeconds + elapsed;
      if (total !== this.state.duration) {
        this.setState({ duration: total });
      }
    }
  }

  private flushActiveMediaRecorderBuffer() {
    try {
      if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
        this.mediaRecorder.requestData();
      }
    } catch {
      // Ignore if browser doesn't need manual flush at this ms
    }
  }

  public saveDraftLocally() {
    if (!this.state.clientId) return;
    if (!this.state.liveTranscript.trim() && this.state.duration === 0 && this.state.chunksCount === 0) {
      return;
    }
    const nowIso = new Date().toISOString();
    const payload: PersistedDraftPayload = {
      sessionId: this.state.sessionId,
      clientId: this.state.clientId,
      clientName: this.state.clientName,
      meetingTitle: this.state.meetingTitle,
      meetingType: this.state.meetingType,
      duration: this.state.duration,
      chunksCount: this.state.chunksCount,
      syncedChunks: this.state.syncedChunks,
      liveTranscript: this.state.liveTranscript,
      updatedAt: nowIso,
    };
    try {
      localStorage.setItem(getDraftKey(this.state.clientId), JSON.stringify(payload));
      if (this.state.lastSavedAt !== nowIso) {
        this.state = { ...this.state, lastSavedAt: nowIso };
      }
    } catch (err) {
      console.warn('[PersistentRecorder] Local draft save warning:', err);
    }
  }

  public clearClientDraft(clientId: string) {
    try {
      localStorage.removeItem(getDraftKey(clientId));
    } catch {
      // Ignore
    }
  }

  /**
   * Syncs live session metadata & transcript to Supabase gobernanza_entrevistas.
   * Always uses DB-valid estado='grabando' (never 'en_pausa', which violates gobernanza_entrevistas_estado_check)
   * and tracks pause state via live_status='recording'|'paused'.
   */
  public async syncDraftToSupabase(liveState: 'recording' | 'paused' = 'paused') {
    if (!this.state.clientId || !this.state.sessionId) return;
    const text = (this.state.liveTranscript + (this.state.interimText ? ` ${this.state.interimText}` : '')).trim();
    if (!text && this.state.duration === 0 && liveState === 'paused') return;

    try {
      const { error } = await (supabase.from('gobernanza_entrevistas') as any).upsert(
        {
          id: this.state.sessionId,
          client_id: this.state.clientId,
          meeting_type: this.state.meetingType || 'diagnostico',
          titulo: this.state.meetingTitle || `Sesión - ${this.state.clientName}`,
          estado: 'grabando',
          live_status: liveState,
          duracion_segundos: this.state.duration,
          transcripcion_raw: text,
          transcripcion: text,
        },
        { onConflict: 'id' }
      );
      if (error) {
        console.warn('[PersistentRecorder] Cloud draft sync error:', error.message);
      }
    } catch (err) {
      console.warn('[PersistentRecorder] Cloud draft sync notice:', err);
    }
  }

  /**
   * Flushes accumulated 4s slices into a standalone, header-valid WebM/MP4 audio window
   * and enqueues it for real-time transcription & Supabase persistence.
   */
  private async flushCloudWindow(clientId: string, sessionId: string) {
    if (this.windowBlobs.length === 0) return;
    const blobs = this.windowBlobs.splice(0, this.windowBlobs.length);
    const windowIdx = this.windowSeqIndex++;
    const approxDur = Math.max(4, blobs.length * 4);

    const parts: BlobPart[] = [];
    // Prepend valid EBML header on windows >= 1 so Whisper/gpt-4o-transcribe decodes 100% of windows!
    if (windowIdx > 0 && this.webmHeaderBytes) {
      parts.push(this.webmHeaderBytes as unknown as BlobPart);
    }
    for (const b of blobs) parts.push(b);

    const validWindowBlob = new Blob(parts, { type: this.activeMimeType || blobs[0]?.type || 'audio/webm;codecs=opus' });
    const record = await saveLocalChunk(
      clientId,
      sessionId,
      CLOUD_WINDOW_INDEX_OFFSET + windowIdx, // distinct key namespace in IndexedDB from 4s raw backup chunks
      validWindowBlob,
      undefined,
      this.state.meetingTitle || 'Relevamiento Integral 103 Preguntas'
    );
    // Keep sequential cloud index separate from raw slices while preserving IndexedDB id & cloud flag
    const cloudRecord = { ...record, chunkIndex: windowIdx, isCloudWindow: true };

    this.pendingCloudQueue.push({
      record: cloudRecord,
      meetingTitle: this.state.meetingTitle || `Sesión - ${this.state.clientName}`,
      durationSeconds: approxDur,
    });
    this.setState({ pendingCloudWindows: this.pendingCloudQueue.length });
    void this.drainPendingCloudQueue();
  }

  /**
   * Drains pending 20s audio windows to Supabase Edge Function (transcribe-chunk) in strict order.
   * Retains failed items in queue so temporary Wi-Fi drops NEVER lose audio!
   */
  private async drainPendingCloudQueue() {
    if (this.isDrainingQueue || this.pendingCloudQueue.length === 0) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    this.isDrainingQueue = true;
    try {
      while (this.pendingCloudQueue.length > 0) {
        const nextItem = this.pendingCloudQueue[0];
        const res = await sendChunkToEdgeTranscriber(nextItem.record, {
          questionId: '',
          questionTitle: 'Grabación en Vivo',
          meetingTitle: nextItem.meetingTitle,
          durationSeconds: nextItem.durationSeconds,
        });

        if (res.success) {
          this.pendingCloudQueue.shift();
          this.setState({
            syncedChunks: this.state.syncedChunks + 1,
            pendingCloudWindows: this.pendingCloudQueue.length,
          });
          if (res.transcription?.trim()) {
            this.appendTranscriptSegment(res.transcription.trim());
          }
        } else {
          // Try raw storage backup so audio binary is safely in Supabase even if Whisper has a transient error
          const up = await uploadChunkToStorage(nextItem.record);
          if (up.success) {
            this.pendingCloudQueue.shift();
            this.setState({
              syncedChunks: this.state.syncedChunks + 1,
              pendingCloudWindows: this.pendingCloudQueue.length,
            });
          } else {
            // Network down — stop draining and retry on 'online' or next 30s retry tick
            break;
          }
        }
      }
    } finally {
      this.isDrainingQueue = false;
    }
  }

  /**
   * Initializes or restores a client's active/paused session when entering ClientMeetingSession.
   * Never interrupts an active recording!
   */
  public async ensureClientContext(params: {
    clientId: string;
    clientName: string;
    defaultTitle: string;
    meetingType: string;
  }): Promise<void> {
    // If currently recording for ANY client, do not clobber the active mic session!
    if (this.state.status === 'recording' || this.state.status === 'starting') {
      return;
    }

    // If already loaded in memory for this exact client with content, keep it!
    if (
      this.state.clientId === params.clientId &&
      (this.state.duration > 0 || this.state.liveTranscript.trim().length > 0 || this.state.chunksCount > 0)
    ) {
      return;
    }

    // Check if there is a saved local draft for this client
    try {
      const raw = localStorage.getItem(getDraftKey(params.clientId));
      if (raw) {
        const draft: PersistedDraftPayload = JSON.parse(raw);
        if (draft && draft.sessionId && (draft.liveTranscript?.trim() || draft.duration > 0 || draft.chunksCount > 0)) {
          const existingChunks = await getRawSessionChunks(draft.sessionId, params.clientId);
          const pendingWindows = await getPendingCloudWindowChunks(draft.sessionId, params.clientId);
          this.chunkIndex = existingChunks.length > 0 ? existingChunks[existingChunks.length - 1].chunkIndex + 1 : draft.chunksCount || 0;
          this.baseDurationSeconds = draft.duration || 0;
          this.segmentStartMs = null;

          // Re-enqueue any 20s windows that were saved locally before a crash/sleep/offline drop
          if (pendingWindows.length > 0) {
            for (const win of pendingWindows) {
              const alreadyQueued = this.pendingCloudQueue.some((q) => q.record.id === win.id);
              if (!alreadyQueued) {
                this.pendingCloudQueue.push({
                  record: { ...win, chunkIndex: Math.max(0, win.chunkIndex - CLOUD_WINDOW_INDEX_OFFSET) },
                  meetingTitle: draft.meetingTitle || params.defaultTitle,
                  durationSeconds: 20,
                });
              }
            }
            void this.drainPendingCloudQueue();
          }

          let previewUrl: string | null = null;
          if (existingChunks.length > 0) {
            try {
              const blob = await compileSessionAudioBlob(draft.sessionId, params.clientId);
              if (blob.size > 0) previewUrl = URL.createObjectURL(blob);
            } catch {
              // Ignore preview compile error
            }
          }

          this.setState({
            sessionId: draft.sessionId,
            clientId: params.clientId,
            clientName: params.clientName,
            meetingTitle: draft.meetingTitle || params.defaultTitle,
            meetingType: draft.meetingType || params.meetingType,
            status: 'paused',
            duration: draft.duration || 0,
            chunksCount: Math.max(draft.chunksCount || 0, existingChunks.length),
            syncedChunks: draft.syncedChunks || existingChunks.filter((c) => c.uploaded).length,
            liveTranscript: draft.liveTranscript || '',
            interimText: '',
            streamStatus: 'idle',
            micError: null,
            compiledAudioUrl: previewUrl,
            lastSavedAt: draft.updatedAt || null,
          });
          return;
        }
      }
    } catch (e) {
      console.warn('[PersistentRecorder] Draft restore notice:', e);
    }

    // Also check Supabase for any unfinished ('grabando') session for this client
    try {
      const { data: openSession } = await (supabase.from('gobernanza_entrevistas') as any)
        .select('*')
        .eq('client_id', params.clientId)
        .eq('estado', 'grabando')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (openSession && (openSession.transcripcion || openSession.transcripcion_raw || openSession.duracion_segundos > 0)) {
        const existingChunks = await getRawSessionChunks(openSession.id, params.clientId);
        this.chunkIndex = existingChunks.length > 0 ? existingChunks[existingChunks.length - 1].chunkIndex + 1 : 0;
        this.baseDurationSeconds = openSession.duracion_segundos || 0;
        this.segmentStartMs = null;

        this.setState({
          sessionId: openSession.id,
          clientId: params.clientId,
          clientName: params.clientName,
          meetingTitle: openSession.titulo || params.defaultTitle,
          meetingType: openSession.meeting_type || params.meetingType,
          status: 'paused',
          duration: openSession.duracion_segundos || 0,
          chunksCount: existingChunks.length,
          syncedChunks: existingChunks.filter((c) => c.uploaded).length,
          liveTranscript: openSession.transcripcion || openSession.transcripcion_raw || '',
          interimText: '',
          streamStatus: 'idle',
          micError: null,
          compiledAudioUrl: null,
          lastSavedAt: openSession.created_at || null,
        });
        this.saveDraftLocally();
        return;
      }
    } catch {
      // Ignore network error
    }

    // Otherwise initialize a clean idle session for this client
    this.chunkIndex = 0;
    this.baseDurationSeconds = 0;
    this.segmentStartMs = null;
    this.setState({
      sessionId: crypto.randomUUID(),
      clientId: params.clientId,
      clientName: params.clientName,
      meetingTitle: params.defaultTitle,
      meetingType: params.meetingType,
      status: 'idle',
      duration: 0,
      chunksCount: 0,
      syncedChunks: 0,
      liveTranscript: '',
      interimText: '',
      streamStatus: 'idle',
      micError: null,
      compiledAudioUrl: null,
      lastSavedAt: null,
    });
  }

  /**
   * Loads any historical or paused session so the consultant can continue recording on top of it!
   */
  public async loadExistingSessionToContinue(session: {
    id: string;
    clientId: string;
    clientName: string;
    title: string;
    meetingType?: string;
    transcript?: string;
    durationSeconds?: number;
  }): Promise<void> {
    if (this.state.status === 'recording') {
      await this.pauseRecording();
    }

    const existingChunks = await getRawSessionChunks(session.id, session.clientId);
    this.chunkIndex = existingChunks.length > 0 ? existingChunks[existingChunks.length - 1].chunkIndex + 1 : 0;
    this.baseDurationSeconds = session.durationSeconds || 0;
    this.segmentStartMs = null;

    let previewUrl: string | null = null;
    if (existingChunks.length > 0) {
      try {
        const blob = await compileSessionAudioBlob(session.id, session.clientId);
        if (blob.size > 0) previewUrl = URL.createObjectURL(blob);
      } catch {
        // Ignore
      }
    }

    this.setState({
      sessionId: session.id,
      clientId: session.clientId,
      clientName: session.clientName,
      meetingTitle: session.title,
      meetingType: session.meetingType || 'diagnostico',
      status: 'paused',
      duration: session.durationSeconds || 0,
      chunksCount: existingChunks.length,
      syncedChunks: existingChunks.filter((c) => c.uploaded).length,
      liveTranscript: session.transcript || '',
      interimText: '',
      streamStatus: 'idle',
      micError: null,
      compiledAudioUrl: previewUrl,
      lastSavedAt: new Date().toISOString(),
    });
    this.saveDraftLocally();
  }

  public updateMeetingTitle(title: string) {
    this.setState({ meetingTitle: title });
    this.saveDraftLocally();
  }

  public updateTranscriptManually(text: string) {
    this.setState({ liveTranscript: text, interimText: '' });
    this.saveDraftLocally();
  }

  public appendTranscriptSegment(segment: string) {
    const clean = segment.trim();
    if (!clean) return;
    const prev = this.state.liveTranscript.trim();
    // Avoid duplicating exact tail sentences when Whisper & WebSpeech overlap
    if (prev.endsWith(clean)) return;
    const next = prev ? `${prev} ${clean}` : clean;
    this.setState({ liveTranscript: next });
    this.saveDraftLocally();
  }

  /**
   * Starts a new recording OR resumes/continues an existing paused conversation seamlessly!
   */
  public async startOrResumeRecording(params?: {
    clientId?: string;
    clientName?: string;
    meetingTitle?: string;
    meetingType?: string;
  }): Promise<void> {
    if (this.state.status === 'recording' || this.state.status === 'starting') return;

    const targetClientId = params?.clientId || this.state.clientId;
    const targetClientName = params?.clientName || this.state.clientName;

    // If switching from another paused client, reset context cleanly first
    const isContinuingSameClient = targetClientId === this.state.clientId;
    const activeSessionId = isContinuingSameClient && this.state.sessionId ? this.state.sessionId : crypto.randomUUID();
    const initialDuration = isContinuingSameClient ? this.state.duration : 0;
    const initialTranscript = isContinuingSameClient ? this.state.liveTranscript : '';

    const existingChunks = await getRawSessionChunks(activeSessionId, targetClientId);
    this.chunkIndex =
      existingChunks.length > 0
        ? existingChunks[existingChunks.length - 1].chunkIndex + 1
        : isContinuingSameClient
          ? this.state.chunksCount
          : 0;

    this.baseDurationSeconds = initialDuration;

    this.setState({
      sessionId: activeSessionId,
      clientId: targetClientId,
      clientName: targetClientName,
      meetingTitle: params?.meetingTitle || this.state.meetingTitle || `Sesión de Relevamiento - ${targetClientName}`,
      meetingType: params?.meetingType || this.state.meetingType || 'diagnostico',
      status: 'starting',
      duration: initialDuration,
      liveTranscript: initialTranscript,
      micError: null,
    });

    try {
      await requestScreenWakeLock();

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.mediaStream = stream;

      // Detect unexpected microphone hardware disconnect & preserve session cleanly!
      stream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (this.state.status === 'recording') {
            this.pauseRecording('El micrófono se desconectó. Todo tu audio y transcripción quedaron guardados; reconéctalo y pulsa "Continuar Grabación".');
          }
        };
      });

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      const analyser = audioCtx.createAnalyser();
      const source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);
      analyser.fftSize = 2048;
      this.audioContext = audioCtx;
      this.analyser = analyser;

      // Upsert active session in Supabase & subscribe to server-side Whisper chunks
      await this.syncDraftToSupabase('recording');

      try {
        if (this.realtimeChannel) {
          supabase.removeChannel(this.realtimeChannel);
        }
        const channel = supabase
          .channel(`realtime_session_${activeSessionId}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'gobernanza_audio_chunks',
              filter: `session_id=eq.${activeSessionId}`,
            },
            (payload: any) => {
              const chunkTrim = payload.new?.transcription?.trim();
              if (chunkTrim) {
                this.appendTranscriptSegment(chunkTrim);
              }
            }
          )
          .subscribe();
        this.realtimeChannel = channel;
      } catch (e) {
        console.warn('[PersistentRecorder] Realtime subscription notice:', e);
      }

      // Live Whisper / WebSpeech recognition
      try {
        const streamer = new WhisperLiveStreamer({
          clientId: targetClientId,
          sessionId: activeSessionId,
          language: 'es',
          onTranscript: (ev) => {
            if (ev.isFinal) {
              this.appendTranscriptSegment(ev.text);
              this.setState({ interimText: '' });
            } else {
              this.setState({ interimText: ev.text });
            }
          },
          onStatusChange: (st) => this.setState({ streamStatus: st }),
          onError: (err) => console.warn('[PersistentRecorder] Live streamer warning:', err.message),
        });
        this.liveStreamer = streamer;
        await streamer.start(stream);
      } catch (e) {
        console.warn('[PersistentRecorder] Streamer init warning:', e);
      }

      // MediaRecorder slicing every 4 seconds -> zero local data loss in IndexedDB,
      // and rolling 20s header-valid WebM/MP4 windows sent to Supabase Edge transcriber!
      const { mimeType } = getCompatibleAudioMimeType();
      this.activeMimeType = mimeType || 'audio/webm;codecs=opus';
      this.webmHeaderBytes = null;
      this.windowBlobs = [];
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      this.mediaRecorder = recorder;
      this.isIntentionalStop = false;

      recorder.onerror = () => {
        if (this.state.status === 'recording' && !this.isIntentionalStop) {
          void this.pauseRecording(
            'El grabador de audio detectó una interrupción del sistema. Todo el audio previo fue guardado; pulsá "Continuar Grabación" para retomar.'
          );
        }
      };

      recorder.onstop = () => {
        if (this.state.status === 'recording' && !this.isIntentionalStop) {
          void this.pauseRecording(
            'La grabación fue detenida por el sistema operativo (posible modo reposo). Todo tu avance fue respaldado; pulsá "Continuar Grabación".'
          );
        }
      };

      let sliceInThisSegment = 0;

      recorder.ondataavailable = async (e) => {
        if (e.data && e.data.size > 0) {
          const idx = this.chunkIndex++;
          const sliceNum = sliceInThisSegment++;

          // Capture WebM EBML header from the very first slice of this MediaRecorder instance
          if (sliceNum === 0) {
            this.webmHeaderBytes = await extractWebmHeaderBytes(e.data);
          }

          // 1. Immediate 4s local backup in IndexedDB (survives crash/power-loss)
          await saveLocalChunk(
            targetClientId,
            activeSessionId,
            idx,
            e.data,
            undefined,
            this.state.meetingTitle || 'Relevamiento Integral 103 Preguntas'
          );

          this.setState({ chunksCount: this.state.chunksCount + 1 });
          this.saveDraftLocally();

          // 2. Accumulate into 20s window (5 × 4s) and flush a header-valid audio file to Supabase!
          this.windowBlobs.push(e.data);
          if (this.windowBlobs.length >= 5) {
            void this.flushCloudWindow(targetClientId, activeSessionId);
          }
        }
      };

      // 4000ms timeslice guarantees frequent IndexedDB persistence even in background browser tabs
      recorder.start(4000);

      this.segmentStartMs = Date.now();
      this.lastTickMs = Date.now();
      this.setState({
        status: 'recording',
        micError: null,
      });
      this.saveDraftLocally();

      if (this.tickTimer) clearInterval(this.tickTimer);
      this.tickTimer = setInterval(() => {
        const now = Date.now();
        if (this.lastTickMs !== null && now - this.lastTickMs > 15000) {
          void this.checkRecorderHealthAfterWake('tick');
        } else {
          this.lastTickMs = now;
        }
        this.recalculateWallClockDuration();
        this.saveDraftLocally();
      }, 1000);

      if (this.cloudSyncTimer) clearInterval(this.cloudSyncTimer);
      this.cloudSyncTimer = setInterval(() => {
        this.syncDraftToSupabase('recording');
      }, 8000);

      if (this.retryTimer) clearInterval(this.retryTimer);
      this.retryTimer = setInterval(() => {
        void this.drainPendingCloudQueue();
      }, 30000);
    } catch (err: any) {
      console.error('[PersistentRecorder] Mic error:', err);
      this.setState({
        status: this.baseDurationSeconds > 0 || this.state.liveTranscript.trim() ? 'paused' : 'idle',
        micError:
          err?.message ||
          'No se pudo activar el micrófono. Verifica los permisos del navegador o sube un archivo de audio.',
      });
    }
  }

  /**
   * Pauses the active recording, flushes the final audio chunk into IndexedDB,
   * compiles playable audio so far, and keeps the session ready to CONTINUE at any time!
   */
  public async pauseRecording(customNotice?: string): Promise<Blob | null> {
    this.recalculateWallClockDuration();
    this.baseDurationSeconds = this.state.duration;
    this.segmentStartMs = null;

    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.cloudSyncTimer) {
      clearInterval(this.cloudSyncTimer);
      this.cloudSyncTimer = null;
    }
    if (this.retryTimer) {
      clearInterval(this.retryTimer);
      this.retryTimer = null;
    }

    // Flush any pending interim text into liveTranscript so nothing spoken in the last second is lost!
    if (this.state.interimText.trim()) {
      this.appendTranscriptSegment(this.state.interimText.trim());
    }

    if (this.liveStreamer) {
      const streamerTranscript = this.liveStreamer.stop();
      if (!this.state.liveTranscript.trim() && streamerTranscript.trim()) {
        this.appendTranscriptSegment(streamerTranscript.trim());
      }
      this.liveStreamer = null;
    }

    if (this.realtimeChannel) {
      supabase.removeChannel(this.realtimeChannel);
      this.realtimeChannel = null;
    }

    // Wait for MediaRecorder's final ondataavailable flush before compiling!
    this.isIntentionalStop = true;
    this.lastTickMs = null;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        const rec = this.mediaRecorder!;
        const timeout = setTimeout(() => resolve(), 900);
        rec.addEventListener(
          'stop',
          () => {
            clearTimeout(timeout);
            // Allow 120ms for async saveLocalChunk inside ondataavailable to finish
            setTimeout(() => resolve(), 120);
          },
          { once: true }
        );
        try {
          rec.stop();
        } catch {
          clearTimeout(timeout);
          resolve();
        }
      });
    }
    this.mediaRecorder = null;

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }

    if (this.audioContext) {
      try {
        await this.audioContext.close();
      } catch {
        // Ignore
      }
      this.audioContext = null;
      this.analyser = null;
    }

    releaseScreenWakeLock();

    let combinedBlob: Blob | null = null;
    let audioUrl = this.state.compiledAudioUrl;
    try {
      combinedBlob = await compileSessionAudioBlob(this.state.sessionId, this.state.clientId);
      if (combinedBlob && combinedBlob.size > 0) {
        audioUrl = URL.createObjectURL(combinedBlob);
      }
    } catch {
      // No binary chunks if transcript-only
    }

    this.setState({
      status: 'paused',
      interimText: '',
      streamStatus: 'idle',
      compiledAudioUrl: audioUrl,
      micError: customNotice || null,
    });

    // Flush any remaining <20s tail window to Supabase so the last seconds are never lost!
    if (this.windowBlobs.length > 0 && this.state.clientId && this.state.sessionId) {
      await this.flushCloudWindow(this.state.clientId, this.state.sessionId);
    }
    await this.drainPendingCloudQueue();

    this.saveDraftLocally();
    await this.syncDraftToSupabase('paused');
    return combinedBlob;
  }

  /**
   * Finalizes the session for automatic 103-question checkout & persists full audio_url in Supabase.
   */
  public async stopForFinalCheckout(): Promise<{
    sessionId: string;
    transcript: string;
    duration: number;
    combinedBlob: Blob | null;
  }> {
    let combinedBlob: Blob | null = null;
    if (this.state.status === 'recording') {
      combinedBlob = await this.pauseRecording();
    } else {
      await this.drainPendingCloudQueue();
      try {
        combinedBlob = await compileSessionAudioBlob(this.state.sessionId, this.state.clientId);
      } catch {
        combinedBlob = null;
      }
    }

    if (combinedBlob && combinedBlob.size > 0 && this.state.clientId) {
      const isMp4 = (combinedBlob.type || '').includes('mp4') || (combinedBlob.type || '').includes('aac');
      const ext = isMp4 ? 'mp4' : 'webm';
      const fullFileName = `${this.state.clientId}/${this.state.sessionId}_full.${ext}`;
      try {
        const { error: upErr } = await supabase.storage
          .from('gobernanza_audios')
          .upload(fullFileName, combinedBlob, {
            contentType: combinedBlob.type || (isMp4 ? 'audio/mp4' : 'audio/webm;codecs=opus'),
            upsert: true,
          });
        if (!upErr) {
          await (supabase.from('gobernanza_entrevistas') as any)
            .update({ audio_url: fullFileName })
            .eq('id', this.state.sessionId);
        }
      } catch (e) {
        console.warn('[PersistentRecorder] Full audio upload warning:', e);
      }
    }

    return {
      sessionId: this.state.sessionId,
      transcript: this.state.liveTranscript.trim(),
      duration: this.state.duration,
      combinedBlob,
    };
  }

  public markCheckoutCompleted(clientId: string) {
    this.clearClientDraft(clientId);
    if (this.state.clientId === clientId && this.state.status !== 'recording') {
      this.baseDurationSeconds = 0;
      this.segmentStartMs = null;
      this.chunkIndex = 0;
      this.setState({
        status: 'idle',
        interimText: '',
        micError: null,
      });
    }
  }

  /**
   * Starts a brand-new blank session (discarding or archiving the current draft).
   */
  public async startFreshBlankSession(params: {
    clientId: string;
    clientName: string;
    defaultTitle: string;
    meetingType: string;
  }) {
    if (this.state.status === 'recording') {
      await this.pauseRecording();
    }
    this.clearClientDraft(params.clientId);
    this.chunkIndex = 0;
    this.baseDurationSeconds = 0;
    this.segmentStartMs = null;

    this.setState({
      sessionId: crypto.randomUUID(),
      clientId: params.clientId,
      clientName: params.clientName,
      meetingTitle: params.defaultTitle,
      meetingType: params.meetingType,
      status: 'idle',
      duration: 0,
      chunksCount: 0,
      syncedChunks: 0,
      liveTranscript: '',
      interimText: '',
      streamStatus: 'idle',
      micError: null,
      compiledAudioUrl: null,
      lastSavedAt: null,
    });
  }
}

export const persistentRecorder = new PersistentRecordingManager();

export function usePersistentRecorder(): PersistentSessionSnapshot {
  return useSyncExternalStore(persistentRecorder.subscribe, persistentRecorder.getSnapshot);
}
