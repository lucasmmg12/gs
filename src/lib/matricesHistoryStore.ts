import type {
  DetectedRisk,
  FODAStructure,
  FullDiagnosticResults,
  MasterPlanTaskInput,
  PentagonScores,
} from './diagnosticEngine';

export interface MatrixEvolutionSnapshot {
  id: string;
  versionNumber: number;
  timestamp: string;
  source: 'baseline' | 'diagnostico' | 'master_plan';
  triggerLabel: string;
  fingerprint: string;
  metrics: {
    globalIme: number;
    globalIme10: number;
    globalIre: number;
    totalAnswered: number;
    totalQuestions: number;
    masterPlanProgress: number;
    completedTasks: number;
    totalTasks: number;
    criticalRisksCount: number;
    totalRisksCount: number;
    pentagon: PentagonScores;
    areaScores: { areaNumber: number; areaName: string; imeScore: number; ireScore: number }[];
  };
  fodaCounts: {
    fortalezas: number;
    debilidades: number;
    oportunidades: number;
    amenazas: number;
  };
  fodaSnapshot: FODAStructure;
  risksSnapshot: DetectedRisk[];
  changesSummary: string[];
}

const MAX_SNAPSHOTS = 40;

export function loadLocalMatricesHistory(clientId: string): MatrixEvolutionSnapshot[] {
  if (!clientId) return [];
  try {
    const raw = localStorage.getItem(`gs_matrices_history_${clientId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalMatricesHistory(clientId: string, history: MatrixEvolutionSnapshot[]): void {
  if (!clientId) return;
  try {
    localStorage.setItem(`gs_matrices_history_${clientId}`, JSON.stringify(history));
  } catch {
    // ignore storage quota
  }
}

function computeMasterPlanStats(tasks?: MasterPlanTaskInput[]) {
  const active = (tasks || []).filter((t) => t.status !== 'CANCELADO');
  if (active.length === 0) {
    return { masterPlanProgress: 0, completedTasks: 0, totalTasks: 0 };
  }
  const completedTasks = active.filter((t) => t.status === 'FINALIZADO' || Number(t.progress) >= 100).length;
  const sum = active.reduce(
    (acc, t) => acc + (t.status === 'FINALIZADO' ? 100 : Math.max(0, Math.min(100, Number(t.progress) || 0))),
    0
  );
  return {
    masterPlanProgress: Math.round(sum / active.length),
    completedTasks,
    totalTasks: active.length,
  };
}

export function buildMatrixFingerprint(
  results: FullDiagnosticResults,
  masterPlanTasks?: MasterPlanTaskInput[]
): string {
  const mp = computeMasterPlanStats(masterPlanTasks);
  const criticalCount = results.risks.filter(
    (r) => r.severityLevel === 'Extremo' || r.severityLevel === 'Alto'
  ).length;
  return [
    results.totalAnswered,
    results.globalIme,
    results.globalIre,
    mp.masterPlanProgress,
    mp.completedTasks,
    criticalCount,
    results.risks.length,
    results.foda.fortalezas.length,
    results.foda.debilidades.length,
    results.foda.oportunidades.length,
    results.foda.amenazas.length,
  ].join('|');
}

export function appendMatrixSnapshotIfChanged(
  currentHistory: MatrixEvolutionSnapshot[],
  results: FullDiagnosticResults,
  masterPlanTasks: MasterPlanTaskInput[] | undefined,
  source: 'baseline' | 'diagnostico' | 'master_plan',
  customTriggerLabel?: string
): { updated: boolean; history: MatrixEvolutionSnapshot[] } {
  const fingerprint = buildMatrixFingerprint(results, masterPlanTasks);
  const latest = currentHistory.length > 0 ? currentHistory[currentHistory.length - 1] : null;

  if (latest && latest.fingerprint === fingerprint) {
    return { updated: false, history: currentHistory };
  }

  const mp = computeMasterPlanStats(masterPlanTasks);
  const criticalRisksCount = results.risks.filter(
    (r) => r.severityLevel === 'Extremo' || r.severityLevel === 'Alto'
  ).length;

  const fodaCounts = {
    fortalezas: results.foda.fortalezas.length,
    debilidades: results.foda.debilidades.length,
    oportunidades: results.foda.oportunidades.length,
    amenazas: results.foda.amenazas.length,
  };

  const versionNumber = latest ? latest.versionNumber + 1 : 1;
  const effectiveSource = !latest ? 'baseline' : source;

  const changesSummary: string[] = [];
  if (!latest) {
    changesSummary.push(
      `Línea base registrada: IME ${results.globalIme}% · IRE ${results.globalIre}% · ${results.totalAnswered}/${results.totalQuestions} preguntas`
    );
    changesSummary.push(
      `FODA inicial: ${fodaCounts.fortalezas} Fortalezas · ${fodaCounts.debilidades} Debilidades · ${fodaCounts.oportunidades} Oportunidades · ${fodaCounts.amenazas} Amenazas`
    );
    changesSummary.push(`Riesgos iniciales: ${criticalRisksCount} críticos/altos de ${results.risks.length} detectados`);
  } else {
    const dIme = results.globalIme - latest.metrics.globalIme;
    const dIre = results.globalIre - latest.metrics.globalIre;
    const dAns = results.totalAnswered - latest.metrics.totalAnswered;
    const dMp = mp.masterPlanProgress - latest.metrics.masterPlanProgress;
    const dTasks = mp.completedTasks - latest.metrics.completedTasks;
    const dCrit = criticalRisksCount - latest.metrics.criticalRisksCount;
    const dFort = fodaCounts.fortalezas - latest.fodaCounts.fortalezas;
    const dDeb = fodaCounts.debilidades - latest.fodaCounts.debilidades;
    const dOp = fodaCounts.oportunidades - latest.fodaCounts.oportunidades;
    const dAm = fodaCounts.amenazas - latest.fodaCounts.amenazas;

    if (dIme !== 0) {
      changesSummary.push(
        `IME ${dIme > 0 ? '+' : ''}${dIme}% (${latest.metrics.globalIme}% → ${results.globalIme}%)`
      );
    }
    if (dIre !== 0) {
      changesSummary.push(
        `IRE ${dIre > 0 ? '+' : ''}${dIre}% (${latest.metrics.globalIre}% → ${results.globalIre}%)`
      );
    }
    if (dAns !== 0) {
      changesSummary.push(
        `Diagnóstico: ${latest.metrics.totalAnswered} → ${results.totalAnswered} preguntas respondidas`
      );
    }
    if (dMp !== 0 || dTasks !== 0) {
      changesSummary.push(
        `Master Plan: ${latest.metrics.masterPlanProgress}% → ${mp.masterPlanProgress}% (${mp.completedTasks}/${mp.totalTasks} finalizadas)`
      );
    }
    if (dCrit !== 0) {
      changesSummary.push(
        `Riesgos críticos/altos: ${latest.metrics.criticalRisksCount} → ${criticalRisksCount} (${dCrit < 0 ? `${Math.abs(dCrit)} mitigados` : `+${dCrit}`})`
      );
    }
    const fodaParts: string[] = [];
    if (dFort !== 0) fodaParts.push(`Fortalezas ${dFort > 0 ? '+' : ''}${dFort}`);
    if (dDeb !== 0) fodaParts.push(`Debilidades ${dDeb > 0 ? '+' : ''}${dDeb}`);
    if (dOp !== 0) fodaParts.push(`Oportunidades ${dOp > 0 ? '+' : ''}${dOp}`);
    if (dAm !== 0) fodaParts.push(`Amenazas ${dAm > 0 ? '+' : ''}${dAm}`);
    if (fodaParts.length > 0) {
      changesSummary.push(`FODA: ${fodaParts.join(' · ')}`);
    }
    if (changesSummary.length === 0) {
      changesSummary.push('Actualización de matrices estratégicas registrada');
    }
  }

  const triggerLabel =
    customTriggerLabel ||
    (effectiveSource === 'baseline'
      ? 'Línea Base Inicial'
      : effectiveSource === 'master_plan'
      ? `Avance Master Plan (${mp.masterPlanProgress}%)`
      : `Actualización Diagnóstico 360° (${results.totalAnswered}/${results.totalQuestions})`);

  const snapshot: MatrixEvolutionSnapshot = {
    id: `snap_v${versionNumber}_${Date.now()}`,
    versionNumber,
    timestamp: new Date().toISOString(),
    source: effectiveSource,
    triggerLabel,
    fingerprint,
    metrics: {
      globalIme: results.globalIme,
      globalIme10: results.globalIme10,
      globalIre: results.globalIre,
      totalAnswered: results.totalAnswered,
      totalQuestions: results.totalQuestions,
      masterPlanProgress: mp.masterPlanProgress,
      completedTasks: mp.completedTasks,
      totalTasks: mp.totalTasks,
      criticalRisksCount,
      totalRisksCount: results.risks.length,
      pentagon: { ...results.pentagon },
      areaScores: results.areaScores
        .filter((a) => a.areaNumber <= 10)
        .map((a) => ({
          areaNumber: a.areaNumber,
          areaName: a.areaName,
          imeScore: a.imeScore,
          ireScore: a.ireScore,
        })),
    },
    fodaCounts,
    fodaSnapshot: {
      fortalezas: results.foda.fortalezas.slice(0, 25),
      debilidades: results.foda.debilidades.slice(0, 25),
      oportunidades: results.foda.oportunidades.slice(0, 25),
      amenazas: results.foda.amenazas.slice(0, 25),
    },
    risksSnapshot: results.risks.slice(0, 40),
    changesSummary,
  };

  let next = [...currentHistory, snapshot];
  if (next.length > MAX_SNAPSHOTS) {
    // Always preserve v1 baseline + latest (MAX_SNAPSHOTS - 1) versions
    next = [next[0], ...next.slice(-(MAX_SNAPSHOTS - 1))];
  }

  return { updated: true, history: next };
}
