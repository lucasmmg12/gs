/**
 * gsExecutivePdfGenerator.ts
 * Motor Editorial Oficial de GS Consultora para el "Informe Ejecutivo de Diagnóstico Estratégico" (Fase 1).
 * Genera un documento A4 paginado con estética bordó institucional (#7A1C24), negro carbón (#1A1A1A),
 * callouts crema (#F6F2EA), 7 gráficos SVG vectoriales nativos y los 12 bloques metodológicos oficiales
 * (Portada, Índice, Glosario, Carta al Directorio, Resumen Ejecutivo, Perfil, Resultados IME/IRE,
 * Desarrollo de los 10 Ejes internos, Análisis Estratégico Integral, Hallazgos, OE 1..6, Conclusiones,
 * Diagnóstico General GS y Próximos Pasos).
 */

import { supabase } from './supabase';
import { DIAGNOSTIC_AREAS, getAllDiagnosticQuestions } from '../data/diagnosticQuestions';
import type { FullDiagnosticResults } from './diagnosticEngine';

export interface ExecutiveReportAxisNarrative {
  areaNumber: number;
  subtitulo: string;
  situacionActual: string[];
  hallazgos: { titulo: string; detalle: string }[];
  fortalezas: { titulo: string; detalle: string }[];
  brechas: string[];
  riesgos: string[];
  porqueMadurez: string;
  porqueRiesgo: string;
  recomendacion: string;
}

export interface ExecutiveReportNarrative {
  cartaSaludo: string;
  cartaParrafos: string[];
  resumenSituacion: string[];
  principalesFortalezas: { titulo: string; detalle: string }[];
  principalesRiesgos: { titulo: string; detalle: string }[];
  oportunidadesDetectadas: { titulo: string; detalle: string }[];
  nivelMadurezLectura: string;
  conclusionEjecutiva: string;
  perfilActividad: string;
  cifrasClave: { valor: string; etiqueta: string }[];
  trayectoriaTexto: string;
  mercadoClientes: string;
  competenciaTexto: string;
  estructuraTexto: string;
  desafiosObservados: string[];
  informacionPendiente: string[];
  ejes: ExecutiveReportAxisNarrative[];
  foda: {
    fortalezas: string[];
    debilidades: string[];
    oportunidades: string[];
    amenazas: string[];
    interpretacion: string;
  };
  fodaCruzado: {
    atacar: string[];
    reorientar: string[];
    defender: string[];
    blindar: string[];
  };
  pestel: {
    politico: string;
    economico: string;
    social: string;
    tecnologico: string;
    ecologico: string;
    legal: string;
    sintesis: string;
  };
  porter: {
    competencia: { nivel: string; detalle: string };
    nuevosCompetidores: { nivel: string; detalle: string };
    clientes: { nivel: string; detalle: string };
    proveedores: { nivel: string; detalle: string };
    sustitutos: { nivel: string; detalle: string };
    conclusion: string;
  };
  actores: {
    clientes: string[];
    operacion: string[];
    entorno: string[];
  };
  causaRaizTitulo: string;
  causaRaizTexto: string;
  hallazgosEstrategicos: { titulo: string; resumen: string; detalle: string }[];
  objetivosEstrategicos: { codigo: string; titulo: string; ejes: string; conectaOmv: string; descripcion: string }[];
  conclusiones: {
    estadoActual: string;
    capacidadCrecimiento: string;
    nivelPreparacion: string;
  };
  diagnosticoGeneralGS: string[];
  diagnosticoEnSintesis: string;
  secuenciaMasterPlan: string;
}

export interface ExecutiveTranscriptDigest {
  title: string;
  date: string;
  type?: string;
  summary?: string;
  excerpt: string;
}

export interface ExecutivePdfInput {
  client: {
    id?: string;
    name: string;
    industry?: string;
    client_lead_name?: string;
    logo_url?: string;
  };
  projectCode?: string;
  consultants?: string;
  omvHorizon?: string;
  omvText?: string;
  sessionsCount?: number;
  results: FullDiagnosticResults;
  diagnosticAnswers?: Record<number, string>;
  qualitativeAnswers?: Record<number, { answer: string; quote?: string; sourceSessionTitle?: string }>;
  transcriptsSummary?: ExecutiveTranscriptDigest[];
  narrativeOverride?: ExecutiveReportNarrative;
}

interface IreDimensionRow {
  code: string;
  name: string;
  weight: number;
  prob: number;
  impact: number;
  exposure: number;
  weighted: number;
  level: 'Crítico' | 'Alto' | 'Moderado' | 'Bajo';
}

const IRE_DIMENSIONS_META = [
  { code: 'R1', name: 'Dependencia de los socios', weight: 0.14, areaNum: 1 },
  { code: 'R2', name: 'Estructura societaria y patrimonial', weight: 0.10, areaNum: 1 },
  { code: 'R3', name: 'Financiero y de liquidez', weight: 0.14, areaNum: 2 },
  { code: 'R4', name: 'Concentración de clientes', weight: 0.11, areaNum: 6 },
  { code: 'R5', name: 'Operativo y conocimiento clave', weight: 0.09, areaNum: 3 },
  { code: 'R6', name: 'Comercial (flujo de obras/ventas)', weight: 0.07, areaNum: 5 },
  { code: 'R7', name: 'Abastecimiento', weight: 0.06, areaNum: 9 },
  { code: 'R8', name: 'Regulatorio y cumplimiento', weight: 0.06, areaNum: 10 },
  { code: 'R9', name: 'Procesos y calidad', weight: 0.06, areaNum: 7 },
  { code: 'R10', name: 'Tecnológico y continuidad', weight: 0.04, areaNum: 8 },
  { code: 'R11', name: 'Reputación y marca', weight: 0.02, areaNum: 6 },
  { code: 'R12', name: 'Contexto económico y político', weight: 0.03, areaNum: 11 },
  { code: 'R13', name: 'Seguridad, siniestros y seguros', weight: 0.08, areaNum: 10 },
];

function esc(str: string | number | undefined | null): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getMaturityLevelInfo(score: number): {
  levelLabel: string;
  semaforo: string;
  color: string;
  priority: string;
} {
  if (score < 30) return { levelLabel: 'Nivel 1 — Inicial / informal', semaforo: 'Crítico', color: '#C0392B', priority: 'Máxima' };
  if (score < 40) return { levelLabel: 'Nivel 2 — Básico', semaforo: 'Crítico', color: '#C0392B', priority: 'Máxima' };
  if (score < 50) return { levelLabel: 'Nivel 2 — Básico', semaforo: 'En desarrollo', color: '#D48A1A', priority: 'Alta' };
  if (score < 70) return { levelLabel: 'Nivel 3 — Estandarizado', semaforo: 'En desarrollo', color: '#D48A1A', priority: 'Media' };
  if (score < 85) return { levelLabel: 'Nivel 4 — Gestionado', semaforo: 'Consolidado', color: '#2E7D32', priority: 'Baja' };
  return { levelLabel: 'Nivel 5 — Optimizado', semaforo: 'Consolidado', color: '#2E7D32', priority: 'Baja' };
}

function getRiskLevelInfo(score100: number): { label: 'Crítico' | 'Alto' | 'Moderado' | 'Bajo'; color: string } {
  if (score100 >= 76) return { label: 'Crítico', color: '#C0392B' };
  if (score100 >= 51) return { label: 'Alto', color: '#D35400' };
  if (score100 >= 26) return { label: 'Moderado', color: '#D48A1A' };
  return { label: 'Bajo', color: '#2E7D32' };
}

function computeIreRows(results: FullDiagnosticResults): { rows: IreDimensionRow[]; weightedSum: number; irePct: number } {
  const areaByNum = new Map(results.areaScores.map(a => [a.areaNumber, a]));
  const rows: IreDimensionRow[] = IRE_DIMENSIONS_META.map(dim => {
    const areaIre = areaByNum.get(dim.areaNum)?.ireScore ?? results.globalIre;
    const exposure = Math.max(1, Math.min(25, Math.round((areaIre / 100) * 24 + 1)));
    const prob = Math.max(1, Math.min(5, Math.round(Math.sqrt(exposure))));
    const impact = Math.max(1, Math.min(5, Math.round(exposure / prob)));
    const realExp = prob * impact;
    const weighted = Number((realExp * dim.weight).toFixed(2));
    const level: IreDimensionRow['level'] =
      realExp >= 20 ? 'Crítico' : realExp >= 13 ? 'Alto' : realExp >= 7 ? 'Moderado' : 'Bajo';
    return {
      code: dim.code,
      name: dim.name,
      weight: dim.weight,
      prob,
      impact,
      exposure: realExp,
      weighted,
      level,
    };
  });
  const weightedSum = Number(rows.reduce((acc, r) => acc + r.weighted, 0).toFixed(2));
  const irePct = Number(((weightedSum / 25) * 100).toFixed(2));
  return { rows, weightedSum, irePct };
}

/* ==================== 7 VECTOR SVG CHARTS ==================== */

function renderGaugeSvg(value: number, label: string, sublabel: string, isRisk: boolean): string {
  const clamped = Math.max(0, Math.min(100, value));
  const angleDeg = 180 - (clamped / 100) * 180;
  const rad = (angleDeg * Math.PI) / 180;
  const cx = 130;
  const cy = 118;
  const r = 84;
  const nx = cx + (r - 12) * Math.cos(rad);
  const ny = cy - (r - 12) * Math.sin(rad);

  const arc = (startPct: number, endPct: number, color: string) => {
    const a0 = ((180 - (startPct / 100) * 180) * Math.PI) / 180;
    const a1 = ((180 - (endPct / 100) * 180) * Math.PI) / 180;
    const x0 = cx + r * Math.cos(a0);
    const y0 = cy - r * Math.sin(a0);
    const x1 = cx + r * Math.cos(a1);
    const y1 = cy - r * Math.sin(a1);
    const large = endPct - startPct > 50 ? 1 : 0;
    return `<path d="M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" fill="none" stroke="${color}" stroke-width="24" />`;
  };

  const segments = isRisk
    ? arc(0, 25, '#2E7D32') + arc(25, 50, '#D48A1A') + arc(50, 75, '#E06D22') + arc(75, 100, '#C0392B')
    : arc(0, 40, '#C0392B') + arc(40, 70, '#D48A1A') + arc(70, 100, '#2E7D32');

  return `<svg viewBox="0 0 260 185" width="245" height="174" xmlns="http://www.w3.org/2000/svg">
    ${segments}
    <text x="30" y="124" font-size="9" fill="#6B7280" text-anchor="middle">0</text>
    <text x="230" y="124" font-size="9" fill="#6B7280" text-anchor="middle">100</text>
    <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#1A1A1A" stroke-width="3.2" stroke-linecap="round" />
    <circle cx="${cx}" cy="${cy}" r="6.5" fill="#1A1A1A" />
    <text x="${cx}" y="146" font-size="24" font-weight="800" fill="#1A1A1A" text-anchor="middle">${clamped.toFixed(1).replace('.', ',')}</text>
    <text x="${cx}" y="161" font-size="8.5" font-weight="700" fill="#4B5563" text-anchor="middle">${esc(label)}</text>
    <text x="${cx}" y="174" font-size="8.5" font-weight="700" fill="#7A1C24" text-anchor="middle">${esc(sublabel)}</text>
  </svg>`;
}

function renderRadar10AxesSvg(internalAreas: FullDiagnosticResults['areaScores']): string {
  const cx = 240;
  const cy = 205;
  const maxR = 142;
  const n = internalAreas.length || 10;

  const rings = [
    { r: maxR, fill: '#EEF6EE' },
    { r: maxR * 0.7, fill: '#FCF7EC' },
    { r: maxR * 0.4, fill: '#FBECEE' },
  ];

  let svg = `<svg viewBox="0 0 480 415" width="460" height="398" xmlns="http://www.w3.org/2000/svg">`;
  rings.forEach(rg => {
    svg += `<circle cx="${cx}" cy="${cy}" r="${rg.r}" fill="${rg.fill}" stroke="#D1D5DB" stroke-width="0.8" />`;
  });
  [20, 40, 60, 80, 100].forEach(val => {
    const r = (val / 100) * maxR;
    svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#D1D5DB" stroke-width="0.7" />`;
    svg += `<text x="${cx + 4}" y="${cy - r + 10}" font-size="8" fill="#6B7280">${val}</text>`;
  });

  const pts: string[] = [];
  const dots: string[] = [];
  const labels: string[] = [];

  internalAreas.forEach((a, i) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const xEnd = cx + maxR * Math.cos(ang);
    const yEnd = cy + maxR * Math.sin(ang);
    svg += `<line x1="${cx}" y1="${cy}" x2="${xEnd.toFixed(1)}" y2="${yEnd.toFixed(1)}" stroke="#E5E7EB" stroke-width="0.9" />`;

    const rVal = (Math.max(5, Math.min(100, a.imeScore)) / 100) * maxR;
    const px = cx + rVal * Math.cos(ang);
    const py = cy + rVal * Math.sin(ang);
    pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);

    const dotColor = a.imeScore < 40 ? '#C0392B' : a.imeScore < 70 ? '#D48A1A' : '#2E7D32';
    dots.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.2" fill="${dotColor}" stroke="#FFFFFF" stroke-width="1.4" />`);

    const vx = cx + (rVal + 14) * Math.cos(ang);
    const vy = cy + (rVal + 14) * Math.sin(ang);
    dots.push(`<text x="${vx.toFixed(1)}" y="${(vy + 3).toFixed(1)}" font-size="9" font-weight="800" fill="#1A1A1A" text-anchor="middle">${a.imeScore}</text>`);

    const lx = cx + (maxR + 28) * Math.cos(ang);
    const ly = cy + (maxR + 24) * Math.sin(ang);
    const anchor = Math.cos(ang) > 0.2 ? 'start' : Math.cos(ang) < -0.2 ? 'end' : 'middle';
    const shortName = a.areaName.length > 22 ? a.areaName.slice(0, 21) + '…' : a.areaName;
    labels.push(`<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" font-size="8.5" font-weight="600" fill="#374151" text-anchor="${anchor}">${esc(shortName)}</text>`);
  });

  svg += `<polygon points="${pts.join(' ')}" fill="#7A1C24" fill-opacity="0.22" stroke="#7A1C24" stroke-width="2.4" />`;
  svg += dots.join('') + labels.join('') + `</svg>`;
  return svg;
}

function renderSortedBarsSvg(internalAreas: FullDiagnosticResults['areaScores']): string {
  const sorted = [...internalAreas].sort((a, b) => b.imeScore - a.imeScore);
  const leftPad = 178;
  const barMaxW = 310;
  const rowH = 23;
  const h = 40 + sorted.length * rowH + 22;

  let svg = `<svg viewBox="0 0 530 ${h}" width="530" height="${h}" xmlns="http://www.w3.org/2000/svg">`;
  const x40 = leftPad + barMaxW * 0.4;
  const x70 = leftPad + barMaxW * 0.7;

  svg += `<line x1="${x40}" y1="22" x2="${x40}" y2="${h - 20}" stroke="#C0392B" stroke-width="1" stroke-dasharray="3,3" />`;
  svg += `<text x="${x40}" y="14" font-size="8.5" font-weight="700" fill="#C0392B" text-anchor="middle">Crítico &lt; 40</text>`;
  svg += `<line x1="${x70}" y1="22" x2="${x70}" y2="${h - 20}" stroke="#2E7D32" stroke-width="1" stroke-dasharray="3,3" />`;
  svg += `<text x="${x70}" y="14" font-size="8.5" font-weight="700" fill="#2E7D32" text-anchor="middle">Consolidado ≥ 70</text>`;

  sorted.forEach((a, i) => {
    const y = 28 + i * rowH;
    const w = Math.max(4, (a.imeScore / 100) * barMaxW);
    const fill = a.imeScore < 40 ? '#C0392B' : a.imeScore < 70 ? '#D48A1A' : '#2E7D32';
    svg += `<text x="${leftPad - 8}" y="${y + 12}" font-size="9" fill="#374151" text-anchor="end">${esc(a.areaName)}</text>`;
    svg += `<rect x="${leftPad}" y="${y + 2}" width="${w.toFixed(1)}" height="13" rx="2" fill="${fill}" />`;
    svg += `<text x="${(leftPad + w + 6).toFixed(1)}" y="${y + 12}" font-size="9.5" font-weight="800" fill="#1A1A1A">${a.imeScore}</text>`;
  });

  [0, 20, 40, 60, 80, 100].forEach(tick => {
    const tx = leftPad + (tick / 100) * barMaxW;
    svg += `<text x="${tx}" y="${h - 6}" font-size="8" fill="#6B7280" text-anchor="middle">${tick}</text>`;
  });
  svg += `</svg>`;
  return svg;
}

function renderRiskHeatmap5x5Svg(rows: IreDimensionRow[]): string {
  const cell = 56;
  const x0 = 62;
  const y0 = 18;
  const cellColor = (p: number, imp: number) => {
    const s = p * imp;
    if (s >= 20) return '#F3CECF';
    if (s >= 13) return '#F9DFC7';
    if (s >= 7) return '#FBF2CF';
    return '#D8ECD9';
  };

  let svg = `<svg viewBox="0 0 380 340" width="370" height="330" xmlns="http://www.w3.org/2000/svg">`;
  for (let p = 5; p >= 1; p--) {
    const rowIdx = 5 - p;
    for (let imp = 1; imp <= 5; imp++) {
      const colIdx = imp - 1;
      const rx = x0 + colIdx * cell;
      const ry = y0 + rowIdx * cell;
      svg += `<rect x="${rx}" y="${ry}" width="${cell}" height="${cell}" fill="${cellColor(p, imp)}" stroke="#FFFFFF" stroke-width="1.5" />`;
    }
    svg += `<text x="${x0 - 8}" y="${y0 + rowIdx * cell + 31}" font-size="8.5" fill="#4B5563" text-anchor="end">${p}</text>`;
  }
  for (let imp = 1; imp <= 5; imp++) {
    svg += `<text x="${x0 + (imp - 1) * cell + 28}" y="${y0 + 5 * cell + 16}" font-size="8.5" fill="#4B5563" text-anchor="middle">${imp}</text>`;
  }
  svg += `<text x="${x0 + 2.5 * cell}" y="${y0 + 5 * cell + 32}" font-size="9" font-weight="700" fill="#1A1A1A" text-anchor="middle">IMPACTO si ocurre (1 Mínimo → 5 Crítico)</text>`;
  svg += `<text x="16" y="${y0 + 2.5 * cell}" font-size="9" font-weight="700" fill="#1A1A1A" text-anchor="middle" transform="rotate(-90 16 ${y0 + 2.5 * cell})">PROBABILIDAD (1–5)</text>`;

  // Group bubbles per (prob, impact) cell so they never overlap
  const cellGroups = new Map<string, IreDimensionRow[]>();
  rows.forEach(r => {
    const key = `${r.prob}-${r.impact}`;
    const list = cellGroups.get(key) || [];
    list.push(r);
    cellGroups.set(key, list);
  });

  cellGroups.forEach((group, key) => {
    const [p, imp] = key.split('-').map(Number);
    const cxBase = x0 + (imp - 1) * cell + cell / 2;
    const cyBase = y0 + (5 - p) * cell + cell / 2;
    group.forEach((r, idx) => {
      const offsetX = group.length === 1 ? 0 : (idx - (group.length - 1) / 2) * 18;
      const offsetY = group.length > 2 ? (idx % 2 === 0 ? -9 : 9) : 0;
      const bg = r.exposure >= 20 ? '#7A1C24' : '#1A1A1A';
      svg += `<circle cx="${(cxBase + offsetX).toFixed(1)}" cy="${(cyBase + offsetY).toFixed(1)}" r="10.5" fill="${bg}" stroke="#FFFFFF" stroke-width="1.2" />`;
      svg += `<text x="${(cxBase + offsetX).toFixed(1)}" y="${(cyBase + offsetY + 3.2).toFixed(1)}" font-size="7.5" font-weight="700" fill="#FFFFFF" text-anchor="middle">${r.code}</text>`;
    });
  });

  svg += `</svg>`;
  return svg;
}

function renderMaturityVsRiskSvg(internalAreas: FullDiagnosticResults['areaScores']): string {
  const leftPad = 175;
  const barMaxW = 300;
  const rowH = 26;
  const h = 24 + internalAreas.length * rowH + 26;

  let svg = `<svg viewBox="0 0 530 ${h}" width="530" height="${h}" xmlns="http://www.w3.org/2000/svg">`;
  internalAreas.forEach((a, i) => {
    const y = 10 + i * rowH;
    const wIme = Math.max(3, (a.imeScore / 100) * barMaxW);
    const wIre = Math.max(3, (a.ireScore / 100) * barMaxW);
    svg += `<text x="${leftPad - 8}" y="${y + 14}" font-size="8.5" fill="#374151" text-anchor="end">${esc(a.areaName)}</text>`;
    svg += `<rect x="${leftPad}" y="${y + 2}" width="${wIme.toFixed(1)}" height="8.5" rx="1.5" fill="#1A1A1A" />`;
    svg += `<text x="${(leftPad + wIme + 4).toFixed(1)}" y="${y + 9.5}" font-size="8" font-weight="700" fill="#1A1A1A">${a.imeScore}</text>`;
    svg += `<rect x="${leftPad}" y="${y + 12}" width="${wIre.toFixed(1)}" height="8.5" rx="1.5" fill="#7A1C24" />`;
    svg += `<text x="${(leftPad + wIre + 4).toFixed(1)}" y="${y + 19.5}" font-size="8" font-weight="700" fill="#7A1C24">${a.ireScore}</text>`;
  });
  // Legend
  svg += `<rect x="330" y="${h - 18}" width="12" height="7" fill="#1A1A1A" /><text x="346" y="${h - 11.5}" font-size="8.5" fill="#1A1A1A">Madurez (IME)</text>`;
  svg += `<rect x="425" y="${h - 18}" width="12" height="7" fill="#7A1C24" /><text x="441" y="${h - 11.5}" font-size="8.5" fill="#7A1C24">Riesgo (IRE)</text>`;
  svg += `</svg>`;
  return svg;
}

function renderQuadrantSvg(clientName: string, ime: number, ire: number): string {
  const x0 = 56;
  const y0 = 16;
  const w = 320;
  const h = 240;
  const px = x0 + (Math.max(5, Math.min(95, ime)) / 100) * w;
  const py = y0 + (1 - Math.max(5, Math.min(95, ire)) / 100) * h;
  const tx = x0 + 0.78 * w;
  const ty = y0 + 0.78 * h;

  return `<svg viewBox="0 0 420 295" width="410" height="288" xmlns="http://www.w3.org/2000/svg">
    <rect x="${x0}" y="${y0}" width="${w / 2}" height="${h / 2}" fill="#FBECEE" />
    <rect x="${x0 + w / 2}" y="${y0}" width="${w / 2}" height="${h / 2}" fill="#FCF6E8" />
    <rect x="${x0}" y="${y0 + h / 2}" width="${w / 2}" height="${h / 2}" fill="#FBF5EE" />
    <rect x="${x0 + w / 2}" y="${y0 + h / 2}" width="${w / 2}" height="${h / 2}" fill="#EAF5EB" />
    <line x1="${x0 + w / 2}" y1="${y0}" x2="${x0 + w / 2}" y2="${y0 + h}" stroke="#D1D5DB" stroke-width="1" />
    <line x1="${x0}" y1="${y0 + h / 2}" x2="${x0 + w}" y2="${y0 + h / 2}" stroke="#D1D5DB" stroke-width="1" />
    <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="#9CA3AF" stroke-width="1" />
    <text x="${x0 + w * 0.25}" y="${y0 + 22}" font-size="9.5" font-weight="700" fill="#7A1C24" text-anchor="middle">Zona de fragilidad</text>
    <text x="${x0 + w * 0.25}" y="${y0 + 34}" font-size="8" fill="#6B7280" text-anchor="middle">Estabilizar primero</text>
    <text x="${x0 + w * 0.75}" y="${y0 + 22}" font-size="9.5" font-weight="700" fill="#92400E" text-anchor="middle">Fuerte pero expuesta</text>
    <text x="${x0 + w * 0.75}" y="${y0 + 34}" font-size="8" fill="#6B7280" text-anchor="middle">Blindar antes de crecer</text>
    <text x="${x0 + w * 0.25}" y="${y0 + h - 22}" font-size="9.5" font-weight="700" fill="#4B5563" text-anchor="middle">Margen para construir</text>
    <text x="${x0 + w * 0.25}" y="${y0 + h - 10}" font-size="8" fill="#6B7280" text-anchor="middle">Ordenar sin urgencias</text>
    <text x="${x0 + w * 0.75}" y="${y0 + h - 22}" font-size="9.5" font-weight="700" fill="#1B5E20" text-anchor="middle">Empresa consolidada</text>
    <text x="${x0 + w * 0.75}" y="${y0 + h - 10}" font-size="8" fill="#6B7280" text-anchor="middle">Acelerar crecimiento</text>
    <line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#1A1A1A" stroke-width="1.6" stroke-dasharray="5,4" />
    <text x="${((px + tx) / 2 + 12).toFixed(1)}" y="${((py + ty) / 2 - 4).toFixed(1)}" font-size="8" font-style="italic" fill="#1A1A1A">Camino del Master Plan</text>
    <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="8" fill="#7A1C24" stroke="#FFFFFF" stroke-width="2" />
    <text x="${Math.min(x0 + w - 10, px + 14).toFixed(1)}" y="${Math.max(y0 + 18, py - 10).toFixed(1)}" font-size="8.5" font-weight="800" fill="#7A1C24">${esc(clientName.toUpperCase())} HOY (IME ${ime} · IRE ${ire})</text>
    <text x="${x0 + w / 2}" y="${y0 + h + 24}" font-size="9" font-weight="600" fill="#374151" text-anchor="middle">Madurez (IME) → más empresa construida</text>
    <text x="16" y="${y0 + h / 2}" font-size="9" font-weight="600" fill="#374151" text-anchor="middle" transform="rotate(-90 16 ${y0 + h / 2})">Riesgo (IRE) → más expuesta</text>
  </svg>`;
}

/* ==================== DETERMINISTIC FALLBACK BUILDER ==================== */

export function buildFallbackNarrative(input: ExecutivePdfInput): ExecutiveReportNarrative {
  const { client, results, qualitativeAnswers = {} } = input;
  const internalAreas = results.areaScores.filter(a => a.areaNumber <= 10);
  const sortedByIme = [...internalAreas].sort((a, b) => b.imeScore - a.imeScore);
  const bestAreas = sortedByIme.slice(0, 3);
  const weakAreas = [...internalAreas].sort((a, b) => a.imeScore - b.imeScore).slice(0, 3);
  const partners = client.client_lead_name || `Directorio de ${client.name}`;

  const ejes: ExecutiveReportAxisNarrative[] = internalAreas.map(area => {
    const areaDef = DIAGNOSTIC_AREAS.find(d => d.number === area.areaNumber);
    const areaQs = areaDef?.questions || [];
    const answeredNotes = areaQs
      .map(q => ({ q, qa: qualitativeAnswers[q.id] }))
      .filter(x => x.qa?.answer);

    const situacionActual =
      answeredNotes.length > 0
        ? [
            answeredNotes.slice(0, 3).map(x => x.qa!.answer).join(' '),
            answeredNotes.slice(3, 6).map(x => x.qa!.answer).join(' '),
          ].filter(Boolean)
        : [
            `El eje ${area.areaName} presenta un Índice de Madurez de ${area.imeScore}/100 y un Riesgo asociado de ${area.ireScore}/100 sobre ${area.answeredCount}/${area.totalQuestions} preguntas relevadas.`,
          ];

    const hallazgos = answeredNotes.slice(0, 4).map(x => ({
      titulo: x.q.code,
      detalle: x.qa!.answer,
    }));

    return {
      areaNumber: area.areaNumber,
      subtitulo: areaDef?.description || `Evaluación integral del eje ${area.areaName}.`,
      situacionActual,
      hallazgos: hallazgos.length > 0 ? hallazgos : [{ titulo: 'Relevamiento base', detalle: `Se relevaron ${area.answeredCount} de ${area.totalQuestions} preguntas en el área.` }],
      fortalezas: [
        {
          titulo: area.imeScore >= 50 ? 'Base operativa sólida' : 'Disposición al ordenamiento',
          detalle: `Capacidad demostrada en ${area.areaName} con margen claro de institucionalización.`,
        },
      ],
      brechas: [
        `Formalizar procedimientos escritos, roles e indicadores clave en ${area.areaName} para reducir la brecha hacia el OMV.`,
        `Consolidar tableros de control y seguimiento periódico sin depender de la memoria operativa de los socios.`,
      ],
      riesgos: [
        `Exposición operativa y de gestión estimada en ${area.ireScore}/100 ante crecimiento de volumen sin estandarización.`,
      ],
      porqueMadurez: `El eje alcanza ${area.imeScore}/100 (${getMaturityLevelInfo(area.imeScore).levelLabel}) según las ${area.answeredCount} preguntas auditadas en las sesiones con el Directorio.`,
      porqueRiesgo: `La exposición asociada de ${area.ireScore}/100 refleja el impacto potencial de las brechas no formalizadas sobre la continuidad y rentabilidad.`,
      recomendacion: `Priorizar la formalización práctica de los procesos clave de ${area.areaName}, asignando responsable único, rutina de control e indicador mensual dentro del Master Plan Estratégico.`,
    };
  });

  return {
    cartaSaludo: `Estimados ${partners}:`,
    cartaParrafos: [
      `Con este informe cerramos la primera etapa del proceso de tutoría estratégica iniciado junto a ${client.name}. Su propósito es poner sobre la mesa una fotografía ordenada, objetiva y basada en las sesiones de relevamiento sobre dónde está hoy la organización.`,
      `El diagnóstico analiza los diez ejes internos del modelo PyME 360° de GS Consultora más el contexto externo (PESTEL), consolidando las ${results.totalAnswered} respuestas relevadas sobre el catálogo de ${results.totalQuestions} preguntas (Rev. 10/11) para calcular el Índice de Madurez Empresarial (IME) y el Índice de Riesgo Empresarial (IRE).`,
      `Este documento no reemplaza al Master Plan Estratégico ni a la Matriz de Riesgos: constituye la línea base oficial sobre la cual construiremos prioridades, responsables, plazos e indicadores en la siguiente etapa.`,
    ],
    resumenSituacion: [
      `${client.name} (${client.industry || 'PyME'}) cuenta con fortalezas técnicas y comerciales claras que sostuvieron su crecimiento hasta la fecha, pero presenta brechas de formalización interna que exigen profesionalizar la estructura de gestión antes de escalar al siguiente nivel.`,
      `El Índice de Madurez Empresarial (IME) es de ${results.globalIme} sobre 100 (${getMaturityLevelInfo(results.globalIme).levelLabel}) y el Índice de Riesgo Empresarial (IRE) es de ${results.globalIre} sobre 100 (${getRiskLevelInfo(results.globalIre).label}).`,
    ],
    principalesFortalezas: bestAreas.map(a => ({
      titulo: a.areaName,
      detalle: `Madurez destacada de ${a.imeScore}/100, base clave para apalancar la profesionalización.`,
    })),
    principalesRiesgos: weakAreas.map(a => ({
      titulo: `${a.areaName} (IME ${a.imeScore} · IRE ${a.ireScore})`,
      detalle: `Brecha prioritaria que concentra exposición operativa y dependencia de los socios.`,
    })),
    oportunidadesDetectadas: [
      { titulo: 'Escalabilidad con estructura', detalle: 'Ordenar procesos, números y gobierno habilita capturar clientes y proyectos de mayor envergadura.' },
      { titulo: 'Profesionalización del Directorio', detalle: 'Separar el rol de dueño del rol operativo libera capacidad estratégica semanal.' },
    ],
    nivelMadurezLectura: `Los ejes más altos son ${bestAreas.map(a => `${a.areaName} (${a.imeScore})`).join(', ')}; los más rezagados son ${weakAreas.map(a => `${a.areaName} (${a.imeScore})`).join(', ')}.`,
    conclusionEjecutiva: `El desafío central de ${client.name} no es solo crecer en volumen, sino construir el sistema de gestión (gobierno, números, procesos y blindaje) que sostenga ese crecimiento con previsibilidad y menor riesgo patrimonial.`,
    perfilActividad: `${client.name} opera en el sector de ${client.industry || 'servicios y proyectos'}. El presente diagnóstico consolida el relevamiento integral de las 11 áreas organizacionales.`,
    cifrasClave: [
      { valor: `${results.globalIme}/100`, etiqueta: 'Índice de Madurez (IME)' },
      { valor: `${results.globalIre}/100`, etiqueta: 'Índice de Riesgo (IRE)' },
      { valor: `${results.totalAnswered}/${results.totalQuestions}`, etiqueta: 'Preguntas auditadas (Rev10)' },
      { valor: `${results.pentagon.promedioGeneral}/10`, etiqueta: 'Promedio Pentágono del Orden' },
    ],
    trayectoriaTexto: `${client.name} consolidó su posicionamiento gracias al oficio y empuje de sus socios, iniciando en 2026 el proceso de profesionalización junto a GS Consultora con horizonte en el OMV 2029.`,
    mercadoClientes: `El posicionamiento actual se apoya en la confianza construida con clientes recurrentes, con oportunidad clara de ordenar la propuesta comercial para segmentos de mayor escala.`,
    competenciaTexto: `Frente a competidores informales y estructuras más grandes, la diferenciación sostenible requiere respaldar la calidad técnica con procesos trazables, seguridad y gestión profesional.`,
    estructuraTexto: `La estructura actual concentra decisiones clave en los socios, requiriendo descripciones de puesto escritas, delegación progresiva y rutinas de control.`,
    desafiosObservados: weakAreas.map(a => `Elevar la madurez de ${a.areaName} (hoy en ${a.imeScore}/100) reduciendo su exposición al riesgo (${a.ireScore}/100).`),
    informacionPendiente: [
      'Confirmación de métricas financieras consolidadas (margen neto por unidad/proyecto y proyección de caja a 90 días).',
      'Validación humana final por parte del consultor líder en el formulario de Diagnóstico 360°.',
    ],
    ejes,
    foda: {
      fortalezas: results.foda.fortalezas.slice(0, 6).map(f => f.text),
      debilidades: results.foda.debilidades.slice(0, 6).map(d => d.text),
      oportunidades: ['Demanda de clientes corporativos que valoran orden, trazabilidad y cumplimiento.', 'Incorporación de herramientas digitales e IA en gestión y documentación.'],
      amenazas: ['Exigencias crecientes de cumplimiento legal, laboral y de seguridad.', 'Volatilidad macroeconómica y presión competitiva por precio.'],
      interpretacion: `Las fortalezas de ${client.name} se apoyan en su capacidad técnica y reputación; las debilidades son de sistema de gestión. Ordenar la gestión interna es la condición necesaria para capturar las oportunidades del entorno.`,
    },
    fodaCruzado: {
      atacar: ['Apalancar las fortalezas técnicas y comerciales para captar clientes de mayor escala.'],
      reorientar: ['Formalizar gobierno, procesos y finanzas para cumplir estándares de clientes corporativos.'],
      defender: ['Diferenciarse de la competencia informal con trazabilidad, cumplimiento y respaldo técnico.'],
      blindar: ['Separar patrimonio personal, formalizar contratos/seguros y constituir fondo de reserva.'],
    },
    pestel: {
      politico: 'Entorno regulatorio y sectorial que demanda habilitaciones y cumplimiento formal.',
      economico: 'Inflación y tipo de cambio exigen mecanismos de actualización de precios y control de caja.',
      social: 'Escasez de talento calificado y necesidad de propuestas laborales claras.',
      tecnologico: 'Adopción creciente de digitalización, tableros de gestión e inteligencia artificial.',
      ecologico: 'Estándares ambientales y de seguridad cada vez más exigentes en clientes grandes.',
      legal: 'Cumplimiento laboral, societario, ART y cobertura de seguros ante siniestros.',
      sintesis: 'El entorno premia a las organizaciones que se profesionalizan primero y penaliza la informalidad.',
    },
    porter: {
      competencia: { nivel: 'Moderada-Alta', detalle: 'Conviven actores informales por precio y empresas formalizadas de mayor estructura.' },
      nuevosCompetidores: { nivel: 'Media', detalle: 'Ingreso de competidores con procesos estandarizados y mayor respaldo financiero.' },
      clientes: { nivel: 'Media', detalle: 'Clientes institucionales comparan respaldo, plazos y transparencia.' },
      proveedores: { nivel: 'Baja-Media', detalle: 'Red local consolidada pero sensible a compras sin planificación.' },
      sustitutos: { nivel: 'Media', detalle: 'Soluciones industrializadas y nuevos modelos de contratación.' },
      conclusion: 'La mejor defensa estratégica es profesionalizar la gestión interna para convertirse en un socio confiable y escalable.',
    },
    actores: {
      clientes: ['Clientes institucionales recurrentes', 'Clientes particulares', 'Nuevos segmentos corporativos'],
      operacion: ['Equipo interno de oficina', 'Contratistas y especialistas', 'Proveedores clave'],
      entorno: ['Estudio contable / legal', 'ART y aseguradoras', 'Organismos de control', 'GS Consultora'],
    },
    causaRaizTitulo: 'La operación creció más rápido que la estructura de gestión que la sostiene',
    causaRaizTexto: `Los hallazgos en los 10 ejes responden a un mismo patrón: la capacidad técnica de ${client.name} escaló más rápido que sus procesos, finanzas y gobierno societario.`,
    hallazgosEstrategicos: weakAreas.concat(bestAreas).slice(0, 6).map((a, idx) => ({
      titulo: `${a.areaName} (${a.imeScore}/100)`,
      resumen: `IME ${a.imeScore} · IRE ${a.ireScore}`,
      detalle: `Patrón transversal #${idx + 1} detectado en ${a.areaName}, con impacto directo sobre la capacidad de escalar con previsibilidad.`,
    })),
    objetivosEstrategicos: [
      { codigo: 'OE 1', titulo: 'Ordenar el gobierno y liberar a los socios', ejes: 'Dirección · RR.HH.', conectaOmv: 'OMV · Dirección estratégica', descripcion: 'Formalizar protocolo societario, organigrama y reuniones de Directorio separadas de la operación.' },
      { codigo: 'OE 2', titulo: 'Blindaje societario y separación patrimonial', ejes: 'Finanzas · Seguridad', conectaOmv: 'OMV · Protección patrimonial', descripcion: 'Separar cuentas bancarias, encuadrar contratos y adecuar coberturas de seguros y ART.' },
      { codigo: 'OE 3', titulo: 'Gestionar con números y flujo de caja', ejes: 'Administración y Finanzas', conectaOmv: 'OMV · Previsibilidad financiera', descripcion: 'Implementar flujo de caja proyectado, fondo de reserva y rentabilidad real por proyecto.' },
      { codigo: 'OE 4', titulo: 'Ordenar compras y abastecimiento', ejes: 'Operaciones · Proveedores', conectaOmv: 'OMV · Eficiencia operativa', descripcion: 'Instituir canal único de pedidos, orden de compra digital y control de recepción.' },
      { codigo: 'OE 5', titulo: 'Documentar los procesos críticos', ejes: 'Procesos · Calidad', conectaOmv: 'OMV · Sistema de gestión', descripcion: 'Escribir instructivos simples de los procesos centrales y tableros de seguimiento.' },
      { codigo: 'OE 6', titulo: 'Posicionamiento comercial proactivo', ejes: 'Comercial · Clientes', conectaOmv: 'OMV · Crecimiento sostenible', descripcion: 'Medir conversión de presupuestos, activar presencia digital y preparar oferta corporativa.' },
    ],
    conclusiones: {
      estadoActual: `${client.name} cuenta con una base técnica y humana valiosa, con un IME de ${results.globalIme}/100 que refleja una etapa de transición hacia la gestión por sistemas.`,
      capacidadCrecimiento: 'Alta, condicionada a ordenar gobierno, números, procesos y coberturas antes de absorber mayor escala.',
      nivelPreparacion: 'Preparación parcial: cuenta con el oficio y la reputación (lo más difícil de construir) y necesita estructurar la gestión con método a través del Master Plan Estratégico.',
    },
    diagnosticoGeneralGS: [
      `${client.name} demuestra una sólida capacidad de ejecución y confianza en el mercado, pero el crecimiento sostenido exige pasar de una gestión centrada en los socios a una empresa gestionada por sistemas.`,
      `Las brechas detectadas no son fallas aisladas sino manifestaciones del mismo fenómeno de transición PyME. Abordarlas en secuencia ordenada permitirá capturar nuevas oportunidades sin sobrecargar a los socios ni exponer su patrimonio.`,
    ],
    diagnosticoEnSintesis: `El desafío de ${client.name} no es solo crecer más, sino construir la estructura capaz de sostener ese crecimiento con orden, previsibilidad y rentabilidad.`,
    secuenciaMasterPlan: 'Por el cruce de madurez y riesgo, se recomienda priorizar: 1) Gobierno y blindaje societario (OE 1 y OE 2); 2) Números y caja (OE 3); 3) Abastecimiento y procesos clave (OE 4 y OE 5); y 4) Posicionamiento comercial (OE 6).',
  };
}

/* ==================== AI GENERATOR WITH LOCAL CACHE ==================== */

export async function generateOrFetchExecutiveNarrative(input: ExecutivePdfInput): Promise<ExecutiveReportNarrative> {
  if (input.narrativeOverride) return input.narrativeOverride;

  const transcriptsList = input.transcriptsSummary || [];
  const sessionsCount = input.sessionsCount ?? transcriptsList.length;
  const cacheKey = input.client.id ? `gs_exec_report_narrative_v2_${input.client.id}` : null;
  if (cacheKey) {
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (
          parsed?.narrative?.ejes?.length >= 10 &&
          parsed?.answeredCount === input.results.totalAnswered &&
          parsed?.sessionsCount === sessionsCount
        ) {
          return parsed.narrative as ExecutiveReportNarrative;
        }
      }
    } catch {
      // ignore cache errors
    }
  }

  try {
    const allQs = getAllDiagnosticQuestions();
    const qual = input.qualitativeAnswers || {};
    const quant = input.diagnosticAnswers || {};
    const answeredSummary = allQs
      .filter(q => qual[q.id]?.answer || quant[q.id])
      .map(q => {
        const quantVal = quant[q.id];
        const opt = quantVal ? q.options.find(o => o.value === quantVal) : undefined;
        const qualEntry = qual[q.id];
        const combinedAnswer = [
          opt ? `Opción seleccionada: ${opt.shortLabel} (${opt.label})` : '',
          qualEntry?.answer ? `Evidencia: ${qualEntry.answer.slice(0, 320)}` : '',
          qualEntry?.quote && qualEntry.quote !== qualEntry.answer ? `Cita: "${qualEntry.quote.slice(0, 180)}"` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        return {
          code: q.code,
          area: DIAGNOSTIC_AREAS.find(a => a.id === q.areaId)?.name || q.areaId,
          q: q.title,
          a: combinedAnswer.slice(0, 420),
        };
      });

    if (answeredSummary.length >= 1 || transcriptsList.length >= 1) {
      const basePayload = {
        organization_id: input.client.id || null,
        client_name: input.client.name,
        industry: input.client.industry || 'PyME',
        project_code: input.projectCode || '26-000',
        partners: input.client.client_lead_name || `Directorio de ${input.client.name}`,
        consultants: input.consultants || 'Equipo GS Consultora',
        omv_text: input.omvText || '',
        sessions_count: sessionsCount,
        global_ime: input.results.globalIme,
        global_ire: input.results.globalIre,
        area_scores: input.results.areaScores.filter(a => a.areaNumber <= 10),
        answered_summary: answeredSummary,
        transcripts_summary: transcriptsList,
      };

      const [coreRes, axesRes] = await Promise.all([
        supabase.functions.invoke('gobernanza-ai', {
          body: { action: 'generate_executive_report', payload: { ...basePayload, part: 'core' } },
        }),
        supabase.functions.invoke('gobernanza-ai', {
          body: { action: 'generate_executive_report', payload: { ...basePayload, part: 'axes' } },
        }),
      ]);

      const fallback = buildFallbackNarrative(input);
      const coreReport = !coreRes.error && coreRes.data?.success ? coreRes.data.report : null;
      const axesReport = !axesRes.error && axesRes.data?.success ? axesRes.data.report : null;

      if (coreReport || axesReport) {
        const merged: ExecutiveReportNarrative = {
          ...fallback,
          ...(coreReport || {}),
          ejes: Array.isArray(axesReport?.ejes) && axesReport.ejes.length >= 8 ? axesReport.ejes : fallback.ejes,
        };
        if (cacheKey) {
          try {
            localStorage.setItem(
              cacheKey,
              JSON.stringify({
                answeredCount: input.results.totalAnswered,
                sessionsCount,
                narrative: merged,
              })
            );
          } catch {
            // ignore quota
          }
        }
        return merged;
      }
    }
  } catch (err) {
    console.warn('[gsExecutivePdfGenerator] AI narrative fallback:', err);
  }

  return buildFallbackNarrative(input);
}

/* ==================== FULL A4 EDITORIAL HTML BUILDER ==================== */

export function buildGsExecutiveReportHtml(input: ExecutivePdfInput, narrative: ExecutiveReportNarrative): string {
  const { client, results } = input;
  const projectCode = input.projectCode || '26-028';
  const consultants = input.consultants || 'GS Consultora — Equipo Consultor Senior';
  const partners = client.client_lead_name || `Directorio de ${client.name}`;
  const dateStr = new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
  const omvHorizon = input.omvHorizon || 'Agosto de 2029';

  const internalAreas = results.areaScores.filter(a => a.areaNumber <= 10);
  const ireCalc = computeIreRows(results);
  const imeLevel = getMaturityLevelInfo(results.globalIme);
  const ireLevel = getRiskLevelInfo(ireCalc.irePct);

  const initials = client.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('');

  const axesHtml = internalAreas
    .map(area => {
      const n = narrative.ejes.find(e => e.areaNumber === area.areaNumber) || buildFallbackNarrative(input).ejes[area.areaNumber - 1];
      const mInfo = getMaturityLevelInfo(area.imeScore);
      const rInfo = getRiskLevelInfo(area.ireScore);
      return `
      <section class="page-break axis-section">
        <h3 class="axis-title">Eje ${area.areaNumber} — ${esc(area.areaName)}</h3>
        <p class="subtitle-italic">${esc(n?.subtitulo || '')}</p>

        <h4>Situación actual</h4>
        ${(n?.situacionActual || []).map(p => `<p>${esc(p)}</p>`).join('')}

        <h4>Hallazgos principales</h4>
        <ul class="gs-list">
          ${(n?.hallazgos || []).map(h => `<li><strong>${esc(h.titulo)}.</strong> ${esc(h.detalle)}</li>`).join('')}
        </ul>

        <h4>Fortalezas</h4>
        <ul class="gs-list">
          ${(n?.fortalezas || []).map(f => `<li><strong>${esc(f.titulo)}.</strong> ${esc(f.detalle)}</li>`).join('')}
        </ul>

        <h4>Brechas de gestión</h4>
        <ul class="gs-list">
          ${(n?.brechas || []).map(b => `<li>${esc(b)}</li>`).join('')}
        </ul>

        <h4>Riesgos identificados</h4>
        <ul class="gs-list">
          ${(n?.riesgos || []).map(r => `<li>${esc(r)}</li>`).join('')}
        </ul>

        <h4>Madurez, riesgo y recomendación estratégica</h4>
        <table class="axis-score-card">
          <tr>
            <td class="dark-cell" style="width:20%">Nivel de madurez (IME)</td>
            <td class="light-cell" style="width:30%">
              <div style="font-weight:700;color:#1A1A1A">${esc(mInfo.levelLabel)}</div>
              <div style="font-weight:700;color:${mInfo.color}">Puntaje ${area.imeScore}/100 · ${esc(mInfo.semaforo)}</div>
            </td>
            <td class="dark-cell" style="width:20%">Riesgo asociado (IRE del eje)</td>
            <td class="light-cell" style="width:30%">
              <div style="font-weight:700;color:${rInfo.color}">${area.ireScore}/100 · ${esc(rInfo.label)}</div>
              <div style="color:#4B5563">Prioridad: ${esc(mInfo.priority)}</div>
            </td>
          </tr>
        </table>
        <p><strong>Por qué este nivel de madurez.</strong> ${esc(n?.porqueMadurez || '')}</p>
        <p><strong>Por qué este nivel de riesgo.</strong> ${esc(n?.porqueRiesgo || '')}</p>

        <div class="callout-bordo">
          <div class="callout-title">Recomendación estratégica</div>
          <p style="margin:0">${esc(n?.recomendacion || '')}</p>
        </div>
      </section>`;
    })
    .join('');

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Informe Ejecutivo de Diagnóstico Estratégico — ${esc(client.name)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    @page {
      size: A4;
      margin: 16mm 16mm 18mm 16mm;
      @bottom-left {
        content: "GS Consultora · Informe de Diagnóstico Estratégico — ${esc(client.name)} · Powered by Grow Labs";
        font-family: 'Inter', sans-serif;
        font-size: 7.5pt;
        color: #6B7280;
      }
      @bottom-right {
        content: "Página " counter(page) " de " counter(pages);
        font-family: 'Inter', sans-serif;
        font-size: 7.5pt;
        font-weight: 700;
        color: #7A1C24;
      }
    }
    @page :first {
      @bottom-left { content: none; }
      @bottom-right { content: none; }
    }
    * { box-sizing: border-box; }
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #1F2937;
      background: #F3F4F6;
      margin: 0;
      padding: 0;
      font-size: 10pt;
      line-height: 1.5;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .print-toolbar {
      position: sticky;
      top: 0;
      z-index: 999;
      background: #1A1A1A;
      color: #FFFFFF;
      padding: 10px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 3px solid #7A1C24;
    }
    .print-btn {
      background: #7A1C24;
      color: #FFFFFF;
      border: none;
      padding: 8px 18px;
      border-radius: 6px;
      font-weight: 700;
      font-size: 12px;
      cursor: pointer;
    }
    .print-btn:hover { background: #5E141B; }
    .doc-container {
      max-width: 210mm;
      margin: 18px auto 40px auto;
      background: #FFFFFF;
      padding: 18mm 18mm;
      box-shadow: 0 10px 35px rgba(0,0,0,0.12);
    }
    @media print {
      body { background: #FFFFFF; }
      .print-toolbar { display: none !important; }
      .doc-container { max-width: none; margin: 0; padding: 0; box-shadow: none; }
      .page-break { page-break-before: always; break-before: page; }
      .avoid-break { page-break-inside: avoid; break-inside: avoid; }
    }
    .running-header {
      text-align: right;
      font-size: 7.5pt;
      color: #6B7280;
      font-style: italic;
      border-bottom: 0.75pt solid #E5E7EB;
      padding-bottom: 4px;
      margin-bottom: 14px;
    }
    h1.section-title {
      font-size: 17pt;
      font-weight: 800;
      color: #1A1A1A;
      border-bottom: 2pt solid #7A1C24;
      padding-bottom: 5px;
      margin: 0 0 8px 0;
    }
    h3.axis-title {
      font-size: 13.5pt;
      font-weight: 800;
      color: #7A1C24;
      margin: 0 0 2px 0;
    }
    h4 {
      font-size: 10.5pt;
      font-weight: 700;
      color: #1A1A1A;
      margin: 12px 0 5px 0;
    }
    .subtitle-italic {
      font-size: 9.2pt;
      color: #6B7280;
      font-style: italic;
      margin: 0 0 12px 0;
    }
    p { margin: 0 0 8px 0; text-align: left; }
    ul.gs-list { margin: 4px 0 10px 0; padding-left: 18px; }
    ul.gs-list li { margin-bottom: 4px; }
    ul.gs-list li::marker { color: #7A1C24; }

    /* Cover Page */
    .cover { text-align: center; padding: 26px 0 10px 0; }
    .cover-brand { font-size: 11pt; font-weight: 800; letter-spacing: 0.24em; color: #7A1C24; }
    .cover-sub { font-size: 9pt; font-style: italic; color: #6B7280; margin-top: 4px; }
    .cover-monogram {
      width: 82px; height: 82px; margin: 28px auto 12px auto;
      border: 3px solid #1A1A1A; border-radius: 12px;
      display: flex; align-items: center; justify-content: center;
      font-size: 26pt; font-weight: 800; color: #1A1A1A; letter-spacing: 0.04em;
    }
    .cover-client-name { font-size: 15pt; font-weight: 800; color: #7A1C24; letter-spacing: 0.14em; margin-bottom: 24px; }
    .cover-rule { border: none; border-top: 2.2pt solid #7A1C24; margin: 18px 0; }
    .cover-title { font-size: 22pt; font-weight: 800; color: #1A1A1A; line-height: 1.2; margin: 12px 0 6px 0; }
    .cover-title-sub { font-size: 14pt; font-weight: 800; color: #7A1C24; letter-spacing: 0.06em; margin-bottom: 12px; }
    .cover-tagline { font-size: 8.8pt; font-style: italic; color: #6B7280; margin-bottom: 22px; }

    /* Tables */
    table.gs-table { width: 100%; border-collapse: collapse; margin: 10px 0 14px 0; font-size: 8.8pt; }
    table.gs-table th { background: #1A1A1A; color: #FFFFFF; font-weight: 700; text-align: left; padding: 6.5px 9px; border: 0.5pt solid #1A1A1A; }
    table.gs-table td { padding: 6px 9px; border: 0.5pt solid #D1D5DB; vertical-align: top; }
    table.gs-table tr:nth-child(even) td { background: #FAF8F5; }
    table.gs-table tr.total-row td { background: #F1ECE3; font-weight: 800; color: #1A1A1A; border-top: 1.5pt solid #1A1A1A; }
    table.meta-table td.label-cell { background: #1A1A1A; color: #FFFFFF; font-weight: 700; width: 24%; }

    table.axis-score-card { width: 100%; border-collapse: collapse; margin: 8px 0 10px 0; font-size: 8.8pt; }
    table.axis-score-card td.dark-cell { background: #1A1A1A; color: #FFFFFF; font-weight: 700; padding: 8px 10px; }
    table.axis-score-card td.light-cell { background: #FAF8F5; padding: 8px 10px; border: 0.5pt solid #D1D5DB; text-align: center; }

    /* Callouts */
    .callout-bordo {
      background: #F6F2EA; border-left: 3.5pt solid #7A1C24;
      padding: 10px 14px; margin: 12px 0; border-radius: 0 4px 4px 0;
    }
    .callout-bordo .callout-title { font-weight: 800; color: #7A1C24; margin-bottom: 4px; font-size: 9.5pt; }
    .callout-amber {
      background: #FDF8EC; border-left: 3.5pt solid #C48A1A;
      padding: 10px 14px; margin: 12px 0; border-radius: 0 4px 4px 0;
    }
    .callout-amber .callout-title { font-weight: 800; color: #9A6700; margin-bottom: 4px; font-size: 9.5pt; }

    /* Grids */
    .gauges-row { display: flex; justify-content: space-around; align-items: center; margin: 14px 0; gap: 12px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 12px 0 16px 0; }
    .kpi-card { background: #FAF8F5; border: 0.75pt solid #E5E0D5; border-radius: 6px; padding: 10px 8px; text-align: center; }
    .kpi-val { font-size: 13pt; font-weight: 800; color: #7A1C24; }
    .kpi-lbl { font-size: 7.5pt; color: #4B5563; margin-top: 3px; }

    .foda-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 10px 0 14px 0; }
    .foda-box { background: #FAF8F5; border: 0.75pt solid #E5E7EB; border-top-width: 3pt; border-radius: 4px; padding: 10px 12px; font-size: 8.6pt; }
    .foda-box h5 { margin: 0 0 6px 0; font-size: 9pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; }

    .pestel-row { display: flex; align-items: stretch; gap: 8px; margin-bottom: 6px; font-size: 8.8pt; }
    .pestel-badge { width: 108px; flex-shrink: 0; background: #1A1A1A; color: #FFFFFF; font-weight: 700; padding: 6px 8px; border-radius: 4px; display: flex; align-items: center; gap: 6px; }
    .pestel-badge.bordo { background: #7A1C24; }
    .pestel-text { flex: 1; background: #FAF8F5; border: 0.5pt solid #E5E7EB; border-radius: 4px; padding: 6px 10px; }

    .porter-grid { display: grid; grid-template-columns: 1fr 1.25fr 1fr; gap: 8px; align-items: center; margin: 12px 0; font-size: 8.2pt; }
    .porter-box { background: #FAF8F5; border: 0.75pt solid #D1D5DB; border-radius: 6px; padding: 8px 10px; }
    .porter-center { background: #7A1C24; color: #FFFFFF; border-radius: 6px; padding: 12px; text-align: center; }

    .oe-card { border: 0.75pt solid #D1D5DB; border-radius: 4px; margin-bottom: 10px; overflow: hidden; }
    .oe-header { background: #7A1C24; color: #FFFFFF; font-weight: 800; font-size: 9.5pt; padding: 6px 12px; }
    .oe-body { background: #FAF8F5; padding: 8px 12px; font-size: 9pt; }
    .oe-meta { font-size: 8pt; font-style: italic; color: #6B7280; margin-top: 4px; }

    .chevron-row { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; margin: 14px 0; }
    .chevron-step { border: 0.75pt solid #D1D5DB; border-radius: 4px; overflow: hidden; font-size: 8pt; }
    .chevron-top { background: #1A1A1A; color: #FFFFFF; padding: 6px 8px; font-weight: 700; }
    .chevron-top.bordo { background: #7A1C24; }
    .chevron-bot { background: #FAF8F5; padding: 6px 8px; color: #4B5563; }

    .chart-center { text-align: center; margin: 10px 0 14px 0; }
    .chart-caption { font-size: 8.2pt; font-style: italic; color: #6B7280; text-align: center; margin-top: 4px; }
    .toc-row { display: flex; justify-content: space-between; border-bottom: 0.5pt dotted #D1D5DB; padding: 4px 0; font-size: 9.5pt; }
    .toc-sub { padding-left: 18px; font-size: 8.8pt; color: #4B5563; }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <div>
      <strong>GS Consultora</strong> · Vista Previa Oficial — Informe Ejecutivo de Diagnóstico Estratégico (${esc(client.name)})
    </div>
    <button class="print-btn" onclick="window.print()">Descargar / Guardar como PDF Oficial (A4)</button>
  </div>

  <div class="doc-container">
    <!-- PORTADA -->
    <div class="cover">
      <div class="cover-brand">G S &nbsp; C O N S U L T O R A</div>
      <div class="cover-sub">Desarrollo y Aceleración de PyMEs · Sistema Metodológico Integrado PyME 2.0</div>
      ${
        client.logo_url
          ? `<div style="margin:24px auto 12px auto;display:flex;justify-content:center;align-items:center"><img src="${esc(client.logo_url)}" alt="${esc(client.name)}" style="max-height:120px;max-width:260px;object-fit:contain;display:block" /></div>`
          : `<div class="cover-monogram">${esc(initials)}</div>`
      }
      <div class="cover-client-name">${esc(client.name.toUpperCase())}</div>
      <hr class="cover-rule" />
      <div class="cover-title">INFORME EJECUTIVO<br/>DE DIAGNÓSTICO ESTRATÉGICO</div>
      <div class="cover-title-sub">${esc(client.name.toUpperCase())}</div>
      <hr class="cover-rule" />
      <div class="cover-tagline">Construir desde la empresa que queremos ser · Diagnóstico Integral 360° · Horizonte OMV: ${esc(omvHorizon)}</div>

      <table class="gs-table meta-table" style="text-align:left;margin-top:20px">
        <tr><td class="label-cell">Empresa</td><td>${esc(client.name)} · Código cliente ${esc(projectCode)}</td></tr>
        <tr><td class="label-cell">Sector</td><td>${esc(client.industry || 'PyME en profesionalización')}</td></tr>
        <tr><td class="label-cell">Atención</td><td>${esc(partners)}</td></tr>
        <tr><td class="label-cell">Documento</td><td>Informe Ejecutivo de Diagnóstico Estratégico — Fase 1: Diagnóstico (foto actual)</td></tr>
        <tr><td class="label-cell">Versión</td><td>Rev. 1 — ajustada con el Formulario de Diagnóstico 360° Rev. 10/11 (103 preguntas, 11 áreas)</td></tr>
        <tr><td class="label-cell">Fecha</td><td>${esc(dateStr)}</td></tr>
        <tr><td class="label-cell">Elaborado por</td><td>${esc(consultants)}</td></tr>
        <tr><td class="label-cell">Base de evidencia</td><td>Formulario de Diagnóstico Integral 360° (${results.totalAnswered}/${results.totalQuestions} preguntas respondidas, 11 áreas) · ${input.sessionsCount || 'Múltiples'} sesiones grabadas y transcritas · Matriz de Riesgos (13 dimensiones IRE)</td></tr>
      </table>

      <p style="font-size:8pt;font-style:italic;color:#6B7280;text-align:center;margin-top:24px">
        Documento estrictamente confidencial — uso exclusivo del Directorio de ${esc(client.name)}
      </p>
    </div>

    <!-- ÍNDICE -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">Contenido</h1>
      <div class="toc-row"><strong>Glosario: siglas y palabras que usamos</strong><span>Sección 0</span></div>
      <div class="toc-row"><strong>1. Carta al Directorio</strong><span>Sección 1</span></div>
      <div class="toc-row"><strong>2. Resumen Ejecutivo</strong><span>Sección 2</span></div>
      <div class="toc-row"><strong>3. Perfil General de la Empresa</strong><span>Sección 3</span></div>
      <div class="toc-row"><strong>4. Resultados Generales del Diagnóstico (IME · IRE · Mapas)</strong><span>Sección 4</span></div>
      <div class="toc-row"><strong>5. Desarrollo del Diagnóstico por Ejes (10 Ejes Internos)</strong><span>Sección 5</span></div>
      ${internalAreas.map(a => `<div class="toc-row toc-sub"><span>Eje ${a.areaNumber} — ${esc(a.areaName)}</span><span>IME ${a.imeScore}</span></div>`).join('')}
      <div class="toc-row"><strong>6. Análisis Estratégico Integral (FODA · TOWS · PESTEL · Porter · Actores)</strong><span>Sección 6</span></div>
      <div class="toc-row"><strong>7. Hallazgos Estratégicos</strong><span>Sección 7</span></div>
      <div class="toc-row"><strong>8. Objetivos Estratégicos Sugeridos (OE 1 a OE 6)</strong><span>Sección 8</span></div>
      <div class="toc-row"><strong>9. Conclusiones</strong><span>Sección 9</span></div>
      <div class="toc-row"><strong>10. Diagnóstico General de GS Consultora</strong><span>Sección 10</span></div>
      <div class="toc-row"><strong>11. Próximos Pasos</strong><span>Sección 11</span></div>
    </div>

    <!-- GLOSARIO -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">Glosario: siglas y palabras que usamos</h1>
      <p class="subtitle-italic">Para leer el informe sin tropiezos. Cada sigla aparece además con su significado al presentarse.</p>
      <table class="gs-table">
        <thead><tr><th style="width:16%">Sigla</th><th style="width:30%">Qué significa</th><th>Para qué sirve</th></tr></thead>
        <tbody>
          <tr><td><strong>CVA</strong></td><td>Círculo Virtuoso de la Acción</td><td>El método de GS: primero se define la empresa deseada (OMV) y desde ahí se decide qué ordenar hoy.</td></tr>
          <tr><td><strong>OMV</strong></td><td>Objetivo Material Visualizado</td><td>Descripción concreta en tiempo presente de la empresa que los socios quieren tener a 3 años.</td></tr>
          <tr><td><strong>IME</strong></td><td>Índice de Madurez Empresarial</td><td>Puntaje de 0 a 100 que mide cuánta empresa está construida: orden, procesos, roles y números.</td></tr>
          <tr><td><strong>IRE</strong></td><td>Índice de Riesgo Empresarial</td><td>Puntaje de 0 a 100 que mide qué tan expuesta está la empresa (13 dimensiones ponderadas).</td></tr>
          <tr><td><strong>FODA / TOWS</strong></td><td>Fortalezas, Oportunidades, Debilidades, Amenazas</td><td>Cruza diagnóstico interno y entorno para definir estrategias: atacar, reorientar, defender o blindar.</td></tr>
          <tr><td><strong>PESTEL</strong></td><td>Político, Económico, Social, Tecnológico, Ecológico, Legal</td><td>Variables del entorno externo que impulsan o condicionan a la empresa.</td></tr>
          <tr><td><strong>Porter</strong></td><td>Las cinco fuerzas del mercado</td><td>Mide cinco presiones competitivas: rivalidad, clientes, proveedores, nuevos entrantes y sustitutos.</td></tr>
          <tr><td><strong>ART / EPP</strong></td><td>Aseguradora de Riesgos del Trabajo / Protección Personal</td><td>Cobertura ante accidentes laborales y elementos obligatorios de seguridad en operación.</td></tr>
          <tr><td><strong>SGC / ISO 9001</strong></td><td>Sistema de Gestión de Calidad</td><td>Conjunto de procedimientos escritos, registros y controles exigidos por clientes corporativos.</td></tr>
        </tbody>
      </table>

      <h4>Cómo leer los puntajes de madurez (IME)</h4>
      <table class="gs-table">
        <thead><tr><th>Nivel de madurez</th><th>Puntaje</th><th>Qué significa</th><th>Semáforo</th></tr></thead>
        <tbody>
          <tr><td><strong>Nivel 1 — Inicial</strong></td><td>0 a 29</td><td>Todo depende de las personas; casi nada escrito.</td><td style="color:#C0392B;font-weight:700">● Crítico</td></tr>
          <tr><td><strong>Nivel 2 — Básico</strong></td><td>30 a 49</td><td>Hay orden parcial y algunas herramientas, pero sin sistema.</td><td style="color:#D48A1A;font-weight:700">● Crítico (&lt;40) / En desarrollo</td></tr>
          <tr><td><strong>Nivel 3 — Estandarizado</strong></td><td>50 a 69</td><td>Las cosas se hacen siempre igual y una parte está escrita.</td><td style="color:#D48A1A;font-weight:700">● En desarrollo</td></tr>
          <tr><td><strong>Nivel 4 — Gestionado</strong></td><td>70 a 84</td><td>Se mide y se corrige con indicadores.</td><td style="color:#2E7D32;font-weight:700">● Consolidado</td></tr>
          <tr><td><strong>Nivel 5 — Optimizado</strong></td><td>85 a 100</td><td>Mejora continua; la empresa funciona sin depender de sus dueños.</td><td style="color:#2E7D32;font-weight:700">● Consolidado</td></tr>
        </tbody>
      </table>
    </div>

    <!-- 1. CARTA AL DIRECTORIO -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">1. Carta al Directorio</h1>
      <p><strong>${esc(narrative.cartaSaludo)}</strong></p>
      ${narrative.cartaParrafos.map(p => `<p>${esc(p)}</p>`).join('')}
      <div class="callout-bordo">
        <div class="callout-title">Naturaleza del documento</div>
        <p style="margin:0">Es una fotografía tomada en un momento determinado sobre lo declarado por el Directorio y observado por GS Consultora. Los datos cuantitativos todavía pendientes quedan marcados explícitamente para calibrarse en la presentación y alimentar el Master Plan Estratégico.</p>
      </div>
      <p style="margin-top:20px"><strong>GS Consultora</strong><br/><span style="color:#6B7280">${esc(consultants)}</span></p>
    </div>

    <!-- 2. RESUMEN EJECUTIVO -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">2. Resumen Ejecutivo</h1>
      <p class="subtitle-italic">Síntesis del diagnóstico, para leer por separado del resto del informe.</p>
      <h4>Situación general</h4>
      ${narrative.resumenSituacion.map(p => `<p>${esc(p)}</p>`).join('')}

      <div class="gauges-row avoid-break">
        ${renderGaugeSvg(results.globalIme, 'ÍNDICE DE MADUREZ EMPRESARIAL (IME)', `${imeLevel.levelLabel} · ${imeLevel.semaforo}`, false)}
        ${renderGaugeSvg(ireCalc.irePct, 'ÍNDICE DE RIESGO EMPRESARIAL (IRE)', `Riesgo ${ireLevel.label}`, true)}
      </div>

      <h4>Principales fortalezas</h4>
      <ul class="gs-list">
        ${narrative.principalesFortalezas.map(f => `<li><strong>${esc(f.titulo)}.</strong> ${esc(f.detalle)}</li>`).join('')}
      </ul>

      <h4>Principales riesgos</h4>
      <ul class="gs-list">
        ${narrative.principalesRiesgos.map(r => `<li><strong>${esc(r.titulo)}.</strong> ${esc(r.detalle)}</li>`).join('')}
      </ul>

      <h4>Oportunidades detectadas</h4>
      <ul class="gs-list">
        ${narrative.oportunidadesDetectadas.map(o => `<li><strong>${esc(o.titulo)}.</strong> ${esc(o.detalle)}</li>`).join('')}
      </ul>

      <h4>Nivel general de madurez</h4>
      <p>${esc(narrative.nivelMadurezLectura)}</p>

      <div class="callout-bordo avoid-break">
        <div class="callout-title">Conclusión ejecutiva</div>
        <p style="margin:0">${esc(narrative.conclusionEjecutiva)}</p>
      </div>
    </div>

    <!-- 3. PERFIL GENERAL DE LA EMPRESA -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">3. Perfil General de la Empresa</h1>
      <h4>Actividad</h4>
      <p>${esc(narrative.perfilActividad)}</p>

      <h4>Cifras clave</h4>
      <div class="kpi-grid avoid-break">
        ${narrative.cifrasClave.slice(0, 8).map(c => `<div class="kpi-card"><div class="kpi-val">${esc(c.valor)}</div><div class="kpi-lbl">${esc(c.etiqueta)}</div></div>`).join('')}
      </div>

      <h4>Trayectoria</h4>
      <p>${esc(narrative.trayectoriaTexto)}</p>

      <h4>Mercado, clientes y competencia</h4>
      <p>${esc(narrative.mercadoClientes)}</p>
      <p><strong>Competencia.</strong> ${esc(narrative.competenciaTexto)}</p>

      <h4>Estructura, tamaño y unidades de negocio</h4>
      <p>${esc(narrative.estructuraTexto)}</p>

      <h4>Desafíos observados</h4>
      <ul class="gs-list">
        ${narrative.desafiosObservados.map(d => `<li>${esc(d)}</li>`).join('')}
      </ul>

      <div class="callout-amber avoid-break">
        <div class="callout-title">Información pendiente</div>
        <ul class="gs-list" style="margin-bottom:0">
          ${narrative.informacionPendiente.map(p => `<li>${esc(p)}</li>`).join('')}
        </ul>
      </div>
    </div>

    <!-- 4. RESULTADOS GENERALES DEL DIAGNÓSTICO -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">4. Resultados Generales del Diagnóstico</h1>
      <p class="subtitle-italic">Madurez por eje, Índice de Madurez Empresarial (IME), mapa de riesgos e Índice de Riesgo Empresarial (IRE).</p>

      <h4>Perfil de madurez: el radar por eje (puntaje 0–100)</h4>
      <div class="chart-center avoid-break">
        ${renderRadar10AxesSvg(internalAreas)}
        <div class="chart-caption">Perfil comparativo de los 10 ejes internos evaluados en el Diagnóstico Integral 360° (Rev. 10/11).</div>
      </div>

      <div class="page-break"></div>
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h4>Puntaje por eje: lectura de criticidad (de mayor a menor)</h4>
      <div class="chart-center avoid-break">
        ${renderSortedBarsSvg(internalAreas)}
      </div>

      <h4>Cuadro de puntajes y semáforo (IME)</h4>
      <table class="gs-table avoid-break">
        <thead><tr><th>Eje</th><th style="width:10%">Peso</th><th style="width:10%">Puntaje</th><th style="width:24%">Nivel</th><th style="width:15%">Semáforo</th><th style="width:12%">Prioridad</th></tr></thead>
        <tbody>
          ${internalAreas
            .map(a => {
              const def = DIAGNOSTIC_AREAS.find(d => d.id === a.areaId);
              const wPct = Math.round((def?.imeWeight || 0.1) * 100);
              const m = getMaturityLevelInfo(a.imeScore);
              return `<tr><td>${a.areaNumber}. ${esc(a.areaName)}</td><td>${wPct} %</td><td><strong>${a.imeScore}</strong></td><td>${esc(m.levelLabel)}</td><td style="color:${m.color};font-weight:700">● ${esc(m.semaforo)}</td><td>${esc(m.priority)}</td></tr>`;
            })
            .join('')}
          <tr class="total-row"><td>ÍNDICE DE MADUREZ EMPRESARIAL (IME)</td><td>100 %</td><td>${results.globalIme}</td><td>${esc(imeLevel.levelLabel)}</td><td style="color:${imeLevel.color}">● ${esc(imeLevel.semaforo)}</td><td>—</td></tr>
        </tbody>
      </table>

      <div class="page-break"></div>
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h4>Mapa de riesgos (13 dimensiones IRE · Probabilidad × Impacto)</h4>
      <div class="chart-center avoid-break">
        ${renderRiskHeatmap5x5Svg(ireCalc.rows)}
      </div>

      <table class="gs-table avoid-break">
        <thead><tr><th>Riesgo</th><th>Prob.</th><th>Impacto</th><th>Expos.</th><th>Peso</th><th>Pond.</th><th>Nivel</th></tr></thead>
        <tbody>
          ${ireCalc.rows
            .map(r => {
              const c = r.level === 'Crítico' ? '#C0392B' : r.level === 'Alto' ? '#D35400' : r.level === 'Moderado' ? '#D48A1A' : '#2E7D32';
              return `<tr><td>${r.code} · ${esc(r.name)}</td><td>${r.prob}</td><td>${r.impact}</td><td><strong>${r.exposure}</strong></td><td>${Math.round(r.weight * 100)} %</td><td>${r.weighted.toFixed(2).replace('.', ',')}</td><td style="color:${c};font-weight:700">${r.level}</td></tr>`;
            })
            .join('')}
          <tr class="total-row"><td colspan="4">ÍNDICE DE RIESGO EMPRESARIAL (IRE) = suma ÷ 25 × 100</td><td>100 %</td><td>${ireCalc.weightedSum.toFixed(2).replace('.', ',')}</td><td style="color:${ireLevel.color}">${ireCalc.irePct.toFixed(2).replace('.', ',')} · ${ireLevel.label}</td></tr>
        </tbody>
      </table>

      <div class="page-break"></div>
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h4>Madurez frente a riesgo, eje por eje</h4>
      <div class="chart-center avoid-break">
        ${renderMaturityVsRiskSvg(internalAreas)}
      </div>

      <h4>Lectura combinada: madurez × riesgo</h4>
      <div class="chart-center avoid-break">
        ${renderQuadrantSvg(client.name, results.globalIme, Math.round(ireCalc.irePct))}
      </div>
      <div class="callout-bordo avoid-break">
        <div class="callout-title">Lectura integrada</div>
        <p style="margin:0">Con un IME de <strong>${results.globalIme}/100</strong> y un IRE de <strong>${ireCalc.irePct.toFixed(1).replace('.', ',')}/100 (${ireLevel.label})</strong>, el camino del Master Plan Estratégico consiste en desplazar a ${esc(client.name)} hacia abajo y a la derecha del cuadrante: mayor empresa construida y menor exposición al riesgo.</p>
      </div>
    </div>

    <!-- 5. DESARROLLO DEL DIAGNÓSTICO POR EJES (10 EJES INTERNOS) -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">5. Desarrollo del Diagnóstico por Ejes</h1>
      <p class="subtitle-italic">Los diez ejes internos siguen el mismo esquema: situación actual, hallazgos, fortalezas, brechas contra el OMV, riesgos, nivel de madurez, riesgo asociado y recomendación.</p>
    </div>
    ${axesHtml}

    <!-- 6. ANÁLISIS ESTRATÉGICO INTEGRAL -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">6. Análisis Estratégico Integral</h1>
      <p class="subtitle-italic">Herramientas que ponen el diagnóstico interno frente al entorno: FODA, FODA cruzado, PESTEL, Porter y mapa de actores.</p>

      <h4>6.1 Fortalezas, Oportunidades, Debilidades y Amenazas (FODA)</h4>
      <div class="foda-grid avoid-break">
        <div class="foda-box" style="border-top-color:#2E7D32"><h5 style="color:#2E7D32">Fortalezas</h5><ul class="gs-list">${narrative.foda.fortalezas.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div class="foda-box" style="border-top-color:#C0392B"><h5 style="color:#C0392B">Debilidades</h5><ul class="gs-list">${narrative.foda.debilidades.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div class="foda-box" style="border-top-color:#1A1A1A"><h5 style="color:#1A1A1A">Oportunidades</h5><ul class="gs-list">${narrative.foda.oportunidades.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div class="foda-box" style="border-top-color:#D48A1A"><h5 style="color:#D48A1A">Amenazas</h5><ul class="gs-list">${narrative.foda.amenazas.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
      </div>
      <p><strong>Interpretación.</strong> ${esc(narrative.foda.interpretacion)}</p>

      <h4>6.2 Cruce de estrategias (FODA cruzado)</h4>
      <div class="foda-grid avoid-break">
        <div class="foda-box" style="border-top-color:#2E7D32"><h5 style="color:#2E7D32">Atacar (Fortalezas + Oportunidades)</h5><ul class="gs-list">${narrative.fodaCruzado.atacar.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div class="foda-box" style="border-top-color:#D48A1A"><h5 style="color:#D48A1A">Reorientar (Debilidades + Oportunidades)</h5><ul class="gs-list">${narrative.fodaCruzado.reorientar.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div class="foda-box" style="border-top-color:#1A1A1A"><h5 style="color:#1A1A1A">Defender (Fortalezas + Amenazas)</h5><ul class="gs-list">${narrative.fodaCruzado.defender.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div class="foda-box" style="border-top-color:#7A1C24"><h5 style="color:#7A1C24">Blindar (Debilidades + Amenazas)</h5><ul class="gs-list">${narrative.fodaCruzado.blindar.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
      </div>

      <div class="page-break"></div>
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h4>6.3 El entorno (PESTEL)</h4>
      <div class="avoid-break">
        <div class="pestel-row"><div class="pestel-badge bordo">P · Político</div><div class="pestel-text">${esc(narrative.pestel.politico)}</div></div>
        <div class="pestel-row"><div class="pestel-badge">E · Económico</div><div class="pestel-text">${esc(narrative.pestel.economico)}</div></div>
        <div class="pestel-row"><div class="pestel-badge bordo">S · Social</div><div class="pestel-text">${esc(narrative.pestel.social)}</div></div>
        <div class="pestel-row"><div class="pestel-badge">T · Tecnológico</div><div class="pestel-text">${esc(narrative.pestel.tecnologico)}</div></div>
        <div class="pestel-row"><div class="pestel-badge bordo">E · Ecológico</div><div class="pestel-text">${esc(narrative.pestel.ecologico)}</div></div>
        <div class="pestel-row"><div class="pestel-badge">L · Legal</div><div class="pestel-text">${esc(narrative.pestel.legal)}</div></div>
      </div>
      <p><strong>Síntesis.</strong> ${esc(narrative.pestel.sintesis)}</p>

      <h4>6.4 Las cinco fuerzas del mercado (modelo de Porter)</h4>
      <div class="porter-grid avoid-break">
        <div></div>
        <div class="porter-box"><strong>Nuevos competidores</strong> (${esc(narrative.porter.nuevosCompetidores.nivel)})<br/>${esc(narrative.porter.nuevosCompetidores.detalle)}</div>
        <div></div>
        <div class="porter-box"><strong>Poder de proveedores</strong> (${esc(narrative.porter.proveedores.nivel)})<br/>${esc(narrative.porter.proveedores.detalle)}</div>
        <div class="porter-center"><strong style="font-size:10pt">Competencia actual</strong><br/><span style="font-size:8pt;opacity:0.9">${esc(narrative.porter.competencia.nivel)}</span><p style="margin:6px 0 0 0;font-size:8pt">${esc(narrative.porter.competencia.detalle)}</p></div>
        <div class="porter-box"><strong>Poder de clientes</strong> (${esc(narrative.porter.clientes.nivel)})<br/>${esc(narrative.porter.clientes.detalle)}</div>
        <div></div>
        <div class="porter-box"><strong>Productos sustitutos</strong> (${esc(narrative.porter.sustitutos.nivel)})<br/>${esc(narrative.porter.sustitutos.detalle)}</div>
        <div></div>
      </div>
      <p><strong>Conclusión.</strong> ${esc(narrative.porter.conclusion)}</p>

      <h4>6.5 Mapa de actores</h4>
      <div class="foda-grid avoid-break" style="grid-template-columns:1fr 1fr 1fr">
        <div class="foda-box" style="border-top-color:#7A1C24"><h5 style="color:#7A1C24">Clientes</h5><ul class="gs-list">${narrative.actores.clientes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div class="foda-box" style="border-top-color:#1A1A1A"><h5 style="color:#1A1A1A">Operación</h5><ul class="gs-list">${narrative.actores.operacion.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div class="foda-box" style="border-top-color:#D48A1A"><h5 style="color:#D48A1A">Entorno y Control</h5><ul class="gs-list">${narrative.actores.entorno.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
      </div>
    </div>

    <!-- 7. HALLAZGOS ESTRATÉGICOS -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">7. Hallazgos Estratégicos</h1>
      <p class="subtitle-italic">Patrones que cruzan todos los ejes e integran la lectura sistémica.</p>
      <div style="background:#7A1C24;color:#FFFFFF;padding:12px 16px;border-radius:6px;text-align:center;margin:10px 0 14px 0">
        <div style="font-size:11pt;font-weight:800">${esc(narrative.causaRaizTitulo)}</div>
      </div>
      <p><strong>La causa de fondo:</strong> ${esc(narrative.causaRaizTexto)}</p>
      ${narrative.hallazgosEstrategicos
        .slice(0, 6)
        .map((h, i) => `<p><strong>(${i + 1}) ${esc(h.titulo)}.</strong> ${esc(h.detalle)}</p>`)
        .join('')}
    </div>

    <!-- 8. OBJETIVOS ESTRATÉGICOS SUGERIDOS -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">8. Objetivos Estratégicos Sugeridos</h1>
      <p class="subtitle-italic">Seis objetivos de alto nivel que surgen de los hallazgos y sirven de base para el Master Plan Estratégico.</p>
      ${narrative.objetivosEstrategicos
        .map(
          oe => `
        <div class="oe-card avoid-break">
          <div class="oe-header">${esc(oe.codigo)}. ${esc(oe.titulo)}</div>
          <div class="oe-body">
            <p style="margin:0">${esc(oe.descripcion)}</p>
            <div class="oe-meta">Conecta: ${esc(oe.ejes)} · ${esc(oe.conectaOmv)}</div>
          </div>
        </div>`
        )
        .join('')}
    </div>

    <!-- 9. CONCLUSIONES -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">9. Conclusiones</h1>
      <h4>Estado actual de la organización</h4>
      <p>${esc(narrative.conclusiones.estadoActual)}</p>
      <h4>Capacidad de crecimiento</h4>
      <p>${esc(narrative.conclusiones.capacidadCrecimiento)}</p>
      <h4>Nivel de preparación para una etapa de crecimiento</h4>
      <div class="callout-bordo">
        <p style="margin:0">${esc(narrative.conclusiones.nivelPreparacion)}</p>
      </div>
    </div>

    <!-- 10. DIAGNÓSTICO GENERAL DE GS CONSULTORA -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">10. Diagnóstico General de GS Consultora</h1>
      <p class="subtitle-italic">Nuestra lectura de fondo.</p>
      ${narrative.diagnosticoGeneralGS.map(p => `<p>${esc(p)}</p>`).join('')}
      <div class="callout-bordo">
        <p style="margin:0"><strong>En síntesis:</strong> ${esc(narrative.diagnosticoEnSintesis)}</p>
      </div>
    </div>

    <!-- 11. PRÓXIMOS PASOS -->
    <div class="page-break">
      <div class="running-header">${esc(client.name.toUpperCase())} · Informe Ejecutivo de Diagnóstico Estratégico</div>
      <h1 class="section-title">11. Próximos Pasos</h1>
      <p>Con la fotografía completa, el paso siguiente es construir juntos el <strong>Master Plan Estratégico</strong> y la <strong>Matriz de Riesgos</strong> con sus acciones de mitigación, prioridades, responsables, indicadores y cronograma.</p>

      <h4>El camino que sigue</h4>
      <div class="chevron-row avoid-break">
        <div class="chevron-step"><div class="chevron-top bordo">HOY · Diagnóstico</div><div class="chevron-bot">Foto actual de dónde está la empresa</div></div>
        <div class="chevron-step"><div class="chevron-top">PASO 1 · Master Plan</div><div class="chevron-bot">Prioridades, objetivos, responsables y plazos</div></div>
        <div class="chevron-step"><div class="chevron-top">PASO 2 · Riesgos</div><div class="chevron-bot">Mitigación por riesgo y alertas tempranas</div></div>
        <div class="chevron-step"><div class="chevron-top">PASO 3 · Tutoría</div><div class="chevron-bot">Implementación y tablero trimestral</div></div>
        <div class="chevron-step"><div class="chevron-top bordo">META · OMV</div><div class="chevron-bot">${esc(omvHorizon)}</div></div>
      </div>

      <div class="callout-bordo">
        <div class="callout-title">Secuencia recomendada para el Master Plan</div>
        <p style="margin:0">${esc(narrative.secuenciaMasterPlan)}</p>
      </div>

      <p style="margin-top:18px">GS Consultora agradece la confianza de ${esc(partners)} y queda a disposición para avanzar en la construcción conjunta del Master Plan Estratégico.</p>
      <p style="text-align:center;font-style:italic;color:#6B7280;margin-top:26px">— Fin del Informe de Diagnóstico Estratégico —</p>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Generates the official GS Consultora Executive Diagnostic Report (with AI synthesis + 7 vector SVG charts)
 * and opens a crisp A4 print/save-to-PDF preview window.
 */
export async function exportGsOfficialExecutivePdf(input: ExecutivePdfInput): Promise<void> {
  // Open preview window synchronously inside the user click gesture so Chrome never blocks it after async AI calls
  let previewWin: Window | null = null;
  try {
    previewWin = window.open('', '_blank', 'width=1060,height=860');
    if (previewWin) {
      previewWin.document.open();
      previewWin.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"/><title>Generando Informe Ejecutivo GS — ${esc(input.client.name)}</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif;background:#F8FAFC;color:#17324D}.card{background:#fff;border:1px solid #E2E8F0;border-top:4px solid #7A1C24;border-radius:14px;padding:32px 36px;max-width:440px;text-align:center;box-shadow:0 12px 30px rgba(15,23,42,.08)}.spin{width:34px;height:34px;border:3px solid #E2E8F0;border-top-color:#7A1C24;border-radius:50%;animation:s .8s linear infinite;margin:0 auto 16px}@keyframes s{to{transform:rotate(360deg)}}h2{margin:0 0 8px;font-size:17px}p{margin:0;font-size:13px;color:#64748B;line-height:1.5}</style></head><body><div class="card"><div class="spin"></div><h2>Generando Informe Ejecutivo GS</h2><p>Consolidando respuestas del Diagnóstico 360° y transcripciones de <strong>${esc(input.client.name)}</strong>… Esto demora unos segundos.</p></div></body></html>`);
      previewWin.document.close();
    }
  } catch {
    previewWin = null;
  }

  // 1. Hydrate quantitative & qualitative diagnostic answers from input / localStorage / Supabase
  let quantMap: Record<number, string> = { ...(input.diagnosticAnswers || {}) };
  let qualMap: Record<number, { answer: string; quote?: string; sourceSessionTitle?: string }> = {
    ...(input.qualitativeAnswers || {}),
  };

  if (input.client.id) {
    if (Object.keys(quantMap).length === 0) {
      try {
        const localDiag = localStorage.getItem(`gs_diag_answers_${input.client.id}`);
        if (localDiag) quantMap = JSON.parse(localDiag);
      } catch {
        // ignore
      }
    }
    if (Object.keys(qualMap).length === 0) {
      try {
        const localRaw = localStorage.getItem(`gs_qualitative_answers_${input.client.id}`);
        if (localRaw) qualMap = JSON.parse(localRaw);
      } catch {
        // ignore
      }
    }

    if (Object.keys(quantMap).length === 0 || Object.keys(qualMap).length === 0) {
      try {
        const { data } = await (supabase.from('diagnostic_responses') as any)
          .select('answers')
          .eq('organization_id', input.client.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data?.answers && typeof data.answers === 'object') {
          Object.entries(data.answers).forEach(([k, v]: [string, any]) => {
            const qId = Number(k);
            if (!Number.isFinite(qId)) return;
            if (typeof v === 'string' && !quantMap[qId]) {
              quantMap[qId] = v;
            } else if (v && typeof v === 'object') {
              if (typeof v.value === 'string' && !quantMap[qId]) {
                quantMap[qId] = v.value;
              }
              if ((v.notes || v.evidence) && !qualMap[qId]) {
                qualMap[qId] = {
                  answer: v.notes || v.evidence,
                  quote: v.evidence,
                  sourceSessionTitle: v.meetingTitle,
                };
              }
            }
          });
        }
      } catch {
        // ignore
      }
    }
  }

  // 2. Hydrate real recorded session transcripts from Supabase gobernanza_entrevistas
  let transcriptsSummary: ExecutiveTranscriptDigest[] = input.transcriptsSummary || [];
  let sessionsCount = input.sessionsCount;
  if (transcriptsSummary.length === 0 && input.client.id) {
    try {
      const { data: interviews } = await (supabase.from('gobernanza_entrevistas') as any)
        .select('id, titulo, created_at, meeting_type, resumen, transcripcion, duracion_segundos')
        .eq('client_id', input.client.id)
        .order('created_at', { ascending: true });

      if (Array.isArray(interviews) && interviews.length > 0) {
        sessionsCount = sessionsCount ?? interviews.length;
        const withContent = interviews.filter(
          (row: any) =>
            (typeof row.transcripcion === 'string' && row.transcripcion.trim().length > 20) ||
            (typeof row.resumen === 'string' && row.resumen.trim().length > 10)
        );
        if (withContent.length > 0) {
          const perSessionBudget = Math.max(800, Math.min(3500, Math.floor(25000 / withContent.length)));
          transcriptsSummary = withContent.map((row: any) => {
            const rawText = String(row.transcripcion || '').trim();
            // Sample beginning + middle + end if transcript exceeds per-session budget
            let excerpt = rawText;
            if (rawText.length > perSessionBudget) {
              const partLen = Math.floor(perSessionBudget / 3);
              const midStart = Math.max(partLen, Math.floor(rawText.length / 2 - partLen / 2));
              excerpt = `${rawText.slice(0, partLen)} [...] ${rawText.slice(midStart, midStart + partLen)} [...] ${rawText.slice(-partLen)}`;
            }
            return {
              title: String(row.titulo || 'Sesión grabada'),
              date: row.created_at ? new Date(row.created_at).toLocaleDateString('es-AR') : '',
              type: row.meeting_type ? String(row.meeting_type) : undefined,
              summary: row.resumen ? String(row.resumen).slice(0, 600) : undefined,
              excerpt,
            };
          });
        }
      }
    } catch {
      // ignore
    }
  }

  // 3. Hydrate OMV text if not passed
  let omvText = input.omvText;
  if (!omvText && input.client.id) {
    try {
      const omvRaw = localStorage.getItem(`gs_omv_revisions_${input.client.id}`);
      if (omvRaw) {
        const revs = JSON.parse(omvRaw);
        if (Array.isArray(revs) && revs.length > 0) {
          const latest = revs[revs.length - 1];
          omvText = latest?.declaration || latest?.text || '';
        }
      }
    } catch {
      // ignore
    }
  }

  // 4. Always hydrate fresh client logo_url from Supabase organizations if client.id exists
  let hydratedLogoUrl = input.client.logo_url;
  if (input.client.id) {
    try {
      const { data: orgRow } = await (supabase.from('organizations') as any)
        .select('logo_url')
        .eq('id', input.client.id)
        .maybeSingle();
      if (orgRow?.logo_url) {
        hydratedLogoUrl = String(orgRow.logo_url);
      }
    } catch {
      // ignore
    }
  }

  const projectCode =
    input.projectCode ||
    (input.client.id ? localStorage.getItem(`gs_project_code_${input.client.id}`) || undefined : undefined) ||
    '26-028';

  const enrichedInput: ExecutivePdfInput = {
    ...input,
    client: {
      ...input.client,
      logo_url: hydratedLogoUrl,
    },
    projectCode,
    omvText,
    sessionsCount,
    diagnosticAnswers: quantMap,
    qualitativeAnswers: qualMap,
    transcriptsSummary,
  };

  const narrative = await generateOrFetchExecutiveNarrative(enrichedInput);
  const html = buildGsExecutiveReportHtml(enrichedInput, narrative);

  const win = previewWin && !previewWin.closed ? previewWin : window.open('', '_blank', 'width=1060,height=860');
  if (!win) {
    // Fallback: download HTML if popups are blocked
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectCode}_${input.client.name.replace(/\s+/g, '_')}_Informe_Diagnostico_360.html`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      // User can also click the top-right "Guardar como PDF" button
    }
  }, 600);
}
