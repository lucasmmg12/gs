import { supabase } from './supabase';
import {
  DIAGNOSTIC_AREAS,
  type DiagnosticArea,
  type DiagnosticQuestion,
  type QuestionOption,
} from '../data/diagnosticQuestions';

export interface ModifiedQuestionEntry {
  title: string;
  guide?: string;
  kpi?: string;
  reason?: string;
  updatedAt: string;
}

export interface AddedQuestionEntry {
  id: number; // >= 1001 so it never collides with official 1..103 IDs
  code: string;
  areaId: string;
  title: string;
  guide?: string;
  kpi?: string;
  reason?: string;
  createdAt: string;
}

export interface DiagnosticQuestionCustomization {
  modified: Record<number, ModifiedQuestionEntry>;
  removedIds: number[];
  added: AddedQuestionEntry[];
  lastPrompt?: string;
  updatedAt?: string;
}

export interface IndustryAdaptationSuggestion {
  uid: string;
  type: 'modify' | 'add' | 'remove';
  targetQuestionId?: number;
  areaId: string;
  newTitle?: string;
  newGuide?: string;
  newKpi?: string;
  reason: string;
}

export const EMPTY_QUESTION_CUSTOMIZATION: DiagnosticQuestionCustomization = {
  modified: {},
  removedIds: [],
  added: [],
};

const STANDARD_5_OPTIONS: QuestionOption[] = [
  {
    value: 'formal_active',
    shortLabel: 'Formalizado',
    label: 'Sí, formalizado con procedimiento escrito y en uso real',
    maturityScore: 100,
    riskScore: 0,
  },
  {
    value: 'informal_active',
    shortLabel: 'Informal',
    label: 'Lo tiene, pero de forma informal o superficial',
    maturityScore: 60,
    riskScore: 40,
  },
  {
    value: 'partial_dev',
    shortLabel: 'En desarrollo',
    label: 'Parcialmente implementado / En desarrollo',
    maturityScore: 35,
    riskScore: 65,
  },
  {
    value: 'none_no_record',
    shortLabel: 'Inexistente',
    label: 'No lo tiene / No tiene registro ni procedimiento',
    maturityScore: 0,
    riskScore: 100,
  },
  {
    value: 'unknown_na',
    shortLabel: 'No sabe',
    label: 'No sabe / Requiere relevamiento adicional',
    maturityScore: 0,
    riskScore: 75,
  },
];

export function loadLocalQuestionCustomizations(clientId: string): DiagnosticQuestionCustomization {
  if (!clientId) return { ...EMPTY_QUESTION_CUSTOMIZATION };
  try {
    const raw = localStorage.getItem(`gs_diag_custom_qs_${clientId}`);
    if (!raw) return { ...EMPTY_QUESTION_CUSTOMIZATION };
    const parsed = JSON.parse(raw);
    return {
      modified: parsed?.modified && typeof parsed.modified === 'object' ? parsed.modified : {},
      removedIds: Array.isArray(parsed?.removedIds) ? parsed.removedIds.map(Number) : [],
      added: Array.isArray(parsed?.added) ? parsed.added : [],
      lastPrompt: typeof parsed?.lastPrompt === 'string' ? parsed.lastPrompt : undefined,
      updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { ...EMPTY_QUESTION_CUSTOMIZATION };
  }
}

export function saveLocalQuestionCustomizations(
  clientId: string,
  custom: DiagnosticQuestionCustomization
): void {
  if (!clientId) return;
  try {
    localStorage.setItem(
      `gs_diag_custom_qs_${clientId}`,
      JSON.stringify({ ...custom, updatedAt: new Date().toISOString() })
    );
  } catch {
    // ignore storage quota
  }
}

export function countActiveCustomizations(custom?: DiagnosticQuestionCustomization | null): number {
  if (!custom) return 0;
  return (
    Object.keys(custom.modified || {}).length +
    (custom.removedIds?.length || 0) +
    (custom.added?.length || 0)
  );
}

export function getNextAddedQuestionId(custom: DiagnosticQuestionCustomization): number {
  const maxExisting = (custom.added || []).reduce((max, q) => Math.max(max, q.id), 1000);
  return maxExisting + 1;
}

/**
 * Applies per-client modifications, removals, and additions to the standard 11-area catalog.
 */
export function applyQuestionCustomizations(
  baseAreas: DiagnosticArea[],
  custom?: DiagnosticQuestionCustomization | null
): DiagnosticArea[] {
  if (!custom || countActiveCustomizations(custom) === 0) return baseAreas;

  const removedSet = new Set(custom.removedIds || []);
  const modifiedMap = custom.modified || {};
  const addedList = custom.added || [];

  return baseAreas.map((area) => {
    const filteredAndModified: DiagnosticQuestion[] = area.questions
      .filter((q) => !removedSet.has(q.id))
      .map((q) => {
        const mod = modifiedMap[q.id];
        if (!mod) return q;
        return {
          ...q,
          title: mod.title || q.title,
          guide: mod.guide !== undefined ? mod.guide : q.guide,
          kpi: mod.kpi !== undefined ? mod.kpi : q.kpi,
        };
      });

    const addedForArea: DiagnosticQuestion[] = addedList
      .filter((a) => a.areaId === area.id)
      .map((a) => ({
        id: a.id,
        code: a.code,
        areaId: area.id,
        title: a.title,
        guide: a.guide,
        kpi: a.kpi,
        options: STANDARD_5_OPTIONS,
      }));

    return {
      ...area,
      questions: [...filteredAndModified, ...addedForArea],
    };
  });
}

/**
 * Invokes the Supabase Edge Function `gobernanza-ai` (action: adapt_diagnostic_questions)
 * using OpenAI's flagship GPT-5 model completely server-side (API key never exposed in browser).
 */
export async function requestIndustryQuestionSuggestions(params: {
  organizationId: string;
  clientName: string;
  industry: string;
  consultantPrompt: string;
  effectiveAreas: DiagnosticArea[];
}): Promise<{
  summary: string;
  suggestions: IndustryAdaptationSuggestion[];
  aiModelUsed?: string;
}> {
  const areasCatalog = DIAGNOSTIC_AREAS.map((a) => ({
    areaId: a.id,
    number: a.number,
    name: a.name,
  }));

  const questionsCatalog = params.effectiveAreas.flatMap((a) =>
    a.questions.map((q) => ({
      id: q.id,
      code: q.code,
      areaId: a.id,
      title: q.title,
      guide: q.guide || '',
      kpi: q.kpi || '',
    }))
  );

  const { data, error } = await supabase.functions.invoke('gobernanza-ai', {
    body: {
      action: 'adapt_diagnostic_questions',
      payload: {
        organization_id: params.organizationId,
        client_name: params.clientName,
        industry: params.industry,
        consultant_prompt: params.consultantPrompt,
        areas_catalog: areasCatalog,
        questions_catalog: questionsCatalog,
      },
    },
  });

  if (error) {
    throw new Error(error.message || 'Error al conectar con la Edge Function de IA.');
  }
  if (!data?.success) {
    throw new Error(data?.error || 'La IA no devolvió sugerencias válidas.');
  }

  const validAreaIds = new Set(DIAGNOSTIC_AREAS.map((a) => a.id));
  const validQuestionIds = new Set(questionsCatalog.map((q) => q.id));

  const suggestions: IndustryAdaptationSuggestion[] = (Array.isArray(data.suggestions) ? data.suggestions : [])
    .filter((s: any) => s && (s.type === 'modify' || s.type === 'add' || s.type === 'remove'))
    .filter((s: any) => {
      if (s.type === 'modify' || s.type === 'remove') {
        return typeof s.targetQuestionId === 'number' && validQuestionIds.has(s.targetQuestionId);
      }
      return typeof s.areaId === 'string' && validAreaIds.has(s.areaId) && Boolean(s.newTitle?.trim());
    })
    .map((s: any, idx: number) => ({
      uid: `${s.type}_${s.targetQuestionId || s.areaId}_${idx}_${Date.now()}`,
      type: s.type,
      targetQuestionId: typeof s.targetQuestionId === 'number' ? s.targetQuestionId : undefined,
      areaId: validAreaIds.has(s.areaId) ? s.areaId : DIAGNOSTIC_AREAS[0].id,
      newTitle: typeof s.newTitle === 'string' ? s.newTitle.trim() : undefined,
      newGuide: typeof s.newGuide === 'string' ? s.newGuide.trim() : undefined,
      newKpi: typeof s.newKpi === 'string' ? s.newKpi.trim() : undefined,
      reason: String(s.reason || 'Adaptación sugerida para las particularidades de la industria.'),
    }));

  return {
    summary: String(data.summary || ''),
    suggestions,
    aiModelUsed: data.aiModelUsed,
  };
}
