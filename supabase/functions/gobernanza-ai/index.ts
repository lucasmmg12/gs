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
  'gpt-4.1',
  'gpt-4o'
].filter(Boolean) as string[];

const AUDIO_MODEL_CASCADE = [
  Deno.env.get('OPENAI_AUDIO_MODEL'),
  'gpt-4o-transcribe',
  'whisper-1'
].filter(Boolean) as string[];

async function createCompletionWithCascade(
  openai: OpenAI,
  params: Omit< Parameters<typeof openai.chat.completions.create>[0], 'model' >
): Promise<{ response: any; modelUsed: string }> {
  let lastError: any = null;
  for (const model of MODEL_CASCADE) {
    try {
      const response = await openai.chat.completions.create({
        ...params,
        model,
      } as any);
      return { response, modelUsed: model };
    } catch (err: any) {
      lastError = err;
      console.warn(`[gobernanza-ai] Model ${model} unavailable, trying next in cascade:`, err?.message);
    }
  }
  throw lastError || new Error('All AI models in cascade failed');
}

async function createTranscriptionWithCascade(
  openai: OpenAI,
  file: File
): Promise<{ text: string; modelUsed: string }> {
  let lastError: any = null;
  for (const model of AUDIO_MODEL_CASCADE) {
    try {
      const response = await openai.audio.transcriptions.create({
        file,
        model,
        temperature: 0.1,
        language: 'es'
      });
      return { text: response.text || '', modelUsed: model };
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

    // Action 1: Transcribe uploaded audio file with GPT-4o-Transcribe / Whisper cascade
    if (action === 'transcribe_audio_file') {
      const { audio_path } = payload;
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
      const { text, modelUsed } = await createTranscriptionWithCascade(openai, audioFile);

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

      const { response: chatResponse, modelUsed } = await createCompletionWithCascade(openai, {
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `CATÁLOGO DE 100 PREGUNTAS:\n${JSON.stringify(catalog)}\n\nTRANSCRIPCIÓN DEL AUDIO (${Math.round((duration_seconds || 60) / 60)} min):\n${transcript}`
          }
        ],
        response_format: { type: 'json_object' }
      });

      const parsed = JSON.parse(chatResponse.choices[0].message?.content || '{}');
      return new Response(JSON.stringify({ ...parsed, aiModelUsed: modelUsed }), {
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
      const { text: transcripcionCompleta, modelUsed: audioModel } = await createTranscriptionWithCascade(openai, audioFile);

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

      const { response: chatResponse, modelUsed: chatModel } = await createCompletionWithCascade(openai, {
        messages: [{ role: 'system', content: prompt }],
        response_format: { type: 'json_object' }
      });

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
        part
      } = payload;

      const headerCtx = `Sos Director Senior de GS Consultora redactando el "Informe Ejecutivo de Diagnóstico Estratégico" (Fase 1) para "${client_name}" (Rubro: ${industry || 'PyME'}, Código: ${project_code || '26-000'}, Socios: ${partners || 'Directorio'}, Consultores GS: ${consultants || 'Equipo GS Consultora'}).
Tono: español rioplatense profesional, claro, directo y riguroso. NO inventes cifras fuera de la evidencia.
Datos: IME Global ${global_ime}/100 | IRE Global ${global_ire}/100 | OMV: ${omv_text || 'En definición'}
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

      const { response: chatResponse, modelUsed } = await createCompletionWithCascade(openai, {
        messages: [
          { role: 'system', content: reportPrompt },
          {
            role: 'user',
            content: `EVIDENCIAS REALES DEL DIAGNÓSTICO 360° (103 PREGUNTAS):\n${JSON.stringify(answered_summary || []).slice(0, 32000)}`
          }
        ],
        response_format: { type: 'json_object' }
      });

      const parsed = JSON.parse(chatResponse.choices[0].message?.content || '{}');
      return new Response(
        JSON.stringify({ success: true, report: parsed, part: part || 'core', aiModelUsed: modelUsed }),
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

      const { response: chatResponse, modelUsed } = await createCompletionWithCascade(openai, {
        messages: [
          { role: 'system', content: omvPrompt },
          {
            role: 'user',
            content: `OMV BASE / SEMILLA:\n${omv_seed || '(No provisto)'}\n\nEVIDENCIAS DEL DIAGNÓSTICO 360°:\n${JSON.stringify(answered_summary || []).slice(0, 26000)}`
          }
        ],
        response_format: { type: 'json_object' }
      });

      const parsed = JSON.parse(chatResponse.choices[0].message?.content || '{}');
      return new Response(
        JSON.stringify({ success: true, omv: parsed, aiModelUsed: modelUsed }),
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
