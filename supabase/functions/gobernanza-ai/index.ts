import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import OpenAI from 'https://esm.sh/openai@4.28.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const MODEL_CASCADE = [
  Deno.env.get('OPENAI_MODEL'),
  'gpt-5.5',
  'gpt-5.4',
  'gpt-5',
  'gpt-5-mini',
  'gpt-4.1',
  'gpt-4o'
].filter(Boolean) as string[];

const AUDIO_MODEL_CASCADE = [
  Deno.env.get('OPENAI_AUDIO_MODEL'),
  'gpt-4o-transcribe',
  'whisper-1'
].filter(Boolean) as string[];

interface EngineConfigRow {
  preferred_provider: 'openai' | 'anthropic';
  openai_model: string;
  anthropic_model: string;
  anthropic_api_key?: string | null;
}

interface TokenAuditContext {
  supabase: any;
  engineConfig?: EngineConfigRow | null;
  action: string;
  actionLabel: string;
  clientName?: string | null;
  organizationId?: string | null;
  detailSummary?: string | null;
  metadata?: Record<string, any>;
}

// USD per 1M tokens (input / output)
const MODEL_PRICING_PER_1M: Record<string, { in: number; out: number }> = {
  'gpt-5.5': { in: 2.5, out: 10.0 },
  'gpt-5.4': { in: 2.5, out: 10.0 },
  'gpt-5': { in: 1.25, out: 10.0 },
  'gpt-5-mini': { in: 0.25, out: 2.0 },
  'gpt-4.1': { in: 2.0, out: 8.0 },
  'gpt-4o': { in: 2.5, out: 10.0 },
  'gpt-4o-mini': { in: 0.15, out: 0.6 },
  'claude-sonnet-4-20250514': { in: 3.0, out: 15.0 },
  'claude-3-7-sonnet-20250219': { in: 3.0, out: 15.0 },
  'claude-3-7-sonnet-latest': { in: 3.0, out: 15.0 },
  'claude-3-5-sonnet-latest': { in: 3.0, out: 15.0 },
  'gpt-4o-transcribe': { in: 2.5, out: 10.0 },
  'whisper-1': { in: 1.5, out: 0.0 },
};

function estimateCostUsd(model: string, promptTokens: number, completionTokens: number): number {
  const rates = MODEL_PRICING_PER_1M[model] || { in: 2.5, out: 10.0 };
  return Number((((promptTokens / 1_000_000) * rates.in) + ((completionTokens / 1_000_000) * rates.out)).toFixed(6));
}

async function logTokenUsage(
  ctx: TokenAuditContext | undefined,
  usage: {
    provider: 'openai' | 'anthropic';
    model: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    durationMs: number;
  }
): Promise<void> {
  if (!ctx?.supabase) return;
  try {
    const cost = estimateCostUsd(usage.model, usage.promptTokens, usage.completionTokens);
    await ctx.supabase.from('ai_token_usage_logs').insert({
      organization_id: ctx.organizationId || null,
      client_name: ctx.clientName || null,
      provider: usage.provider,
      model: usage.model,
      action: ctx.action,
      action_label: ctx.actionLabel,
      detail_summary: ctx.detailSummary || null,
      prompt_tokens: usage.promptTokens,
      completion_tokens: usage.completionTokens,
      total_tokens: usage.totalTokens,
      estimated_cost_usd: cost,
      duration_ms: usage.durationMs,
      metadata: ctx.metadata || null,
    });
  } catch (err) {
    console.warn('[gobernanza-ai] Could not log token usage:', err);
  }
}

async function callAnthropicMessages(
  apiKey: string,
  model: string,
  messages: { role: string; content: string }[],
  expectJson: boolean
): Promise<{ content: string; inputTokens: number; outputTokens: number; modelUsed: string }> {
  const systemParts = messages.filter((m) => m.role === 'system').map((m) => m.content);
  const userMsgs = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));

  const systemText = expectJson
    ? `${systemParts.join('\n\n')}\n\nIMPORTANTE: Devuelve EXCLUSIVAMENTE JSON válido sin bloques markdown ni texto adicional.`
    : systemParts.join('\n\n');

  const modelCandidates = Array.from(
    new Set([model, 'claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-sonnet-20241022'].filter(Boolean))
  );

  let lastErr: any = null;
  for (const m of modelCandidates) {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: m,
        max_tokens: 8192,
        system: systemText,
        messages: userMsgs.length > 0 ? userMsgs : [{ role: 'user', content: 'Responde en JSON.' }],
      }),
    });

    if (resp.ok) {
      const data = await resp.json();
      let rawText = (data.content || [])
        .filter((b: any) => b.type === 'text')
        .map((b: any) => b.text)
        .join('\n')
        .trim();
      if (expectJson) {
        rawText = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
      }
      return {
        content: rawText,
        inputTokens: Number(data.usage?.input_tokens || 0),
        outputTokens: Number(data.usage?.output_tokens || 0),
        modelUsed: data.model || m,
      };
    } else {
      const errTxt = await resp.text();
      lastErr = new Error(`Anthropic HTTP ${resp.status}: ${errTxt.slice(0, 240)}`);
      if (resp.status === 401 || resp.status === 403) break; // Invalid key, don't retry other models
    }
  }
  throw lastErr || new Error('Anthropic API call failed');
}

async function createCompletionWithCascade(
  openai: OpenAI,
  params: Omit<Parameters<typeof openai.chat.completions.create>[0], 'model'>,
  ctx?: TokenAuditContext
): Promise<{ response: any; modelUsed: string; providerUsed: 'openai' | 'anthropic' }> {
  const startedAt = Date.now();
  const cfg = ctx?.engineConfig;
  const anthropicKey = cfg?.anthropic_api_key?.trim() || Deno.env.get('ANTHROPIC_API_KEY') || '';

  // 1. If Anthropic Claude is selected and API key is configured, call Claude first
  if (cfg?.preferred_provider === 'anthropic' && anthropicKey) {
    try {
      const expectJson = (params as any).response_format?.type === 'json_object';
      const claudeRes = await callAnthropicMessages(
        anthropicKey,
        cfg.anthropic_model || 'claude-sonnet-4-20250514',
        (params.messages || []) as any,
        expectJson
      );
      await logTokenUsage(ctx, {
        provider: 'anthropic',
        model: claudeRes.modelUsed,
        promptTokens: claudeRes.inputTokens,
        completionTokens: claudeRes.outputTokens,
        totalTokens: claudeRes.inputTokens + claudeRes.outputTokens,
        durationMs: Date.now() - startedAt,
      });
      return {
        response: {
          choices: [{ message: { content: claudeRes.content } }],
          usage: {
            prompt_tokens: claudeRes.inputTokens,
            completion_tokens: claudeRes.outputTokens,
            total_tokens: claudeRes.inputTokens + claudeRes.outputTokens,
          },
        },
        modelUsed: claudeRes.modelUsed,
        providerUsed: 'anthropic',
      };
    } catch (err: any) {
      console.warn('[gobernanza-ai] Claude falló, fallback a cascada OpenAI:', err?.message);
    }
  }

  // 2. OpenAI GPT-5 cascade (prioritizing user's selected OpenAI model)
  const prioritizedCascade = Array.from(
    new Set([cfg?.openai_model, ...MODEL_CASCADE].filter(Boolean))
  ) as string[];

  let lastError: any = null;
  for (const model of prioritizedCascade) {
    try {
      const response = await openai.chat.completions.create({
        ...params,
        model,
      } as any);
      const promptTokens = Number(response.usage?.prompt_tokens || 0);
      const completionTokens = Number(response.usage?.completion_tokens || 0);
      const totalTokens = Number(response.usage?.total_tokens || promptTokens + completionTokens);
      await logTokenUsage(ctx, {
        provider: 'openai',
        model,
        promptTokens,
        completionTokens,
        totalTokens,
        durationMs: Date.now() - startedAt,
      });
      return { response, modelUsed: model, providerUsed: 'openai' };
    } catch (err: any) {
      lastError = err;
      console.warn(`[gobernanza-ai] Model ${model} unavailable, trying next in cascade:`, err?.message);
    }
  }
  throw lastError || new Error('All AI models in cascade failed');
}

async function createTranscriptionWithCascade(
  openai: OpenAI,
  file: File,
  ctx?: TokenAuditContext
): Promise<{ text: string; modelUsed: string }> {
  const startedAt = Date.now();
  let lastError: any = null;
  for (const model of AUDIO_MODEL_CASCADE) {
    try {
      const response = await openai.audio.transcriptions.create({
        file,
        model,
        temperature: 0.1,
        language: 'es'
      });
      const text = response.text || '';
      // Estimate token equivalents for audio transcription auditing (~4 chars/token output + file size audio input)
      const estOutTokens = Math.max(50, Math.round(text.length / 4));
      const estInTokens = Math.max(100, Math.round((file.size || 0) / 1200));
      await logTokenUsage(ctx, {
        provider: 'openai',
        model,
        promptTokens: estInTokens,
        completionTokens: estOutTokens,
        totalTokens: estInTokens + estOutTokens,
        durationMs: Date.now() - startedAt,
      });
      return { text, modelUsed: model };
    } catch (err: any) {
      lastError = err;
      console.warn(`[gobernanza-ai] Audio model ${model} unavailable, trying fallback:`, err?.message);
    }
  }
  throw lastError || new Error('All audio transcription models failed');
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { action, payload } = await req.json();

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, supabaseKey);

    const openaiApiKey = Deno.env.get('OPENAI_API_KEY') || '';
    const openai = new OpenAI({ apiKey: openaiApiKey });

    // Load active AI engine configuration (OpenAI GPT-5 vs Anthropic Claude + API Key)
    let engineConfig: EngineConfigRow | null = null;
    try {
      const { data: cfgRow } = await supabase
        .from('ai_engine_config')
        .select('preferred_provider, openai_model, anthropic_model, anthropic_api_key')
        .eq('id', 'default')
        .maybeSingle();
      if (cfgRow) engineConfig = cfgRow as EngineConfigRow;
    } catch {
      // fallback to defaults
    }

    // Action 0: Test Anthropic Claude API Key directly
    if (action === 'test_anthropic_connection') {
      const testKey = (payload?.api_key || engineConfig?.anthropic_api_key || Deno.env.get('ANTHROPIC_API_KEY') || '').trim();
      const testModel = payload?.model || engineConfig?.anthropic_model || 'claude-sonnet-4-20250514';
      if (!testKey) {
        return new Response(
          JSON.stringify({ success: false, error: 'No hay ninguna API Key de Anthropic configurada.' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }
      try {
        const startedAt = Date.now();
        const res = await callAnthropicMessages(
          testKey,
          testModel,
          [{ role: 'user', content: 'Responde únicamente con: {"status":"ok"}' }],
          true
        );
        await logTokenUsage(
          {
            supabase,
            engineConfig,
            action: 'test_anthropic_connection',
            actionLabel: 'Prueba de conexión API Claude',
            clientName: 'Configuración GS',
            detailSummary: `Verificación de conectividad con modelo ${res.modelUsed}`,
          },
          {
            provider: 'anthropic',
            model: res.modelUsed,
            promptTokens: res.inputTokens,
            completionTokens: res.outputTokens,
            totalTokens: res.inputTokens + res.outputTokens,
            durationMs: Date.now() - startedAt,
          }
        );
        return new Response(
          JSON.stringify({ success: true, modelUsed: res.modelUsed, tokens: res.inputTokens + res.outputTokens }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
        );
      } catch (err: any) {
        return new Response(
          JSON.stringify({ success: false, error: err?.message || 'Error conectando con Anthropic API.' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }
    }

    // Action 1: Transcribe uploaded audio file with GPT-4o-Transcribe / Whisper cascade
    if (action === 'transcribe_audio_file') {
      const { audio_path, client_name, organization_id } = payload;
      const { data: audioData, error: downloadError } = await supabase.storage
        .from('gobernanza_audios')
        .download(audio_path);

      if (downloadError) throw new Error(`Error descargando audio: ${downloadError.message}`);

      const pathExt = (audio_path.split('.').pop() || 'webm').toLowerCase();
      const mimeMap: Record<string, string> = {
        wav: 'audio/wav',
        m4a: 'audio/mp4',
        mp4: 'audio/mp4',
        mp3: 'audio/mpeg',
        ogg: 'audio/ogg',
        webm: 'audio/webm'
      };
      const audioFile = new File([audioData], `audio.${pathExt}`, { type: mimeMap[pathExt] || 'audio/webm' });
      const { text, modelUsed } = await createTranscriptionWithCascade(openai, audioFile, {
        supabase,
        engineConfig,
        action: 'transcribe_audio_file',
        actionLabel: 'Transcripción de Audio de Reunión',
        clientName: client_name || null,
        organizationId: organization_id || null,
        detailSummary: `Archivo de audio (${Math.round((audioFile.size || 0) / 1024)} KB) transcrito a texto plano`,
        metadata: { audio_path, size_bytes: audioFile.size },
      });

      return new Response(
        JSON.stringify({ success: true, transcript: text, audioModelUsed: modelUsed }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // Action 2: Automatic analysis of transcript against the 100 Diagnostic Questions + Minute + Report (GPT-5.5+ family)
    if (action === 'analyze_transcript_100') {
      const {
        client_name,
        meeting_title,
        duration_seconds,
        transcript,
        catalog,
        skip_minute
      } = payload;

      const totalQs = Array.isArray(catalog) ? catalog.length : 103;
      const systemPrompt = skip_minute
        ? `Sos el Motor de Inteligencia Ejecutiva de Consultora GS.
Tenés el catálogo oficial de ${totalQs} preguntas de diagnóstico empresarial 360° (11 áreas) y un bloque de transcripción real con "${client_name}" (${meeting_title}).

Tu misión:
1. Detectar TODAS las preguntas del catálogo (Q1 a Q${totalQs}) que tengan evidencia real directa o indirecta en este bloque. NO inventes respuestas sin evidencia.
2. Para cada pregunta detectada devolvé:
   - questionId (1..${totalQs}), questionCode ("Q13"), areaId, areaName, questionTitle
   - detectedQuote (cita textual breve y exacta del audio, máx 220 caracteres)
   - suggestedAnswer (síntesis ejecutiva clara y concisa con hechos/métricas reales, máx 280 caracteres)
   - suggestedOption: uno de ["formal_active", "informal_active", "partial_dev", "none_no_record"]
   - confidence: "alta" o "media"
   - reason: breve justificación (máx 80 caracteres)

Devolvé estrictamente JSON:
{
  "suggestions": [
    {
      "id": "auto-q-1",
      "questionId": 1,
      "questionCode": "Q1",
      "areaId": "area_1_direccion",
      "areaName": "Dirección y Estrategia",
      "questionTitle": "...",
      "detectedQuote": "...",
      "suggestedAnswer": "...",
      "suggestedOption": "partial_dev",
      "confidence": "alta",
      "reason": "Evidencia directa en audio",
      "isTangential": false,
      "status": "pending"
    }
  ]
}`
        : `Sos el Motor de Inteligencia Ejecutiva de última generación (Familia GPT-5.5+) de Consultora GS.
Tenés el catálogo oficial completo de ${totalQs} preguntas de diagnóstico empresarial 360° (divididas en 11 áreas, incluyendo Seguridad, Seguros y Gestión de Riesgos) y la transcripción completa de un audio de sesión con el cliente "${client_name}".

Tu misión es realizar un análisis profundo, semántico y contextual para:
1. Detectar TODAS las preguntas del catálogo (Q1 a Q${totalQs}) que se pueden responder directa o indirectamente con lo conversado en el audio. No inventes respuestas si no hay evidencia real en la transcripción.
2. Responder automáticamente cada pregunta detectada con redacción ejecutiva de nivel consultor senior, indicando:
   - questionId (número del 1 al ${totalQs})
   - questionCode (ej: "Q13")
   - areaId (ej: "area_2_finanzas")
   - areaName (nombre del área)
   - questionTitle (título de la pregunta)
   - detectedQuote (cita textual o evidencia exacta mencionada en el audio)
   - suggestedAnswer (diagnóstico ejecutivo claro, incluyendo métricas o hechos mencionados)
   - suggestedOption: uno de ["formal_active", "informal_active", "partial_dev", "none_no_record"] según el nivel real de madurez empresarial que se desprende del audio.
   - confidence: "alta" o "media"
   - reason: justificación metodológica breve
3. Generar la Minuta Ejecutiva completa de la reunión (con temas desarrollados por área, acuerdos, tabla de compromisos accionables y reflexión metodológica GS) y un diagrama conceptual Mermaid (graph TD).

Devuelve estrictamente un objeto JSON con esta estructura:
{
  "executiveReportSummary": "Resumen ejecutivo integral del diagnóstico relevado...",
  "conceptualMapMermaid": "graph TD\\n  A[...] --> B[...]",
  "suggestions": [
    {
      "id": "auto-q-1",
      "questionId": 1,
      "questionCode": "Q1",
      "areaId": "area_1_direccion",
      "areaName": "Dirección y Estrategia",
      "questionTitle": "...",
      "detectedQuote": "...",
      "suggestedAnswer": "...",
      "suggestedOption": "formal_active",
      "confidence": "alta",
      "reason": "Detectado en el audio",
      "isTangential": false,
      "status": "accepted"
    }
  ],
  "minute": {
    "meetingTitle": "${meeting_title}",
    "meetingDate": "${new Date().toLocaleDateString('es-AR')}",
    "attendeesGS": ["Consultor Líder GS"],
    "attendeesClient": ["Dirección ${client_name}"],
    "executiveSummary": "...",
    "topicsDiscussed": [{ "title": "1. ...", "points": ["..."] }],
    "agreements": ["..."],
    "commitments": [{ "id": "com-1", "responsible": "...", "task": "...", "deadline": "...", "status": "pendiente" }],
    "nextSteps": ["..."],
    "methodologicalReflection": "..."
  }
}`;

      const { response: chatResponse, modelUsed, providerUsed } = await createCompletionWithCascade(
        openai,
        {
          messages: [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: `CATÁLOGO DE 100 PREGUNTAS:\n${JSON.stringify(catalog)}\n\nTRANSCRIPCIÓN DEL AUDIO (${Math.round((duration_seconds || 60) / 60)} min):\n${transcript}`
            }
          ],
          response_format: { type: 'json_object' }
        },
        {
          supabase,
          engineConfig,
          action: 'analyze_transcript_100',
          actionLabel: 'Extracción Diagnóstico 360° + Minuta',
          clientName: client_name || null,
          organizationId: payload?.organization_id || null,
          detailSummary: `Análisis de transcripción (${Math.round((transcript?.length || 0) / 1000)}k caracteres) para "${meeting_title || 'Sesión'}"`,
          metadata: { meeting_title, transcript_chars: transcript?.length || 0, duration_seconds },
        }
      );

      const parsed = JSON.parse(chatResponse.choices[0].message?.content || '{}');
      return new Response(JSON.stringify({ ...parsed, aiModelUsed: modelUsed, providerUsed }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200
      });
    }

    if (action === 'transcribe_and_analyze') {
      const { entrevista_id, plantilla_id, audio_path, manual_answers } = payload;
      console.log(`Iniciando procesamiento con motor 5.5+ para entrevista: ${entrevista_id}`);

      const { data: plantilla } = await supabase
        .from('gobernanza_plantillas')
        .select('preguntas')
        .eq('id', plantilla_id)
        .single();
      
      const preguntas = plantilla?.preguntas || [];

      const { data: audioData, error: downloadError } = await supabase.storage
        .from('gobernanza_audios')
        .download(audio_path);

      if (downloadError) throw new Error(`Error descargando audio: ${downloadError.message}`);

      const audioFile = new File([audioData], 'audio.webm', { type: 'audio/webm' });
      const { text: transcripcionCompleta, modelUsed: audioModel } = await createTranscriptionWithCascade(openai, audioFile, {
        supabase,
        engineConfig,
        action: 'transcribe_and_analyze_audio',
        actionLabel: 'Transcripción de Entrevista Grabada',
        detailSummary: `Audio de entrevista ${entrevista_id} (${Math.round((audioFile.size || 0) / 1024)} KB)`,
        metadata: { entrevista_id, audio_path },
      });

      const prompt = `Eres el auditor senior de Consultora GS operando sobre la familia GPT-5.5+. Analiza la transcripción y extrae en JSON:
      PREGUNTAS: ${JSON.stringify(preguntas)}
      MAPEO MANUAL: ${JSON.stringify(manual_answers || {})}
      TRANSCRIPCIÓN: ${transcripcionCompleta}
      JSON requerido:
      {
        "resumen": "Resumen ejecutivo profundo",
        "respuestas_cuestionario": ["respuesta 1", "..."],
        "mapa_conceptual_mermaid": "graph TD...",
        "minutas": { "decisiones": [], "tareas_pendientes": [], "riesgos": [] }
      }`;

      const { response: chatResponse, modelUsed: chatModel } = await createCompletionWithCascade(
        openai,
        {
          messages: [{ role: 'system', content: prompt }],
          response_format: { type: 'json_object' }
        },
        {
          supabase,
          engineConfig,
          action: 'transcribe_and_analyze',
          actionLabel: 'Análisis IA de Entrevista (Resumen + Minuta)',
          detailSummary: `Procesamiento de ${preguntas.length} preguntas y generación de minuta para entrevista ${entrevista_id}`,
          metadata: { entrevista_id, questions_count: preguntas.length },
        }
      );

      const iaResultRaw = chatResponse.choices[0].message?.content || '{}';
      let iaResult = { resumen: '', respuestas_cuestionario: [], mapa_conceptual_mermaid: '', minutas: {} };
      try {
        iaResult = JSON.parse(iaResultRaw);
      } catch (e) {
        console.error('Error parseando respuesta de IA', e);
      }

      const { error: updateError } = await supabase
        .from('gobernanza_entrevistas')
        .update({
          transcripcion: transcripcionCompleta,
          resumen: iaResult.resumen,
          respuestas_cuestionario: iaResult.respuestas_cuestionario,
          mapa_conceptual_mermaid: iaResult.mapa_conceptual_mermaid,
          minutas: iaResult.minutas,
          estado: 'completado'
        })
        .eq('id', entrevista_id);

      if (updateError) throw new Error(`Error actualizando entrevista: ${updateError.message}`);

      return new Response(
        JSON.stringify({
          success: true,
          transcript: transcripcionCompleta,
          aiModelUsed: chatModel,
          audioModelUsed: audioModel,
          message: 'Procesamiento completado'
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 200,
        }
      );
    }

    // Action 4: Generate full GS Consultora Official Executive Diagnostic Report narrative JSON (2 fast parallel parts: 'core' + 'axes')
    if (action === 'generate_executive_report') {
      const {
        client_name,
        industry,
        project_code,
        partners,
        consultants,
        omv_text,
        global_ime,
        global_ire,
        area_scores,
        answered_summary,
        transcripts_summary,
        sessions_count,
        part
      } = payload;

      const evidencesArr = Array.isArray(answered_summary) ? answered_summary : [];
      const transcriptsArr = Array.isArray(transcripts_summary) ? transcripts_summary : [];

      const headerCtx = `Sos Director Senior de GS Consultora redactando el "Informe Ejecutivo de Diagnóstico Estratégico" (Fase 1) para "${client_name}" (Rubro: ${industry || 'PyME'}, Código: ${project_code || '26-000'}, Socios: ${partners || 'Directorio'}, Consultores GS: ${consultants || 'Equipo GS Consultora'}, Sesiones relevadas: ${sessions_count || transcriptsArr.length || 0}).
Tono: español rioplatense profesional, claro, directo, ejecutivo y riguroso, siguiendo exactamente la estructura editorial de GS Consultora.
REGLA CRÍTICA DE EVIDENCIA: Toda la redacción debe basarse en hechos concretos, citas, cifras, personas, áreas y problemáticas reales presentes en las TRANSCRIPCIONES DE REUNIONES y en las RESPUESTAS DEL DIAGNÓSTICO 360° provistas. NO inventes cifras ni datos fuera de la evidencia; si un dato financiero o legal no fue relevado, indicalo honestamente en "informacionPendiente".
Datos cuantitativos: IME Global ${global_ime}/100 | IRE Global ${global_ire}/100 | OMV: ${omv_text || 'En definición'}
Scores por Área: ${JSON.stringify(area_scores || [])}`;

      const reportPrompt =
        part === 'axes'
          ? `${headerCtx}
Devolvé estrictamente JSON con el desarrollo de los 10 ejes internos (areaNumber 1 a 10):
{
  "ejes": [
    {
      "areaNumber": 1,
      "subtitulo": "subtítulo breve del eje",
      "situacionActual": ["párrafo 1 conciso", "párrafo 2 conciso"],
      "hallazgos": [{ "titulo": "...", "detalle": "..." }],
      "fortalezas": [{ "titulo": "...", "detalle": "..." }],
      "brechas": ["...", "..."],
      "riesgos": ["...", "..."],
      "porqueMadurez": "justificación breve del puntaje IME",
      "porqueRiesgo": "justificación breve del riesgo IRE",
      "recomendacion": "recomendación estratégica concreta en 2 oraciones"
    }
  ]
}
Incluí exactamente los 10 ejes (areaNumber 1..10), con 3 hallazgos, 2 fortalezas, 3 brechas y 2 riesgos por eje.`
          : `${headerCtx}
Devolvé estrictamente JSON con las secciones ejecutivas y matrices estratégicas del informe:
{
  "cartaSaludo": "Estimados ...",
  "cartaParrafos": ["párrafo 1", "párrafo 2", "párrafo 3"],
  "resumenSituacion": ["párrafo 1", "párrafo 2"],
  "principalesFortalezas": [{ "titulo": "...", "detalle": "..." }],
  "principalesRiesgos": [{ "titulo": "...", "detalle": "..." }],
  "oportunidadesDetectadas": [{ "titulo": "...", "detalle": "..." }],
  "nivelMadurezLectura": "...",
  "conclusionEjecutiva": "...",
  "perfilActividad": "...",
  "cifrasClave": [{ "valor": "...", "etiqueta": "..." }],
  "trayectoriaTexto": "...",
  "mercadoClientes": "...",
  "competenciaTexto": "...",
  "estructuraTexto": "...",
  "desafiosObservados": ["..."],
  "informacionPendiente": ["..."],
  "foda": { "fortalezas": ["..."], "debilidades": ["..."], "oportunidades": ["..."], "amenazas": ["..."], "interpretacion": "..." },
  "fodaCruzado": { "atacar": ["..."], "reorientar": ["..."], "defender": ["..."], "blindar": ["..."] },
  "pestel": { "politico": "...", "economico": "...", "social": "...", "tecnologico": "...", "ecologico": "...", "legal": "...", "sintesis": "..." },
  "porter": {
    "competencia": { "nivel": "Moderada (3 de 5)", "detalle": "..." },
    "nuevosCompetidores": { "nivel": "Media-alta", "detalle": "..." },
    "clientes": { "nivel": "Media", "detalle": "..." },
    "proveedores": { "nivel": "Baja", "detalle": "..." },
    "sustitutos": { "nivel": "Media", "detalle": "..." },
    "conclusion": "..."
  },
  "actores": { "clientes": ["..."], "operacion": ["..."], "entorno": ["..."] },
  "causaRaizTitulo": "...",
  "causaRaizTexto": "...",
  "hallazgosEstrategicos": [{ "titulo": "...", "resumen": "...", "detalle": "..." }],
  "objetivosEstrategicos": [{ "codigo": "OE 1", "titulo": "...", "ejes": "...", "conectaOmv": "...", "descripcion": "..." }],
  "conclusiones": { "estadoActual": "...", "capacidadCrecimiento": "...", "nivelPreparacion": "..." },
  "diagnosticoGeneralGS": ["párrafo 1", "párrafo 2"],
  "diagnosticoEnSintesis": "...",
  "secuenciaMasterPlan": "..."
}
Incluí 4 a 8 cifrasClave, 6 hallazgosEstrategicos y 6 objetivosEstrategicos (OE 1..OE 6).`;

      const userEvidenceBlocks: string[] = [];
      if (evidencesArr.length > 0) {
        userEvidenceBlocks.push(
          `=== 1. RESPUESTAS COMPLETADAS DEL DIAGNÓSTICO 360° (${evidencesArr.length} preguntas respondidas) ===\n${JSON.stringify(evidencesArr).slice(0, 26000)}`
        );
      }
      if (transcriptsArr.length > 0) {
        userEvidenceBlocks.push(
          `=== 2. TRANSCRIPCIONES Y RESÚMENES DE REUNIONES REALES (${transcriptsArr.length} sesiones) ===\n${JSON.stringify(transcriptsArr).slice(0, 28000)}`
        );
      }
      if (userEvidenceBlocks.length === 0) {
        userEvidenceBlocks.push(
          `Sin respuestas ni transcripciones detalladas cargadas todavía. Usá los puntajes IME/IRE por área y el rubro "${industry || 'PyME'}" para generar un informe preliminar honesto indicando la información pendiente de relevar.`
        );
      }

      const { response: chatResponse, modelUsed, providerUsed } = await createCompletionWithCascade(
        openai,
        {
          messages: [
            { role: 'system', content: reportPrompt },
            {
              role: 'user',
              content: userEvidenceBlocks.join('\n\n')
            }
          ],
          response_format: { type: 'json_object' }
        },
        {
          supabase,
          engineConfig,
          action: 'generate_executive_report',
          actionLabel: `Informe Ejecutivo Diagnóstico 360° (${part === 'axes' ? '10 Ejes' : 'Núcleo'})`,
          clientName: client_name || null,
          organizationId: payload?.organization_id || null,
          detailSummary: `Redacción ejecutiva del bloque "${part || 'core'}" con ${evidencesArr.length} respuestas del Diagnóstico 360° y ${transcriptsArr.length} transcripciones de reuniones`,
          metadata: {
            part: part || 'core',
            evidences_count: evidencesArr.length,
            transcripts_count: transcriptsArr.length,
          },
        }
      );

      const parsed = JSON.parse(chatResponse.choices[0].message?.content || '{}');
      return new Response(
        JSON.stringify({ success: true, report: parsed, part: part || 'core', aiModelUsed: modelUsed, providerUsed }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // 5. GENERADOR DE INFORME PRELIMINAR OMV (Círculo Virtuoso de la Acción — Paso 1)
    if (action === 'generate_omv_report') {
      const { client_name, rubro, location, project_code, horizon_date, omv_seed, answered_summary } = payload || {};
      const horizonLabel = horizon_date || `agosto de ${new Date().getFullYear() + 3}`;
      const omvPrompt = `Eres un Socio Director de GS Consultora experto en el método Círculo Virtuoso de la Acción (CVA).
Debes redactar el "Informe Preliminar de Objetivo Material Visualizado (OMV)" para "${client_name}" (Rubro: ${rubro || 'PyME'}, Ubicación: ${location || 'Argentina'}, Proyecto: ${project_code || '26-028'}).
REGLA DE ORO DEL OMV: Toda la sección 3 (dimensiones 3.1 a 3.8/3.9) DEBE redactarse en TIEMPO PRESENTE, como si el horizonte (${horizonLabel}) YA ESTUVIERA CUMPLIDO. Sin expresiones deseosas ("quisiéramos", "esperamos"). Usa hechos concretos derivados de las evidencias del cliente.
Devuelve EXCLUSIVAMENTE JSON válido con esta estructura exacta:
{
  "clientDescription": "${client_name} — breve descripción del estudio/empresa (${location || 'Argentina'})",
  "marcoMetodologico": ["párrafo 1 explicando CVA Paso 1: OMV y el horizonte ${horizonLabel}", "párrafo 2 sobre la consolidación del trabajo con la dirección"],
  "situacionPartida": ["párrafo 1 síntesis honesta del punto de partida real", "párrafo 2 principales tensiones actuales a resolver"],
  "dimensionesOmv": [
    { "codigo": "3.1", "titulo": "Dirección y roles de los socios", "parrafos": [{ "texto": "..." }] },
    { "codigo": "3.2", "titulo": "Estructura técnica y operativa", "parrafos": [{ "texto": "..." }] },
    { "codigo": "3.3", "titulo": "Producción y ejecución de servicios/obras", "parrafos": [{ "texto": "..." }] },
    { "codigo": "3.4", "titulo": "Administración, compras y finanzas", "parrafos": [{ "texto": "..." }] },
    { "codigo": "3.5", "titulo": "Estructura societaria, formalización y patrimonio", "parrafos": [{ "texto": "..." }] },
    { "codigo": "3.6", "titulo": "Comercial, posicionamiento y cartera de clientes", "parrafos": [{ "texto": "..." }] },
    { "codigo": "3.7", "titulo": "Equipo humano, cultura y delegación", "parrafos": [{ "texto": "..." }] },
    { "codigo": "3.8", "titulo": "Propósito, calidad de vida y continuidad", "parrafos": [{ "texto": "..." }] }
  ],
  "mision": "Declaración formal de Misión clara y ejecutable",
  "vision": "Declaración formal de Visión alineada al horizonte ${horizonLabel}",
  "indicadores": [
    { "indicador": "Formalización societaria", "estadoHorizonte": "..." },
    { "indicador": "Facturación y rentabilidad objetivo", "estadoHorizonte": "..." },
    { "indicador": "Fondo de reserva operativo", "estadoHorizonte": "..." },
    { "indicador": "Gobernanza y tiempo estratégico", "estadoHorizonte": "..." },
    { "indicador": "Estructura de equipo y roles", "estadoHorizonte": "..." },
    { "indicador": "Procesos y estandarización", "estadoHorizonte": "..." },
    { "indicador": "Sistemas y control de gestión", "estadoHorizonte": "..." },
    { "indicador": "Cartera y recurrencia comercial", "estadoHorizonte": "..." },
    { "indicador": "Calidad de vida y autonomía del dueño", "estadoHorizonte": "..." }
  ],
  "hitosReferencia": ["Antecedente concreto 1 que respalda la capacidad del cliente", "Antecedente concreto 2", "Antecedente concreto 3"],
  "continuidadCva": ["Paso 2 — Límites (positivos y negativos)", "Paso 3 — Puntos Críticos", "Paso 4 — Concentración de la mejor energía en las acciones críticas del Master Plan"]
}`;

      const { response: chatResponse, modelUsed, providerUsed } = await createCompletionWithCascade(
        openai,
        {
          messages: [
            { role: 'system', content: omvPrompt },
            {
              role: 'user',
              content: `OMV BASE / SEMILLA:\n${omv_seed || '(No provisto)'}\n\nEVIDENCIAS DEL DIAGNÓSTICO 360°:\n${JSON.stringify(answered_summary || []).slice(0, 26000)}`
            }
          ],
          response_format: { type: 'json_object' }
        },
        {
          supabase,
          engineConfig,
          action: 'generate_omv_report',
          actionLabel: 'Generación Informe Preliminar OMV (3 años)',
          clientName: client_name || null,
          organizationId: payload?.organization_id || null,
          detailSummary: `Síntesis de Objetivo Material Visualizado a ${horizonLabel} con ${(answered_summary || []).length} evidencias`,
          metadata: { project_code, horizon_date: horizonLabel, evidences_count: (answered_summary || []).length },
        }
      );

      const parsed = JSON.parse(chatResponse.choices[0].message?.content || '{}');
      return new Response(
        JSON.stringify({ success: true, omv: parsed, aiModelUsed: modelUsed, providerUsed }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // 6. ADAPTADOR DE LAS 103 PREGUNTAS DEL DIAGNÓSTICO 360° POR INDUSTRIA / CLIENTE (GPT-5 Flagship server-side)
    if (action === 'adapt_diagnostic_questions') {
      const {
        organization_id,
        client_name,
        industry,
        consultant_prompt,
        questions_catalog,
        areas_catalog,
      } = payload || {};

      if (!consultant_prompt || String(consultant_prompt).trim().length < 5) {
        return new Response(
          JSON.stringify({ error: 'Debes ingresar un prompt o contexto de industria para analizar las preguntas.' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }

      const systemPrompt = `Sos Director Metodológico Senior de GS Consultora, especialista en adaptar el Cuestionario Oficial de Diagnóstico Integral 360° (11 áreas, ~103 preguntas base) a las particularidades reales de cada industria y modelo de negocio.

CLIENTE: "${client_name || 'Empresa Cliente'}"
INDUSTRIA / RUBRO: "${industry || 'PyME'}"
INSTRUCCIONES DEL CONSULTOR: "${String(consultant_prompt).trim()}"

OBJETIVO:
Analizá el catálogo completo de preguntas actuales del Diagnóstico 360° y proponé un conjunto concreto, inteligente y accionable de adaptaciones para esta industria y cliente específico:
- "modify": reformular una pregunta existente (targetQuestionId obligatorio) cuando su redacción actual usa terminología de otro rubro (ej. "obras/m²" para una clínica o empresa de software) o necesita foco específico del sector.
- "add": agregar preguntas nuevas críticas para esta industria que NO están cubiertas hoy (indicando el areaId exacto de las 11 áreas oficiales, newTitle, newGuide y newKpi).
- "remove": sugerir quitar preguntas existentes (targetQuestionId obligatorio) que NO aplican en absoluto a este rubro o modelo de negocio.

REGLAS:
1. Priorizá calidad sobre cantidad: devolvé entre 6 y 18 sugerencias de alto impacto real (combinando modify, add y remove según corresponda al prompt del consultor).
2. Mantené siempre el rigor metodológico GS (preguntas claras, auditables, en español rioplatense profesional, que puedan calificarse en madurez 1 a 5).
3. En "modify" y "remove", usá ÚNICAMENTE IDs numéricos reales existentes en el catálogo recibido.
4. En "add", usá ÚNICAMENTE areaId exactos presentes en "areas_catalog".
5. Devolvé ESTRICTAMENTE JSON válido con esta estructura exacta:
{
  "summary": "Síntesis ejecutiva de 2 a 3 oraciones explicando el criterio de adaptación para esta industria y cliente.",
  "suggestions": [
    {
      "type": "modify" | "add" | "remove",
      "targetQuestionId": 16,
      "areaId": "area_2_finanzas",
      "newTitle": "Nueva redacción de la pregunta (obligatorio en modify y add)",
      "newGuide": "Guía breve para el consultor sobre qué evidencia buscar (obligatorio en modify y add)",
      "newKpi": "KPI sugerido opcional",
      "reason": "Justificación concreta de negocio/industria de por qué conviene este cambio."
    }
  ]
}`;

      const openaiOnlyFlagshipConfig = {
        ...engineConfig,
        preferred_provider: 'openai' as const,
        openai_model: 'gpt-5.5',
      };

      const { response: chatResponse, modelUsed, providerUsed } = await createCompletionWithCascade(
        openai,
        {
          messages: [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: `ÁREAS OFICIALES (areaId -> nombre):\n${JSON.stringify(areas_catalog || [])}\n\nCATÁLOGO ACTUAL DE PREGUNTAS DEL DIAGNÓSTICO 360°:\n${JSON.stringify(questions_catalog || []).slice(0, 38000)}`,
            },
          ],
          response_format: { type: 'json_object' },
          reasoning_effort: 'low',
        },
        {
          supabase,
          engineConfig: openaiOnlyFlagshipConfig,
          action: 'adapt_diagnostic_questions',
          actionLabel: 'Adaptación de Preguntas 360° por Industria (GPT-5)',
          clientName: client_name || null,
          organizationId: organization_id || null,
          detailSummary: `Análisis de ${(questions_catalog || []).length} preguntas del Diagnóstico 360° para "${industry || 'PyME'}" según prompt del consultor`,
          metadata: {
            industry: industry || null,
            questions_analyzed: (questions_catalog || []).length,
            prompt_preview: String(consultant_prompt).slice(0, 180),
          },
        }
      );

      const parsed = JSON.parse(chatResponse.choices[0].message?.content || '{}');
      return new Response(
        JSON.stringify({
          success: true,
          summary: parsed.summary || '',
          suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
          aiModelUsed: modelUsed,
          providerUsed,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    return new Response(JSON.stringify({ error: 'Action not recognized' }), { headers: corsHeaders, status: 400 });

  } catch (error: any) {
    console.error('Error en Edge Function gobernanza-ai:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    });
  }
});
