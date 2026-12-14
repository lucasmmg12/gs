import { createStore, set, values, del } from 'idb-keyval';
import { supabase } from './supabase';

export interface AudioChunkRecord {
  id: string; // `client_${clientId}_session_${sessionId}_chunk_${chunkIndex}`
  clientId: string; // ID único e inmutable del cliente (id_cliente)
  sessionId: string;
  chunkIndex: number;
  timestamp: number;
  activeQuestionId?: string | number;
  activeQuestionTitle?: string;
  blob: Blob;
  sizeBytes: number;
  uploaded: boolean;
  storagePath?: string;
  transcribed?: boolean;
  transcription?: string;
  error?: string;
  isCloudWindow?: boolean;
}

// Dedicated IndexedDB store for audio chunks to avoid data loss during >1h meetings
const audioDbStore = createStore('gs_recording_db', 'interview_chunks');

/**
 * Detects the optimal supported audio MIME type and file extension for the current browser/OS.
 * Fully compatible with iOS Safari (which requires audio/mp4 or audio/aac) and Android/Chrome (audio/webm).
 */
export function getCompatibleAudioMimeType(): { mimeType: string | undefined; extension: string } {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: undefined, extension: 'mp4' };
  }

  const candidates = [
    { mime: 'audio/webm;codecs=opus', ext: 'webm' },
    { mime: 'audio/webm', ext: 'webm' },
    { mime: 'audio/mp4', ext: 'mp4' },
    { mime: 'audio/aac', ext: 'aac' },
    { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mime: 'audio/wav', ext: 'wav' }
  ];

  for (const cand of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(cand.mime)) {
        return { mimeType: cand.mime, extension: cand.ext };
      }
    } catch {
      // Ignore checks if browser errors on specific string
    }
  }

  // Fallback: let the browser pick its default without specifying mimeType (essential for iOS Safari)
  return { mimeType: undefined, extension: 'mp4' };
}

/**
 * Persists a 15-30s chunk to IndexedDB immediately, strictly indexed by clientId.
 * Guaranteed against browser crashes or network loss.
 */
export async function saveLocalChunk(
  clientId: string,
  sessionId: string,
  chunkIndex: number,
  blob: Blob,
  activeQuestionId?: string | number,
  activeQuestionTitle?: string
): Promise<AudioChunkRecord> {
  const record: AudioChunkRecord = {
    id: `client_${clientId}_session_${sessionId}_chunk_${chunkIndex}`,
    clientId,
    sessionId,
    chunkIndex,
    timestamp: Date.now(),
    activeQuestionId,
    activeQuestionTitle,
    blob,
    sizeBytes: blob.size,
    uploaded: false
  };

  await set(record.id, record, audioDbStore);
  return record;
}

/**
 * Uploads a chunk to Supabase Storage 'gobernanza_audios' under client-isolated directory.
 * Path format: gobernanza_audios/${clientId}/${sessionId}/chunk_XXXX.[webm|mp4]
 */
export async function uploadChunkToStorage(
  record: AudioChunkRecord
): Promise<{ success: boolean; storagePath?: string; error?: string }> {
  try {
    const isMp4 = record.blob.type.includes('mp4') || record.blob.type.includes('aac');
    const ext = isMp4 ? 'mp4' : 'webm';
    const storagePath = `${record.clientId}/${record.sessionId}/chunk_${String(record.chunkIndex).padStart(4, '0')}.${ext}`;
    const contentType = record.blob.type || (isMp4 ? 'audio/mp4' : 'audio/webm;codecs=opus');

    const { error: uploadErr } = await supabase.storage
      .from('gobernanza_audios')
      .upload(storagePath, record.blob, {
        contentType,
        upsert: true
      });

    if (uploadErr) {
      console.warn(`[AudioChunker] Chunk ${record.chunkIndex} upload failed:`, uploadErr.message);
      record.uploaded = false;
      record.error = uploadErr.message;
      await set(record.id, record, audioDbStore);
      return { success: false, error: uploadErr.message };
    }

    record.uploaded = true;
    record.storagePath = storagePath;
    record.error = undefined;
    await set(record.id, record, audioDbStore);
    return { success: true, storagePath };
  } catch (err: any) {
    record.uploaded = false;
    record.error = err?.message || 'Error de red';
    await set(record.id, record, audioDbStore);
    return { success: false, error: record.error };
  }
}

export const CLOUD_WINDOW_INDEX_OFFSET = 100000;

/**
 * Retrieves all stored chunks for a given session sorted by chunkIndex.
 */
export async function getSessionChunks(sessionId: string, clientId?: string): Promise<AudioChunkRecord[]> {
  try {
    const all = await values<AudioChunkRecord>(audioDbStore);
    return (all || [])
      .filter(item => item && item.sessionId === sessionId && (!clientId || item.clientId === clientId))
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
  } catch (err) {
    console.error('[AudioChunker] Failed to read chunks from IndexedDB:', err);
    return [];
  }
}

/**
 * Retrieves only raw sequential MediaRecorder slices (excludes 20s cloud window copies >= 100000).
 */
export async function getRawSessionChunks(sessionId: string, clientId?: string): Promise<AudioChunkRecord[]> {
  const all = await getSessionChunks(sessionId, clientId);
  return all.filter(c => !c.isCloudWindow && c.chunkIndex < CLOUD_WINDOW_INDEX_OFFSET);
}

/**
 * Retrieves any 20s cloud window chunks (>= 100000) that were saved locally in IndexedDB
 * during offline/sleep/crash and have not yet been uploaded to Supabase.
 */
export async function getPendingCloudWindowChunks(sessionId: string, clientId?: string): Promise<AudioChunkRecord[]> {
  const all = await getSessionChunks(sessionId, clientId);
  return all.filter(c => (c.isCloudWindow || c.chunkIndex >= CLOUD_WINDOW_INDEX_OFFSET) && !c.uploaded);
}

/**
 * Attempts to re-upload any pending/un-uploaded chunks for the session.
 */
export async function syncPendingChunks(
  sessionId: string,
  clientId?: string,
  onProgress?: (synced: number, total: number) => void
): Promise<{ total: number; synced: number; failed: number }> {
  const chunks = await getSessionChunks(sessionId, clientId);
  const pending = chunks.filter(c => !c.uploaded);
  let synced = 0;
  let failed = 0;

  for (let i = 0; i < pending.length; i++) {
    const chunk = pending[i];
    const res = await uploadChunkToStorage(chunk);
    if (res.success) {
      synced++;
    } else {
      failed++;
    }
    if (onProgress) {
      onProgress(synced, pending.length);
    }
  }

  return { total: pending.length, synced, failed };
}

/**
 * Combines all raw recorded chunks into a single monolithic Blob for final playback or backup download.
 * Uses only raw slices (< 100000) so 20s cloud window copies never duplicate or corrupt the audio stream.
 */
export async function compileSessionAudioBlob(sessionId: string, clientId?: string): Promise<Blob> {
  const rawChunks = await getRawSessionChunks(sessionId, clientId);
  const chunks = rawChunks.length > 0 ? rawChunks : await getSessionChunks(sessionId, clientId);
  if (chunks.length === 0) {
    throw new Error('No chunks found for session ' + sessionId);
  }
  const blobParts = chunks.map(c => c.blob);
  const primaryType = chunks[0]?.blob?.type || 'audio/webm;codecs=opus';
  return new Blob(blobParts, { type: primaryType });
}

/**
 * Clears session chunks from IndexedDB after successful processing.
 */
export async function clearSessionChunks(sessionId: string, clientId?: string): Promise<void> {
  const chunks = await getSessionChunks(sessionId, clientId);
  for (const c of chunks) {
    await del(c.id, audioDbStore);
  }
}

/**
 * Sends an audio chunk to the Supabase Edge Function 'transcribe-chunk' for live Whisper
 * transcription and real-time database persistence in 'gobernanza_audio_chunks' & 'gobernanza_entrevistas'.
 */
export async function sendChunkToEdgeTranscriber(
  record: AudioChunkRecord,
  meta?: {
    questionId?: string;
    questionTitle?: string;
    meetingTitle?: string;
    durationSeconds?: number;
  }
): Promise<{
  success: boolean;
  transcription?: string;
  accumulatedTranscript?: string;
  storagePath?: string;
  error?: string;
}> {
  try {
    const rawType = (record.blob.type || '').toLowerCase();
    const isWav = rawType.includes('wav');
    const isMp4 = rawType.includes('mp4') || rawType.includes('m4a') || rawType.includes('aac');
    const isMp3 = rawType.includes('mpeg') || rawType.includes('mp3');
    const ext = isWav ? 'wav' : isMp4 ? 'm4a' : isMp3 ? 'mp3' : 'webm';
    const formData = new FormData();
    formData.append('file', record.blob, `chunk_${record.chunkIndex}.${ext}`);
    formData.append('sessionId', record.sessionId);
    formData.append('clientId', record.clientId);
    formData.append('chunkIndex', String(record.chunkIndex));
    
    if (record.storagePath) {
      formData.append('storagePath', record.storagePath);
    }
    if (meta?.questionId || record.activeQuestionId) {
      formData.append('questionId', String(meta?.questionId || record.activeQuestionId));
    }
    if (meta?.questionTitle || record.activeQuestionTitle) {
      formData.append('questionTitle', meta?.questionTitle || record.activeQuestionTitle || '');
    }
    if (meta?.meetingTitle) {
      formData.append('meetingTitle', meta.meetingTitle);
    }
    if (meta?.durationSeconds) {
      formData.append('durationSeconds', String(meta.durationSeconds));
    }

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

    const res = await fetch(`${supabaseUrl}/functions/v1/transcribe-chunk`, {
      method: 'POST',
      headers: {
        'apikey': anonKey,
        'Authorization': `Bearer ${anonKey}`
      },
      body: formData
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Edge error HTTP ${res.status}: ${errText}`);
    }

    const data = await res.json();
    
    record.transcribed = true;
    record.transcription = data.transcription || '';
    if (data.storagePath) {
      record.storagePath = data.storagePath;
      record.uploaded = true;
    }
    await set(record.id, record, audioDbStore);

    return {
      success: true,
      transcription: data.transcription || '',
      accumulatedTranscript: data.accumulatedTranscript || '',
      storagePath: data.storagePath
    };
  } catch (err: any) {
    console.warn(`[AudioChunker] sendChunkToEdgeTranscriber failed for chunk ${record.chunkIndex}:`, err.message);
    return {
      success: false,
      error: err.message || 'Error de transcripción en Edge Function'
    };
  }
}
