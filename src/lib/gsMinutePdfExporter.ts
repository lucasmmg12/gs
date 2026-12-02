import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { OfficialMinuteDocxOptions } from './gsOfficialExporter';

const TERRACOTTA: [number, number, number] = [224, 123, 84]; // #E07B54 (Exact GS Minuta fill)
const CHARCOAL: [number, number, number] = [26, 26, 26];
const MUTED: [number, number, number] = [95, 102, 114];
const LIGHT_BG: [number, number, number] = [250, 246, 243];
const BORDER_GRAY: [number, number, number] = [220, 224, 230];
const BURGUNDY: [number, number, number] = [122, 28, 36]; // #7A1C24

function sanitizeSlug(name: string): string {
  return (name || 'EJEMPLO_SAS')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9ÁÉÍÓÚÑ_-]+/g, '')
    .slice(0, 24) || 'CLIENTE';
}

export function buildMinuteOfficialFileName(
  opts: Pick<OfficialMinuteDocxOptions, 'projectCode' | 'clientName' | 'sessionNumber' | 'shortDate' | 'meetingDate' | 'revision'>,
  ext: 'docx' | 'pdf',
): string {
  const projectCode = (opts.projectCode || '26-028').trim();
  const safeClient = sanitizeSlug(opts.clientName);
  const revClean = (opts.revision || '0').replace(/^rev\s*/i, '').trim() || '0';

  if (opts.sessionNumber !== undefined && opts.sessionNumber !== null && String(opts.sessionNumber).trim() !== '') {
    const numStr = String(opts.sessionNumber).replace(/\D/g, '').padStart(2, '0') || '01';
    let dStr = (opts.shortDate || '').trim();
    if (!dStr) {
      const m = (opts.meetingDate || '').match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
      if (m) {
        dStr = `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}-${m[3].slice(-2)}`;
      } else {
        const now = new Date();
        dStr = `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getFullYear()).slice(-2)}`;
      }
    }
    return `${projectCode}-${safeClient}-Minuta_N${numStr}_${dStr}_Rev${revClean}.${ext}`;
  }

  return `${projectCode}-${safeClient}-Minuta_de_Seguimiento_Rev${revClean}.${ext}`;
}

/**
 * Generates the Official GS Consultora Meeting Minute PDF (.pdf)
 * matching `26-028-LOZANOARQ-Minuta_N01..N10_Rev0.pdf` from `01 Pruebas`:
 * - Institutional header with GS Consultora badge + project code + meeting date
 * - Metadata table (4x2) with terracotta #E07B54 labels
 * - RESUMEN executive block
 * - Numbered topics with intro + structured bullets
 * - Optional 12-dimension Risk Matrix table (when provided, e.g. closing session N10)
 * - Commitments table (Responsable | Tema a tratar | Fecha de entrega)
 * - Closing Reflexión box
 * - Running footer on all pages with GS contact info and "Página X de N"
 */
export function exportOfficialMinutePdf(opts: OfficialMinuteDocxOptions): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentW = pageW - marginX * 2;

  const projectCode = (opts.projectCode || '26-028').trim();
  const clientName = (opts.clientName || 'Empresa Cliente').trim();
  const meetingDate =
    opts.meetingDate ||
    new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
  const sessionTag =
    opts.sessionNumber !== undefined && String(opts.sessionNumber).trim() !== ''
      ? ` · SESIÓN N°${String(opts.sessionNumber).replace(/\D/g, '').padStart(2, '0')}`
      : '';

  let y = 28;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 22) {
      doc.addPage();
      y = 26;
    }
  };

  // Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...CHARCOAL);
  doc.text(`MINUTA DE SEGUIMIENTO${sessionTag}`, marginX, y);
  y += 2.5;
  doc.setDrawColor(...TERRACOTTA);
  doc.setLineWidth(0.9);
  doc.line(marginX, y, marginX + 68, y);
  y += 6;

  // 1. Metadata Table (4x2)
  const gsAtt = opts.attendeesGS?.length ? opts.attendeesGS.join(', ') : 'Equipo Consultora GS';
  const clAtt = opts.attendeesClient?.length ? opts.attendeesClient.join(', ') : `Directorio ${clientName}`;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 3,
      lineColor: BORDER_GRAY,
      lineWidth: 0.25,
      textColor: CHARCOAL,
      valign: 'middle',
    },
    columnStyles: {
      0: {
        cellWidth: 42,
        fillColor: TERRACOTTA,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      1: {
        cellWidth: contentW - 42,
        fillColor: [255, 255, 255],
      },
    },
    body: [
      ['Título de la Reunión:', opts.meetingTitle || 'Acompañamiento en Desarrollo y Tutoría Estratégica'],
      ['Fecha:', meetingDate],
      ['Motivo:', opts.motivo || `Seguimiento metodológico y acuerdos operativos junto a ${clientName}.`],
      ['Asistentes:', `Consultora GS: ${gsAtt}\n${clientName}: ${clAtt}`],
    ],
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 36) + 7;

  // 2. RESUMEN Block (explicit block matching 01 Pruebas Minutas)
  if (opts.executiveSummary && opts.executiveSummary.trim()) {
    ensureSpace(24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...TERRACOTTA);
    doc.text('RESUMEN', marginX, y);
    y += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(...CHARCOAL);
    const summaryLines = doc.splitTextToSize(opts.executiveSummary.trim(), contentW - 6);
    const boxH = summaryLines.length * 4.4 + 6;
    ensureSpace(boxH + 4);
    doc.setFillColor(...LIGHT_BG);
    doc.setDrawColor(...TERRACOTTA);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, y - 1, contentW, boxH, 1.5, 1.5, 'FD');
    doc.text(summaryLines, marginX + 3, y + 3.5);
    y += boxH + 6;
  }

  // 3. Numbered Topics Discussed
  const topics =
    opts.topicsDiscussed && opts.topicsDiscussed.length > 0
      ? opts.topicsDiscussed
      : [
          {
            title: 'Síntesis Ejecutiva y Avances de la Sesión',
            intro: opts.motivo || `Desarrollo de los puntos centrales trabajados junto a ${clientName}.`,
            points: ['Revisión integral de acuerdos, brechas prioritarias y próximos hitos operativos.'],
          },
        ];

  topics.forEach((topic, idx) => {
    const cleanHeading = topic.title.replace(/^\d+\.\s*/, '').trim().toUpperCase();
    ensureSpace(16);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(...CHARCOAL);
    const headLines = doc.splitTextToSize(`${idx + 1}. ${cleanHeading}`, contentW);
    doc.text(headLines, marginX, y);
    y += headLines.length * 4.6 + 1.5;

    if (topic.intro && topic.intro.trim()) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.2);
      doc.setTextColor(...CHARCOAL);
      const introLines = doc.splitTextToSize(topic.intro.trim(), contentW);
      ensureSpace(introLines.length * 4.3 + 3);
      doc.text(introLines, marginX, y);
      y += introLines.length * 4.3 + 2;
    }

    (topic.points || []).forEach((rawPt) => {
      const cleaned = rawPt.replace(/\*\*/g, '').trim();
      if (!cleaned) return;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(...CHARCOAL);
      const ptLines = doc.splitTextToSize(`•  ${cleaned}`, contentW - 4);
      ensureSpace(ptLines.length * 4.2 + 2);
      doc.text(ptLines, marginX + 3, y);
      y += ptLines.length * 4.2 + 1.5;
    });

    y += 3;
  });

  // 4. Optional Risk Matrix Table (e.g., Session N10 in 01 Pruebas)
  if (opts.riskMatrix && opts.riskMatrix.length > 0) {
    ensureSpace(28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...TERRACOTTA);
    doc.text('MATRIZ DE RIESGOS RELEVADA EN SESIÓN', marginX, y);
    y += 4;

    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX },
      theme: 'grid',
      head: [['Dimensión de riesgo', 'Prob.', 'Impacto', 'Nivel']],
      body: opts.riskMatrix.map((r) => [
        r.dimension,
        String(r.probability),
        String(r.impact),
        r.level,
      ]),
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.5, lineColor: BORDER_GRAY, lineWidth: 0.2 },
      headStyles: { fillColor: TERRACOTTA, textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: contentW - 54 },
        1: { cellWidth: 16, halign: 'center' },
        2: { cellWidth: 18, halign: 'center' },
        3: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 3) {
          const val = String(data.cell.raw || '').toLowerCase();
          if (val.includes('crít') || val.includes('crit')) {
            data.cell.styles.textColor = BURGUNDY;
          } else if (val.includes('alto')) {
            data.cell.styles.textColor = [180, 83, 9];
          } else if (val.includes('bajo')) {
            data.cell.styles.textColor = [22, 101, 52];
          }
        }
      },
    });

    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 30) + 7;
  }

  // 5. Commitments Table (3 cols: Responsable | Tema a tratar | Fecha de entrega)
  ensureSpace(26);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...TERRACOTTA);
  doc.text('PRÓXIMOS PASOS Y COMPROMISOS', marginX, y);
  y += 4;

  const commitments =
    opts.commitments && opts.commitments.length > 0
      ? opts.commitments
      : [
          {
            responsible: `Directorio ${clientName}`,
            task: 'Validar acuerdos y fechas de implementación para la próxima sesión.',
            deadline: 'Antes de la próxima sesión',
          },
          {
            responsible: 'Consultora GS',
            task: 'Consolidar avances metodológicos en el expediente 360° y Master Plan.',
            deadline: 'Próxima semana',
          },
        ];

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    head: [['Responsable', 'Tema a tratar', 'Fecha de entrega']],
    body: commitments.map((c) => [c.responsible || clientName, c.task || '', c.deadline || 'Próxima sesión']),
    styles: {
      font: 'helvetica',
      fontSize: 8.8,
      cellPadding: 2.8,
      lineColor: BORDER_GRAY,
      lineWidth: 0.25,
      textColor: CHARCOAL,
    },
    headStyles: {
      fillColor: TERRACOTTA,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [250, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 42, fontStyle: 'bold' },
      1: { cellWidth: contentW - 76 },
      2: { cellWidth: 34 },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 25) + 7;

  // 6. Closing Reflection Callout
  if (opts.reflection && opts.reflection.trim()) {
    const cleanRef = opts.reflection.replace(/^Reflexión:\s*/i, '').trim();
    const refLines = doc.splitTextToSize(`Reflexión: ${cleanRef}`, contentW - 8);
    const refH = refLines.length * 4.3 + 6;
    ensureSpace(refH + 4);
    doc.setFillColor(246, 242, 234);
    doc.setDrawColor(...BURGUNDY);
    doc.setLineWidth(0.35);
    doc.roundedRect(marginX, y, contentW, refH, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.8);
    doc.setTextColor(...CHARCOAL);
    doc.text(refLines, marginX + 4, y + 4.5);
  }

  // 7. Apply Institutional Header & Footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);

    // Header bar
    doc.setFillColor(...CHARCOAL);
    doc.rect(0, 0, pageW, 17, 'F');
    doc.setFillColor(...TERRACOTTA);
    doc.rect(0, 17, pageW, 1.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text('GS CONSULTORA', marginX, 7.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(220, 224, 230);
    doc.text(
      `${projectCode}-${clientName.toUpperCase()}-DESARROLLO Y TUTORÍA ESTRATÉGICA`,
      marginX,
      13,
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text(meetingDate, pageW - marginX, 10.5, { align: 'right' });

    // Footer bar
    doc.setDrawColor(...BORDER_GRAY);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 14, pageW - marginX, pageH - 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(
      'GS - Consultora: Tel. 0264 - 15 559754 | 0264 - 15 4031540  ·  consultorags.com.ar',
      marginX,
      pageH - 9,
    );
    doc.setFont('helvetica', 'bold');
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 9, { align: 'right' });
  }

  doc.save(buildMinuteOfficialFileName(opts, 'pdf'));
}
