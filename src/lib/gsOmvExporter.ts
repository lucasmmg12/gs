import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { supabase } from './supabase';

// Exact palette from 2026.11.13_REVISIÓN-INFORME PRELIMINAR_ OMV_Lozano_Arquitectos_2029_Rev1.docx
const OMV_NAVY = '1F3864';
const OMV_TINT_DARK = 'D9E2F3';
const OMV_TINT_LIGHT = 'EDF1FA';
const OMV_TEXT = '222222';
const OMV_MUTED = '595959';
const OMV_REDLINE = 'FF0000';

const PDF_NAVY: [number, number, number] = [31, 56, 100];
const PDF_TINT_DARK: [number, number, number] = [217, 226, 243];
const PDF_TINT_LIGHT: [number, number, number] = [237, 241, 250];
const PDF_TEXT: [number, number, number] = [34, 34, 34];
const PDF_MUTED: [number, number, number] = [89, 89, 89];
const PDF_REDLINE: [number, number, number] = [220, 38, 38];

export interface OmvDimensionParagraph {
  texto: string;
  modificadoEnRevision?: boolean;
}

export interface OmvDimensionSection {
  codigo: string; // e.g. '3.1'
  titulo: string;
  parrafos: OmvDimensionParagraph[];
}

export interface OmvIndicatorRow {
  indicador: string;
  estadoHorizonte: string;
  modificadoEnRevision?: boolean;
}

export interface OmvReportData {
  clientName: string;
  clientDescription: string;
  projectCode: string;
  horizonDate: string; // e.g. 'Viernes 24 de agosto de 2029 (horizonte a tres años)'
  horizonYear: string; // e.g. '2029'
  consultants: string;
  revisionNumber: number; // 0, 1, 2...
  revisionLabel: string; // e.g. 'Rev. 0 — Emisión preliminar' or 'Rev. 1 — Incorpora en rojo los ajustes...'
  marcoMetodologico: string[];
  situacionPartida: string[];
  dimensionesOmv: OmvDimensionSection[];
  mision: string;
  vision: string;
  indicadores: OmvIndicatorRow[];
  hitosReferencia: string[];
  continuidadCva: string[];
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function buildOmvFileName(data: OmvReportData, ext: 'docx' | 'pdf'): string {
  const now = new Date();
  const datePrefix = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
  const slug = (data.clientName || 'Cliente')
    .trim()
    .replace(/[^a-zA-Z0-9ÁÉÍÓÚáéíóúÑñ]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const prefix = data.revisionNumber > 0 ? 'REVISIÓN-INFORME_PRELIMINAR' : 'INFORME_PRELIMINAR';
  return `${datePrefix}_${prefix}_OMV_${slug}_${data.horizonYear}_Rev${data.revisionNumber}.${ext}`;
}

export async function generateOmvReportData(params: {
  clientName: string;
  rubro?: string;
  location?: string;
  projectCode?: string;
  consultants?: string;
  omvSeed?: string;
  answeredSummary?: { id: number; area: string; question: string; answer: string }[];
  revisionNumber?: number;
}): Promise<{ data: OmvReportData; aiModelUsed?: string }> {
  const targetYear = String(new Date().getFullYear() + 3);
  const horizonDate = `Agosto de ${targetYear} (horizonte a tres años)`;
  const revNum = params.revisionNumber ?? 0;
  const todayEs = new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
  const revisionLabel =
    revNum > 0
      ? `Rev. ${revNum} — ${todayEs}: incorpora en rojo los ajustes validados con la dirección`
      : `Rev. 0 — ${todayEs}: emisión preliminar para validación de la dirección`;

  try {
    const { data: fnData, error } = await supabase.functions.invoke('gobernanza-ai', {
      body: {
        action: 'generate_omv_report',
        payload: {
          client_name: params.clientName,
          rubro: params.rubro || 'PyME en profesionalización',
          location: params.location || 'Argentina',
          project_code: params.projectCode || '26-028',
          horizon_date: horizonDate,
          omv_seed: params.omvSeed || '',
          answered_summary: params.answeredSummary || [],
        },
      },
    });

    if (!error && fnData?.success && fnData?.omv) {
      const omv = fnData.omv;
      return {
        aiModelUsed: fnData.aiModelUsed,
        data: {
          clientName: params.clientName,
          clientDescription:
            omv.clientDescription || `${params.clientName} — ${params.rubro || 'Empresa'} (${params.location || 'Argentina'})`,
          projectCode: params.projectCode || '26-028',
          horizonDate,
          horizonYear: targetYear,
          consultants: params.consultants || 'GS Consultora — Equipo de Dirección Estratégica',
          revisionNumber: revNum,
          revisionLabel,
          marcoMetodologico: Array.isArray(omv.marcoMetodologico) && omv.marcoMetodologico.length > 0
            ? omv.marcoMetodologico
            : [
                `Este informe formaliza el primer paso del Círculo Virtuoso de la Acción (CVA): el Objetivo Material Visualizado (OMV). El OMV describe en tiempo presente el estado concreto al que arriba ${params.clientName} en el horizonte ${horizonDate}.`,
              ],
          situacionPartida: Array.isArray(omv.situacionPartida) && omv.situacionPartida.length > 0
            ? omv.situacionPartida
            : [`${params.clientName} inicia el proceso de profesionalización con una base operativa sólida pero dependiente de sus socios.`],
          dimensionesOmv: Array.isArray(omv.dimensionesOmv) ? omv.dimensionesOmv : [],
          mision: omv.mision || `Brindar soluciones de excelencia en ${params.rubro || 'su sector'} con previsibilidad, calidad y rentabilidad sostenible.`,
          vision: omv.vision || `Consolidarse al ${targetYear} como referente regional en ${params.rubro || 'su industria'} con gestión profesionalizada.`,
          indicadores: Array.isArray(omv.indicadores) ? omv.indicadores : [],
          hitosReferencia: Array.isArray(omv.hitosReferencia) ? omv.hitosReferencia : [],
          continuidadCva: Array.isArray(omv.continuidadCva) ? omv.continuidadCva : [],
        },
      };
    }
  } catch (err) {
    console.warn('[gsOmvExporter] Fallback determinístico para OMV:', err);
  }

  // Deterministic fallback when AI is unavailable
  return {
    data: {
      clientName: params.clientName,
      clientDescription: `${params.clientName} — ${params.rubro || 'Empresa PyME'} (${params.location || 'Argentina'})`,
      projectCode: params.projectCode || '26-028',
      horizonDate,
      horizonYear: targetYear,
      consultants: params.consultants || 'GS Consultora — Equipo de Dirección Estratégica',
      revisionNumber: revNum,
      revisionLabel,
      marcoMetodologico: [
        `Este informe formaliza el primer paso del Círculo Virtuoso de la Acción (CVA): el Objetivo Material Visualizado (OMV). El OMV consiste en una descripción detallada y concreta del estado que se busca alcanzar, redactada en tiempo presente —como si el objetivo ya estuviera cumplido—, fijada al horizonte ${horizonDate}.`,
        `El presente documento consolida el relevamiento inicial y las sesiones de trabajo con la dirección para su validación e integración al Master Plan Estratégico.`,
      ],
      situacionPartida: [
        `${params.clientName} cuenta con reputación técnica y demanda activa en ${params.rubro || 'su mercado'}, pero enfrenta el desafío de separar la dirección estratégica de la operación cotidiana.`,
      ],
      dimensionesOmv: [
        {
          codigo: '3.1',
          titulo: 'Dirección y roles de los socios',
          parrafos: [
            {
              texto:
                params.omvSeed?.trim() ||
                `La dirección opera con roles formalmente diferenciados, agenda semanal estratégica y tablero de control que permite decidir sobre indicadores reales sin sobrecarga operativa.`,
            },
          ],
        },
        {
          codigo: '3.2',
          titulo: 'Operaciones, procesos y calidad',
          parrafos: [
            {
              texto: `Los procesos críticos están estandarizados, documentados y auditados con responsables claros, garantizando entregas en tiempo, forma y presupuesto.`,
            },
          ],
        },
        {
          codigo: '3.3',
          titulo: 'Administración, finanzas y formalización',
          parrafos: [
            {
              texto: `La empresa opera con contabilidad al día, cuentas societarias separadas de las personales, flujo de caja proyectado y un fondo de reserva operativo consolidado.`,
            },
          ],
        },
        {
          codigo: '3.4',
          titulo: 'Comercial y cartera de clientes',
          parrafos: [
            {
              texto: `El pipeline comercial funciona con proceso estructurado, propuesta de valor diferenciada y cartera diversificada que reduce la dependencia de clientes únicos.`,
            },
          ],
        },
      ],
      mision: `Entregar soluciones profesionales de alta calidad en ${params.rubro || 'nuestro rubro'}, combinando rigor técnico, cumplimiento y rentabilidad sostenible.`,
      vision: `Ser al ${targetYear} una organización profesionalizada, autónoma y referente regional, capaz de crecer con orden financiero y calidad de vida para su equipo directivo.`,
      indicadores: [
        { indicador: 'Formalización societaria', estadoHorizonte: 'Estructura societaria regularizada y cuentas separadas' },
        { indicador: 'Gobernanza y dirección', estadoHorizonte: 'Reuniones de directorio mensuales con tablero de KPIs' },
        { indicador: 'Fondo de reserva operativo', estadoHorizonte: 'Reserva líquida equivalente a ≥ 2 meses de costos fijos' },
        { indicador: 'Autonomía operativa', estadoHorizonte: 'Procesos delegados con líderes de área consolidados' },
      ],
      hitosReferencia: [
        'Trayectoria consolidada y reconocimiento de cartera actual.',
        'Decisión directiva de profesionalizar la gestión bajo metodología CVA de GS Consultora.',
      ],
      continuidadCva: [
        'Paso 2 — Límites: identificación de fortalezas, oportunidades, debilidades y amenazas (FODA + Diagnóstico 360°).',
        'Paso 3 — Puntos Críticos: priorización de brechas IME e IRE de mayor impacto.',
        'Paso 4 — Concentración de la mejor energía: ejecución disciplinada de las acciones críticas del Master Plan.',
      ],
    },
  };
}

/**
 * Exports Official Preliminary OMV Report (.docx) matching
 * `2026.11.13_REVISIÓN-INFORME PRELIMINAR_ OMV_Lozano_Arquitectos_2029_Rev1.docx`
 * Palette: Navy #1F3864, Tints #D9E2F3 / #EDF1FA, Body #222222, Revision Redline #FF0000.
 */
export async function exportOfficialOmvDocx(data: OmvReportData): Promise<void> {
  const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: 'C5D2E8' };
  const cellBorders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

  const children: (Paragraph | Table)[] = [];

  // Title block
  children.push(
    new Paragraph({
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: 'Informe de Objetivo Material Visualizado (OMV) – Preliminar',
          bold: true,
          size: 32,
          color: OMV_NAVY,
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: `${data.clientName} · Horizonte: ${data.horizonYear}`,
          bold: true,
          size: 24,
          color: OMV_MUTED,
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 220 },
      children: [
        new TextRun({
          text: 'GS Consultora',
          bold: true,
          size: 20,
          color: OMV_NAVY,
          font: 'Calibri',
        }),
      ],
    }),
  );

  // Table 1: Ficha Técnica (6x2)
  const metaRows: [string, string, boolean?][] = [
    ['Cliente', data.clientDescription],
    ['Proyecto', data.projectCode],
    ['Metodología', 'Círculo Virtuoso de la Acción (CVA) — Paso 1: OMV'],
    ['Fecha de referencia del objetivo', data.horizonDate],
    ['Elaborado por', data.consultants],
    ['Revisión', data.revisionLabel, data.revisionNumber > 0],
  ];

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: metaRows.map(
        ([label, val, isRed], idx) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 32, type: WidthType.PERCENTAGE },
                borders: cellBorders,
                shading: { type: ShadingType.CLEAR, fill: OMV_TINT_DARK },
                margins: { top: 90, bottom: 90, left: 130, right: 130 },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: label, bold: true, size: 19, color: OMV_NAVY, font: 'Calibri' })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 68, type: WidthType.PERCENTAGE },
                borders: cellBorders,
                shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : OMV_TINT_LIGHT },
                margins: { top: 90, bottom: 90, left: 130, right: 130 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: val,
                        size: 19,
                        color: isRed ? OMV_REDLINE : OMV_TEXT,
                        font: 'Calibri',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
      ),
    }),
  );

  const addH1 = (text: string) =>
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 300, after: 120 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: OMV_NAVY } },
        children: [new TextRun({ text, bold: true, size: 26, color: OMV_NAVY, font: 'Calibri' })],
      }),
    );

  const addH2 = (text: string) =>
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 80 },
        children: [new TextRun({ text, bold: true, size: 22, color: OMV_NAVY, font: 'Calibri' })],
      }),
    );

  const addBody = (text: string, isRed = false) =>
    children.push(
      new Paragraph({
        spacing: { after: 110 },
        alignment: AlignmentType.JUSTIFIED,
        children: [
          new TextRun({
            text,
            size: 20,
            color: isRed ? OMV_REDLINE : OMV_TEXT,
            font: 'Calibri',
          }),
        ],
      }),
    );

  // 1. Marco metodológico y alcance
  addH1('1. Marco metodológico y alcance');
  data.marcoMetodologico.forEach((p) => addBody(p));

  // 2. Situación de partida
  addH1('2. Situación de partida (síntesis)');
  data.situacionPartida.forEach((p) => addBody(p));

  // 3. Objetivo Material Visualizado
  addH1(`3. Objetivo Material Visualizado — ${data.horizonDate}`);
  data.dimensionesOmv.forEach((dim) => {
    addH2(`${dim.codigo} ${dim.titulo}`);
    (dim.parrafos || []).forEach((p) => addBody(p.texto, Boolean(p.modificadoEnRevision)));
  });

  // 4. Formulación de misión y visión
  addH1('4. Formulación de misión y visión');
  children.push(
    new Paragraph({
      spacing: { after: 100 },
      children: [
        new TextRun({ text: 'Misión: ', bold: true, size: 20, color: OMV_NAVY, font: 'Calibri' }),
        new TextRun({ text: data.mision, size: 20, color: OMV_TEXT, font: 'Calibri' }),
      ],
    }),
    new Paragraph({
      spacing: { after: 140 },
      children: [
        new TextRun({ text: 'Visión: ', bold: true, size: 20, color: OMV_NAVY, font: 'Calibri' }),
        new TextRun({ text: data.vision, size: 20, color: OMV_TEXT, font: 'Calibri' }),
      ],
    }),
  );

  // 5. Indicadores e hitos (Table 2: Indicador | Estado a YYYY)
  addH1('5. Indicadores e hitos');
  if (data.indicadores.length > 0) {
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              new TableCell({
                width: { size: 34, type: WidthType.PERCENTAGE },
                borders: cellBorders,
                shading: { type: ShadingType.CLEAR, fill: OMV_NAVY },
                margins: { top: 90, bottom: 90, left: 120, right: 120 },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: 'Indicador', bold: true, size: 19, color: 'FFFFFF', font: 'Calibri' })],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 66, type: WidthType.PERCENTAGE },
                borders: cellBorders,
                shading: { type: ShadingType.CLEAR, fill: OMV_NAVY },
                margins: { top: 90, bottom: 90, left: 120, right: 120 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `Estado a ${data.horizonYear}`,
                        bold: true,
                        size: 19,
                        color: 'FFFFFF',
                        font: 'Calibri',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
          ...data.indicadores.map(
            (row, idx) =>
              new TableRow({
                children: [
                  new TableCell({
                    borders: cellBorders,
                    shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : OMV_TINT_LIGHT },
                    margins: { top: 80, bottom: 80, left: 120, right: 120 },
                    children: [
                      new Paragraph({
                        children: [new TextRun({ text: row.indicador, bold: true, size: 19, color: OMV_NAVY, font: 'Calibri' })],
                      }),
                    ],
                  }),
                  new TableCell({
                    borders: cellBorders,
                    shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : OMV_TINT_LIGHT },
                    margins: { top: 80, bottom: 80, left: 120, right: 120 },
                    children: [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: row.estadoHorizonte,
                            size: 19,
                            color: row.modificadoEnRevision ? OMV_REDLINE : OMV_TEXT,
                            font: 'Calibri',
                          }),
                        ],
                      }),
                    ],
                  }),
                ],
              }),
          ),
        ],
      }),
    );
  }

  if (data.hitosReferencia.length > 0) {
    addH2('Hitos de referencia (antecedentes que respaldan las capacidades)');
    data.hitosReferencia.forEach((h) => {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          bullet: { level: 0 },
          children: [new TextRun({ text: h, size: 20, color: OMV_TEXT, font: 'Calibri' })],
        }),
      );
    });
  }

  // 6. Continuidad dentro del CVA — pasos 2 a 4
  addH1('6. Continuidad dentro del CVA — pasos 2 a 4');
  data.continuidadCva.forEach((p) => addBody(p));

  const doc = new Document({
    sections: [
      {
        properties: {
          page: { margin: { top: 1100, bottom: 1100, left: 1150, right: 1150 } },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `GS Consultora · Informe Preliminar OMV ${data.clientName} (${data.projectCode}) · Página `,
                    size: 16,
                    color: OMV_MUTED,
                    font: 'Calibri',
                  }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: OMV_MUTED, font: 'Calibri' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, buildOmvFileName(data, 'docx'));
}

/**
 * Exports Official Preliminary OMV Report (.pdf) with matching Navy #1F3864 editorial design.
 */
export function exportOfficialOmvPdf(data: OmvReportData): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 18;
  const contentW = pageW - marginX * 2;
  let y = 24;

  const ensureSpace = (mm: number) => {
    if (y + mm > pageH - 20) {
      doc.addPage();
      y = 22;
    }
  };

  // Cover Header
  doc.setFillColor(...PDF_NAVY);
  doc.rect(0, 0, pageW, 34, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('Informe de Objetivo Material Visualizado (OMV) – Preliminar', marginX, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(217, 226, 243);
  doc.text(`${data.clientName} · Horizonte: ${data.horizonYear}  |  GS Consultora`, marginX, 24);
  y = 42;

  // Ficha Técnica (6x2)
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8.8, cellPadding: 2.8, textColor: PDF_TEXT, lineColor: [197, 210, 232], lineWidth: 0.2 },
    columnStyles: {
      0: { cellWidth: 48, fillColor: PDF_TINT_DARK, textColor: PDF_NAVY, fontStyle: 'bold' },
      1: { cellWidth: contentW - 48 },
    },
    body: [
      ['Cliente', data.clientDescription],
      ['Proyecto', data.projectCode],
      ['Metodología', 'Círculo Virtuoso de la Acción (CVA) — Paso 1: OMV'],
      ['Fecha de referencia', data.horizonDate],
      ['Elaborado por', data.consultants],
      ['Revisión', data.revisionLabel],
    ],
    didParseCell: (hook) => {
      if (hook.section === 'body' && hook.row.index === 5 && hook.column.index === 1 && data.revisionNumber > 0) {
        hook.cell.styles.textColor = PDF_REDLINE;
      }
    },
  });
  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 40) + 8;

  const addH1 = (title: string) => {
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(...PDF_NAVY);
    doc.text(title, marginX, y);
    y += 1.8;
    doc.setDrawColor(...PDF_NAVY);
    doc.setLineWidth(0.45);
    doc.line(marginX, y, pageW - marginX, y);
    y += 5.5;
  };

  const addH2 = (title: string) => {
    ensureSpace(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...PDF_NAVY);
    doc.text(title, marginX, y);
    y += 4.8;
  };

  const addBody = (text: string, isRed = false) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(...(isRed ? PDF_REDLINE : PDF_TEXT));
    const lines = doc.splitTextToSize(text, contentW);
    ensureSpace(lines.length * 4.3 + 3);
    doc.text(lines, marginX, y);
    y += lines.length * 4.3 + 2.5;
  };

  addH1('1. Marco metodológico y alcance');
  data.marcoMetodologico.forEach((p) => addBody(p));

  addH1('2. Situación de partida (síntesis)');
  data.situacionPartida.forEach((p) => addBody(p));

  addH1(`3. Objetivo Material Visualizado — ${data.horizonDate}`);
  data.dimensionesOmv.forEach((dim) => {
    addH2(`${dim.codigo} ${dim.titulo}`);
    (dim.parrafos || []).forEach((p) => addBody(p.texto, Boolean(p.modificadoEnRevision)));
  });

  addH1('4. Formulación de misión y visión');
  addBody(`Misión: ${data.mision}`);
  addBody(`Visión: ${data.vision}`);

  addH1('5. Indicadores e hitos');
  if (data.indicadores.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      head: [['Indicador', `Estado a ${data.horizonYear}`]],
      body: data.indicadores.map((r) => [r.indicador, r.estadoHorizonte]),
      styles: { font: 'helvetica', fontSize: 8.6, cellPadding: 2.6, textColor: PDF_TEXT, lineColor: [197, 210, 232], lineWidth: 0.2 },
      headStyles: { fillColor: PDF_NAVY, textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: PDF_TINT_LIGHT },
      columnStyles: {
        0: { cellWidth: 52, fontStyle: 'bold', textColor: PDF_NAVY },
        1: { cellWidth: contentW - 52 },
      },
      didParseCell: (hook) => {
        if (hook.section === 'body' && hook.column.index === 1) {
          const item = data.indicadores[hook.row.index];
          if (item?.modificadoEnRevision) {
            hook.cell.styles.textColor = PDF_REDLINE;
          }
        }
      },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 30) + 6;
  }

  if (data.hitosReferencia.length > 0) {
    addH2('Hitos de referencia (antecedentes que respaldan las capacidades)');
    data.hitosReferencia.forEach((h) => addBody(`•  ${h}`));
  }

  addH1('6. Continuidad dentro del CVA — pasos 2 a 4');
  data.continuidadCva.forEach((p) => addBody(p));

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(197, 210, 232);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 13, pageW - marginX, pageH - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...PDF_MUTED);
    doc.text(
      `GS Consultora · Informe Preliminar OMV — ${data.clientName} (${data.projectCode})`,
      marginX,
      pageH - 8.5,
    );
    doc.setFont('helvetica', 'bold');
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 8.5, { align: 'right' });
  }

  doc.save(buildOmvFileName(data, 'pdf'));
}
