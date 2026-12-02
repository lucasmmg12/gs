import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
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
import { DIAGNOSTIC_AREAS, type ResponseOptionValue } from '../data/diagnosticQuestions';
import {
  DEFAULT_OMV_TARGETS,
  LIKERT_1_TO_5_QUESTION_IDS,
  OFFICIAL_IRE_12_DIMENSIONS,
} from '../data/gsAxisMetadata';
import type { OfficialDiagnostic360DocxOptions } from './gsOfficialExporter';

// Exact palette extracted from 26-028-LOZANO-DIAGNOSTICO_360_Rev10.docx
const C_NAVY = '1F3A5F';
const C_DARK_BANNER = '1A2733';
const C_TERRACOTTA = 'B8621B';
const C_GREEN = '4E8B6A';
const C_MUTED = '6B7280';
const C_BG_LIGHT = 'F4F7FA';
const C_BG_ALT = 'EAEFF4';
const C_BG_GREEN = 'EAF2EC';
const C_BG_WARM = 'FBF4E9';
const C_BORDER = 'D8E1EC';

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

function sanitizeSlug(name: string): string {
  return (name || 'CLIENTE')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9ÁÉÍÓÚÑ_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'CLIENTE';
}

function optionToLikert1to5(questionId: number, opt?: ResponseOptionValue, override?: number): number | null {
  if (override && override >= 1 && override <= 5) return override;
  if (!opt) return null;
  const isInverse = questionId === 6 || questionId === 74;
  const baseMap: Record<ResponseOptionValue, number> = {
    formal_active: 5,
    informal_active: 4,
    partial_dev: 3,
    none_no_record: 1,
    unknown_na: 2,
  };
  const val = baseMap[opt] || 3;
  return isInverse ? 6 - val : val;
}

const OPTION_LABELS: { value: ResponseOptionValue; label: string }[] = [
  { value: 'formal_active', label: 'Formalizado y activo (5)' },
  { value: 'informal_active', label: 'Informal / parcial alto (4)' },
  { value: 'partial_dev', label: 'En desarrollo (3)' },
  { value: 'none_no_record', label: 'Inexistente / sin registro (1)' },
  { value: 'unknown_na', label: 'No sabe / N/A' },
];

/**
 * Generates the Official GS Diagnostic 360° Form (.docx) — Rev10
 * 11 Areas · 103 Questions · Per-Area KPIs · CVA/OMV · IME + IRE
 * Strictly matching `26-028-LOZANO-DIAGNOSTICO_360_Rev10.docx` from `01 Pruebas`.
 */
export async function exportDiagnostic360Rev10Docx(opts: OfficialDiagnostic360DocxOptions): Promise<void> {
  const clientName = (opts.client.name || 'Empresa Cliente').trim();
  const projectCode = (opts.projectCode || '26-028').trim();
  const todayStr = new Date().toLocaleDateString('es-AR');
  const targets = opts.omvTargets && opts.omvTargets.length > 0 ? opts.omvTargets : DEFAULT_OMV_TARGETS;

  const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: C_BORDER };
  const borders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

  const children: (Paragraph | Table)[] = [];

  // 1. Institutional Cover Banner Table
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              borders,
              shading: { type: ShadingType.CLEAR, fill: C_DARK_BANNER },
              margins: { top: 200, bottom: 160, left: 220, right: 220 },
              children: [
                new Paragraph({
                  spacing: { after: 60 },
                  children: [
                    new TextRun({
                      text: 'GS CONSULTORA  ·  DESARROLLO Y ACELERACIÓN DE PYMES',
                      bold: true,
                      size: 18,
                      color: 'D8E1EC',
                      font: 'Calibri',
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { after: 80 },
                  children: [
                    new TextRun({
                      text: `FORMULARIO DE DIAGNÓSTICO INTEGRAL 360° — ${clientName.toUpperCase()}`,
                      bold: true,
                      size: 30,
                      color: 'FFFFFF',
                      font: 'Calibri',
                    }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `${opts.client.rubro || 'Empresa PyME'} · ${opts.client.location || 'Argentina'}`,
                      size: 20,
                      color: 'E5E7EB',
                      font: 'Calibri',
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              borders,
              shading: { type: ShadingType.CLEAR, fill: C_TERRACOTTA },
              margins: { top: 90, bottom: 90, left: 220, right: 220 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `11 Áreas · ${opts.results.totalQuestions} Preguntas · KPIs por Área · Visión CVA · IME (${opts.results.globalIme}%) + IRE (${opts.results.globalIre}%)`,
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
      ],
    }),
    new Paragraph({ spacing: { after: 180 }, children: [] }),
  );

  // 2. Ficha de Datos de la Empresa (7x4)
  const fichaPairs: [string, string, string, string][] = [
    ['Nombre de la empresa', clientName.toUpperCase(), 'Código cliente:', projectCode],
    ['Razón social', clientName, 'Consultor:', opts.consultantName || 'Equipo Consultora GS'],
    ['Sector / Rubro', opts.client.rubro || 'PyME en profesionalización', 'Sesión N°:', opts.sessionNumber || 'Consolidado 360°'],
    ['Ubicación', opts.client.location || 'Argentina', 'Revisor:', opts.reviewerName || 'Dirección Metodológica GS'],
    ['Sitio web / contacto', opts.client.website || '—', 'Fecha emisión:', todayStr],
    ['Respondente', opts.client.respondent || `Directorio ${clientName}`, 'Versión:', 'Rev10 — Oficial GS'],
    ['Cobertura relevada', `${opts.results.totalAnswered} / ${opts.results.totalQuestions} (${opts.results.progressPercentage}%)`, 'Índices:', `IME ${opts.results.globalIme}% (${opts.results.globalIme10}/10) · IRE ${opts.results.globalIre}%`],
  ];

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: fichaPairs.map(
        ([l1, v1, l2, v2]) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 22, type: WidthType.PERCENTAGE },
                borders,
                shading: { type: ShadingType.CLEAR, fill: C_BG_ALT },
                margins: { top: 70, bottom: 70, left: 100, right: 100 },
                children: [new Paragraph({ children: [new TextRun({ text: l1, bold: true, size: 18, color: C_NAVY, font: 'Calibri' })] })],
              }),
              new TableCell({
                width: { size: 30, type: WidthType.PERCENTAGE },
                borders,
                shading: { type: ShadingType.CLEAR, fill: 'FFFFFF' },
                margins: { top: 70, bottom: 70, left: 100, right: 100 },
                children: [new Paragraph({ children: [new TextRun({ text: v1, size: 18, color: C_DARK_BANNER, font: 'Calibri' })] })],
              }),
              new TableCell({
                width: { size: 20, type: WidthType.PERCENTAGE },
                borders,
                shading: { type: ShadingType.CLEAR, fill: C_BG_ALT },
                margins: { top: 70, bottom: 70, left: 100, right: 100 },
                children: [new Paragraph({ children: [new TextRun({ text: l2, bold: true, size: 18, color: C_NAVY, font: 'Calibri' })] })],
              }),
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                borders,
                shading: { type: ShadingType.CLEAR, fill: 'FFFFFF' },
                margins: { top: 70, bottom: 70, left: 100, right: 100 },
                children: [new Paragraph({ children: [new TextRun({ text: v2, size: 18, color: C_DARK_BANNER, font: 'Calibri' })] })],
              }),
            ],
          }),
      ),
    }),
    new Paragraph({ spacing: { after: 180 }, children: [] }),
  );

  // 3. Bloque CVA / OMV + KPIs Base
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              borders,
              shading: { type: ShadingType.CLEAR, fill: C_NAVY },
              margins: { top: 90, bottom: 90, left: 140, right: 140 },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: 'PREGUNTA CENTRAL — ENFOQUE CVA (OBJETIVO MATERIAL VISUALIZADO)', bold: true, size: 20, color: 'FFFFFF', font: 'Calibri' })],
                }),
              ],
            }),
          ],
        }),
        new TableRow({
          children: [
            new TableCell({
              borders,
              shading: { type: ShadingType.CLEAR, fill: C_BG_WARM },
              margins: { top: 100, bottom: 100, left: 140, right: 140 },
              children: [
                new Paragraph({
                  spacing: { after: 60 },
                  children: [
                    new TextRun({
                      text: `OMV. ¿Cómo ve a ${clientName} dentro de 3 años, con todo lo que proyecta ya funcionando en tiempo presente?`,
                      bold: true,
                      size: 19,
                      color: C_TERRACOTTA,
                      font: 'Calibri',
                    }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text:
                        opts.omvText?.trim() ||
                        'Pendiente de consolidación definitiva con los socios en la etapa de validación del Informe Preliminar OMV.',
                      size: 19,
                      color: C_DARK_BANNER,
                      font: 'Calibri',
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    new Paragraph({ spacing: { after: 120 }, children: [] }),
  );

  // Base KPIs Table (CVA Targets)
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          tableHeader: true,
          children: ['Indicador / KPI Base', 'Unidad', 'Valor actual / Meta 3 años'].map(
            (h) =>
              new TableCell({
                borders,
                shading: { type: ShadingType.CLEAR, fill: C_NAVY },
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
                children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 18, color: 'FFFFFF', font: 'Calibri' })] })],
              }),
          ),
        }),
        ...targets.map(
          (t, idx) =>
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 42, type: WidthType.PERCENTAGE },
                  borders,
                  shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                  margins: { top: 70, bottom: 70, left: 100, right: 100 },
                  children: [new Paragraph({ children: [new TextRun({ text: t.indicator, bold: true, size: 18, color: C_NAVY, font: 'Calibri' })] })],
                }),
                new TableCell({
                  width: { size: 18, type: WidthType.PERCENTAGE },
                  borders,
                  shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                  margins: { top: 70, bottom: 70, left: 100, right: 100 },
                  children: [new Paragraph({ children: [new TextRun({ text: t.unit, size: 18, color: C_MUTED, font: 'Calibri' })] })],
                }),
                new TableCell({
                  width: { size: 40, type: WidthType.PERCENTAGE },
                  borders,
                  shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                  margins: { top: 70, bottom: 70, left: 100, right: 100 },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: t.target3Years || t.currentValue || 'A relevar',
                          size: 18,
                          color: C_DARK_BANNER,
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
    new Paragraph({ spacing: { after: 200 }, children: [] }),
  );

  // 4. All 11 Areas · 103 Questions + Per-Area KPIs
  for (const area of DIAGNOSTIC_AREAS) {
    const areaScore = opts.results.areaScores.find((a) => a.areaId === area.id);

    // Area Banner Table
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                borders,
                shading: { type: ShadingType.CLEAR, fill: C_NAVY },
                margins: { top: 100, bottom: 100, left: 140, right: 140 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `ÁREA ${area.number} — ${area.name.toUpperCase()}`,
                        bold: true,
                        size: 22,
                        color: 'FFFFFF',
                        font: 'Calibri',
                      }),
                      new TextRun({
                        text: areaScore
                          ? `   |   IME: ${areaScore.imeScore}% (${areaScore.imeScale10}/10)  ·  IRE: ${areaScore.ireScore}%`
                          : '',
                        size: 18,
                        color: 'D8E1EC',
                        font: 'Calibri',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
          new TableRow({
            children: [
              new TableCell({
                borders,
                shading: { type: ShadingType.CLEAR, fill: C_BG_LIGHT },
                margins: { top: 70, bottom: 70, left: 140, right: 140 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `${area.description}  (Eje Pentágono: ${area.pentagonAxis} · Ponderación IME: ${Math.round(area.imeWeight * 100)}%)`,
                        italics: true,
                        size: 18,
                        color: C_MUTED,
                        font: 'Calibri',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new Paragraph({ spacing: { after: 100 }, children: [] }),
    );

    // Questions inside area
    for (const q of area.questions) {
      const selectedVal = opts.answers[q.id];
      const qual = opts.qualitativeMap?.[q.id];
      const likertScale = LIKERT_1_TO_5_QUESTION_IDS[q.id];
      const likertScore = likertScale ? optionToLikert1to5(q.id, selectedVal, opts.likertOverrides?.[q.id]) : null;

      const qRows: TableRow[] = [
        new TableRow({
          children: [
            new TableCell({
              borders,
              shading: { type: ShadingType.CLEAR, fill: C_BG_ALT },
              margins: { top: 75, bottom: 75, left: 120, right: 120 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: `${q.id}. `, bold: true, size: 19, color: C_NAVY, font: 'Calibri' }),
                    new TextRun({ text: q.title, bold: true, size: 19, color: C_DARK_BANNER, font: 'Calibri' }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ];

      if (q.guide) {
        qRows.push(
          new TableRow({
            children: [
              new TableCell({
                borders,
                shading: { type: ShadingType.CLEAR, fill: C_BG_WARM },
                margins: { top: 55, bottom: 55, left: 120, right: 120 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({ text: `Guía: ${q.guide}`, italics: true, size: 17, color: C_TERRACOTTA, font: 'Calibri' }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        );
      }

      // Checkboxes row (Likert 1-5 or standard 5 options)
      const checkboxLine = likertScale
        ? likertScale.map((lbl, idx) => `${likertScore === idx + 1 ? '☒' : '☐'} ${idx + 1}. ${lbl}`).join('    ')
        : OPTION_LABELS.map((o) => `${selectedVal === o.value ? '☒' : '☐'} ${o.label}`).join('   ');

      qRows.push(
        new TableRow({
          children: [
            new TableCell({
              borders,
              shading: { type: ShadingType.CLEAR, fill: selectedVal ? C_BG_GREEN : 'FFFFFF' },
              margins: { top: 65, bottom: 65, left: 120, right: 120 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: checkboxLine,
                      size: 17,
                      color: selectedVal ? C_GREEN : C_MUTED,
                      bold: Boolean(selectedVal),
                      font: 'Calibri',
                    }),
                  ],
                }),
              ],
            }),
          ],
        }),
      );

      // Qualitative evidence / consultant answer
      const answerText = qual?.answer?.trim()
        ? qual.answer.trim()
        : selectedVal
          ? q.options.find((o) => o.value === selectedVal)?.label || 'Respondida'
          : 'Sin respuesta registrada aún.';

      const bodyRuns: TextRun[] = [
        new TextRun({ text: 'Respuesta / Evidencia: ', bold: true, size: 18, color: C_NAVY, font: 'Calibri' }),
        new TextRun({ text: answerText, size: 18, color: C_DARK_BANNER, font: 'Calibri' }),
      ];
      if (qual?.quote?.trim()) {
        bodyRuns.push(
          new TextRun({ text: `\nCita relevada: "${qual.quote.trim()}"`, italics: true, size: 17, color: C_MUTED, font: 'Calibri' }),
        );
      }

      qRows.push(
        new TableRow({
          children: [
            new TableCell({
              borders,
              shading: { type: ShadingType.CLEAR, fill: 'FFFFFF' },
              margins: { top: 70, bottom: 70, left: 120, right: 120 },
              children: [new Paragraph({ children: bodyRuns })],
            }),
          ],
        }),
      );

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: qRows,
        }),
        new Paragraph({ spacing: { after: 80 }, children: [] }),
      );
    }

    // Per-Area KPI Table
    if (area.kpis && area.kpis.length > 0) {
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              tableHeader: true,
              children: [`KPIs — Área ${area.number}`, 'Unidad', 'Valor actual'].map(
                (h) =>
                  new TableCell({
                    borders,
                    shading: { type: ShadingType.CLEAR, fill: C_TERRACOTTA },
                    margins: { top: 65, bottom: 65, left: 100, right: 100 },
                    children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 17, color: 'FFFFFF', font: 'Calibri' })] })],
                  }),
              ),
            }),
            ...area.kpis.map((kpi, kIdx) => {
              const val = opts.areaKpiValues?.[`${area.id}_${kpi.name}`] || kpi.baseline || 'Sin dato relevado';
              return new TableRow({
                children: [
                  new TableCell({
                    width: { size: 50, type: WidthType.PERCENTAGE },
                    borders,
                    shading: { type: ShadingType.CLEAR, fill: kIdx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                    margins: { top: 60, bottom: 60, left: 100, right: 100 },
                    children: [new Paragraph({ children: [new TextRun({ text: kpi.name, bold: true, size: 17, color: C_NAVY, font: 'Calibri' })] })],
                  }),
                  new TableCell({
                    width: { size: 16, type: WidthType.PERCENTAGE },
                    borders,
                    shading: { type: ShadingType.CLEAR, fill: kIdx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                    margins: { top: 60, bottom: 60, left: 100, right: 100 },
                    children: [new Paragraph({ children: [new TextRun({ text: kpi.unit, size: 17, color: C_MUTED, font: 'Calibri' })] })],
                  }),
                  new TableCell({
                    width: { size: 34, type: WidthType.PERCENTAGE },
                    borders,
                    shading: { type: ShadingType.CLEAR, fill: kIdx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                    margins: { top: 60, bottom: 60, left: 100, right: 100 },
                    children: [new Paragraph({ children: [new TextRun({ text: val, size: 17, color: C_DARK_BANNER, font: 'Calibri' })] })],
                  }),
                ],
              });
            }),
          ],
        }),
        new Paragraph({ spacing: { after: 200 }, children: [] }),
      );
    }
  }

  // 5. Closing Consolidation Matrices: IME (10 internal areas) + IRE (12-13 dimensions)
  children.push(
    new Paragraph({
      spacing: { before: 200, after: 120 },
      children: [
        new TextRun({
          text: 'CONSOLIDACIÓN METODOLÓGICA — ÍNDICE DE MADUREZ (IME) Y EXPOSICIÓN AL RIESGO (IRE)',
          bold: true,
          size: 24,
          color: C_NAVY,
          font: 'Calibri',
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          tableHeader: true,
          children: ['Área Organizacional', 'Eje Pentágono', 'Respondidas', 'IME (%)', 'IME /10', 'IRE (%)'].map(
            (h) =>
              new TableCell({
                borders,
                shading: { type: ShadingType.CLEAR, fill: C_NAVY },
                margins: { top: 75, bottom: 75, left: 90, right: 90 },
                children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 17, color: 'FFFFFF', font: 'Calibri' })] })],
              }),
          ),
        }),
        ...opts.results.areaScores.map(
          (a, idx) =>
            new TableRow({
              children: [
                `${a.areaName}`,
                a.pentagonAxis,
                `${a.answeredCount}/${a.totalQuestions}`,
                `${a.imeScore}%`,
                `${a.imeScale10}/10`,
                `${a.ireScore}%`,
              ].map(
                (val, colIdx) =>
                  new TableCell({
                    borders,
                    shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                    margins: { top: 65, bottom: 65, left: 90, right: 90 },
                    children: [
                      new Paragraph({
                        alignment: colIdx >= 2 ? AlignmentType.CENTER : AlignmentType.LEFT,
                        children: [
                          new TextRun({
                            text: val,
                            bold: colIdx === 0 || colIdx === 3,
                            size: 17,
                            color: colIdx === 0 ? C_NAVY : C_DARK_BANNER,
                            font: 'Calibri',
                          }),
                        ],
                      }),
                    ],
                  }),
              ),
            }),
        ),
        new TableRow({
          children: [
            'TOTAL GLOBAL CONSOLIDADO',
            'Pentágono 360°',
            `${opts.results.totalAnswered}/${opts.results.totalQuestions}`,
            `${opts.results.globalIme}%`,
            `${opts.results.globalIme10}/10`,
            `${opts.results.globalIre}%`,
          ].map(
            (val, colIdx) =>
              new TableCell({
                borders,
                shading: { type: ShadingType.CLEAR, fill: C_BG_GREEN },
                margins: { top: 75, bottom: 75, left: 90, right: 90 },
                children: [
                  new Paragraph({
                    alignment: colIdx >= 2 ? AlignmentType.CENTER : AlignmentType.LEFT,
                    children: [new TextRun({ text: val, bold: true, size: 18, color: C_NAVY, font: 'Calibri' })],
                  }),
                ],
              }),
          ),
        }),
      ],
    }),
    new Paragraph({ spacing: { after: 180 }, children: [] }),
  );

  // IRE Dimensions Table
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          tableHeader: true,
          children: ['Cód.', 'Dimensión de Riesgo (IRE)', 'Peso', 'Mitigación Sugerida'].map(
            (h) =>
              new TableCell({
                borders,
                shading: { type: ShadingType.CLEAR, fill: C_TERRACOTTA },
                margins: { top: 75, bottom: 75, left: 90, right: 90 },
                children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, size: 17, color: 'FFFFFF', font: 'Calibri' })] })],
              }),
          ),
        }),
        ...OFFICIAL_IRE_12_DIMENSIONS.map(
          (dim, idx) =>
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 10, type: WidthType.PERCENTAGE },
                  borders,
                  shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                  margins: { top: 60, bottom: 60, left: 80, right: 80 },
                  children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: dim.code, bold: true, size: 17, color: C_TERRACOTTA, font: 'Calibri' })] })],
                }),
                new TableCell({
                  width: { size: 32, type: WidthType.PERCENTAGE },
                  borders,
                  shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                  margins: { top: 60, bottom: 60, left: 80, right: 80 },
                  children: [new Paragraph({ children: [new TextRun({ text: dim.name, bold: true, size: 17, color: C_NAVY, font: 'Calibri' })] })],
                }),
                new TableCell({
                  width: { size: 10, type: WidthType.PERCENTAGE },
                  borders,
                  shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                  margins: { top: 60, bottom: 60, left: 80, right: 80 },
                  children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `${Math.round(dim.weight * 100)}%`, size: 17, color: C_DARK_BANNER, font: 'Calibri' })] })],
                }),
                new TableCell({
                  width: { size: 48, type: WidthType.PERCENTAGE },
                  borders,
                  shading: { type: ShadingType.CLEAR, fill: idx % 2 === 0 ? 'FFFFFF' : C_BG_LIGHT },
                  margins: { top: 60, bottom: 60, left: 80, right: 80 },
                  children: [new Paragraph({ children: [new TextRun({ text: dim.defaultMitigation, size: 17, color: C_MUTED, font: 'Calibri' })] })],
                }),
              ],
            }),
        ),
      ],
    }),
  );

  const doc = new Document({
    sections: [
      {
        properties: {
          page: { margin: { top: 1000, bottom: 1000, left: 1050, right: 1050 } },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `GS Consultora · Diagnóstico Integral 360° (Rev10) · ${projectCode}-${clientName.toUpperCase()}`,
                    size: 16,
                    color: C_MUTED,
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `Confidencial · ${clientName} · Página `,
                    size: 16,
                    color: C_MUTED,
                    font: 'Calibri',
                  }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: C_MUTED, font: 'Calibri' }),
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
  triggerBlobDownload(blob, `${projectCode}-${sanitizeSlug(clientName)}-DIAGNOSTICO_360_Rev10.docx`);
}
