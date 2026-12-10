import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { OfficialMinuteDocxOptions } from './gsOfficialExporter';

const TERRACOTTA: [number, number, number] = [216, 120, 80]; // #D87850 (Exact GS Minuta fill from 26-028-LOZANOARQ)
const CHARCOAL: [number, number, number] = [26, 26, 26];
const MUTED: [number, number, number] = [95, 102, 114];
const BORDER_GRAY: [number, number, number] = [196, 200, 206];
const BURGUNDY: [number, number, number] = [122, 28, 36]; // #7A1C24
const TEAL_ACCENT: [number, number, number] = [13, 148, 136]; // #0D9488 (Powered by Grow Labs)

function getDataUrlDimensions(dataUrl: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth || img.width || 1, h: img.naturalHeight || img.height || 1 });
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    } catch {
      resolve(null);
    }
  });
}

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (/^data:image\/jpe?g/i.test(dataUrl)) return 'JPEG';
  if (/^data:image\/webp/i.test(dataUrl)) return 'WEBP';
  return 'PNG';
}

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
export async function buildOfficialMinutePdfBlob(
  opts: OfficialMinuteDocxOptions
): Promise<{ blob: Blob; fileName: string }> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 18;
  const contentW = pageW - marginX * 2;

  const projectCode = (opts.projectCode || '26-028').trim();
  const clientName = (opts.clientName || 'Empresa Cliente').trim();
  const meetingDate =
    opts.meetingDate ||
    new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
  const sessionTag =
    opts.sessionNumber !== undefined && String(opts.sessionNumber).trim() !== ''
      ? ` — N°${String(opts.sessionNumber).replace(/\D/g, '').padStart(2, '0')}`
      : '';

  // Pre-measure client logo if provided so aspect ratio is preserved cleanly in the top-right header
  let logoBox: { dataUrl: string; fmt: 'PNG' | 'JPEG' | 'WEBP'; drawW: number; drawH: number } | null = null;
  if (opts.clientLogoUrl && opts.clientLogoUrl.startsWith('data:image/')) {
    const dims = await getDataUrlDimensions(opts.clientLogoUrl);
    if (dims && dims.w > 0 && dims.h > 0) {
      const maxW = 40;
      const maxH = 14;
      const ratio = Math.min(maxW / dims.w, maxH / dims.h);
      logoBox = {
        dataUrl: opts.clientLogoUrl,
        fmt: detectImageFormat(opts.clientLogoUrl),
        drawW: Number((dims.w * ratio).toFixed(2)),
        drawH: Number((dims.h * ratio).toFixed(2)),
      };
    }
  }

  let y = 32;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 24) {
      doc.addPage();
      y = 30;
    }
  };

  // Title (matches 26-028-LOZANOARQ-Minuta_de_Reunión_N01_25-08-26_Rev0.pdf)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...CHARCOAL);
  doc.text(`MINUTA DE SEGUIMIENTO${sessionTag}`, marginX, y);
  y += 5;

  // 1. Metadata Table (4x2) with right-aligned terracotta labels
  const gsAtt = opts.attendeesGS?.length ? opts.attendeesGS.join(', ') : 'Equipo Consultora GS';
  const clAtt = opts.attendeesClient?.length ? opts.attendeesClient.join(', ') : `Directorio ${clientName}`;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9.2,
      cellPadding: 3,
      lineColor: BORDER_GRAY,
      lineWidth: 0.25,
      textColor: CHARCOAL,
      valign: 'middle',
    },
    columnStyles: {
      0: {
        cellWidth: 40,
        fillColor: TERRACOTTA,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'right',
      },
      1: {
        cellWidth: contentW - 40,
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

  // 2. RESUMEN Block (clean executive narrative matching reference PDF)
  if (opts.executiveSummary && opts.executiveSummary.trim()) {
    ensureSpace(22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...CHARCOAL);
    doc.text('RESUMEN', marginX, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.3);
    doc.setTextColor(...CHARCOAL);
    const summaryLines = doc.splitTextToSize(opts.executiveSummary.trim(), contentW);
    summaryLines.forEach((ln: string) => {
      ensureSpace(4.8);
      doc.text(ln, marginX, y);
      y += 4.5;
    });
    y += 4;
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

  // 5. Commitments Table (LOGÍSTICA Y PRÓXIMOS PASOS — exact heading from reference PDF)
  ensureSpace(26);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...CHARCOAL);
  doc.text('LOGÍSTICA Y PRÓXIMOS PASOS', marginX, y);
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

  // 6. Closing Reflection (REFLEXIÓN DE LA SESIÓN with terracotta left accent bar, matching reference PDF p.4)
  if (opts.reflection && opts.reflection.trim()) {
    const cleanRef = opts.reflection.replace(/^Reflexión(\s+de\s+la\s+sesión)?:\s*/i, '').trim();
    const refLines = doc.splitTextToSize(cleanRef, contentW - 7);
    const refH = refLines.length * 4.5 + 3;
    ensureSpace(refH + 10);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...CHARCOAL);
    doc.text('REFLEXIÓN DE LA SESIÓN', marginX, y);
    y += 5;

    doc.setFillColor(...TERRACOTTA);
    doc.rect(marginX, y - 3.5, 1.2, refH, 'F');

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.2);
    doc.setTextColor(...CHARCOAL);
    doc.text(refLines, marginX + 5, y);
  }

  // 7. Apply Clean White Institutional Header (with Client Logo top-right) & Footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);

    // Header (left: 3 italic lines matching 26-028-LOZANOARQ; right: client logo if available)
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(8.2);
    doc.setTextColor(...CHARCOAL);
    doc.text('MINUTA DE SEGUIMIENTO', marginX, 12.5);

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.6);
    doc.setTextColor(...CHARCOAL);
    doc.text(
      `${projectCode}-${clientName.toUpperCase()}-DESARROLLO Y TUTORÍA ESTRATÉGICA`,
      marginX,
      16.2,
    );
    doc.text(meetingDate, marginX, 19.8);

    if (logoBox) {
      try {
        doc.addImage(
          logoBox.dataUrl,
          logoBox.fmt,
          pageW - marginX - logoBox.drawW,
          8 + (14 - logoBox.drawH) / 2,
          logoBox.drawW,
          logoBox.drawH,
        );
      } catch {
        // ignore logo render errors
      }
    }

    // Footer bar (matching reference PDF + subtle Powered by Grow Labs)
    doc.setDrawColor(...BORDER_GRAY);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageH - 16, pageW - marginX, pageH - 16);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...CHARCOAL);
    doc.text(
      'GS - Consultora: Tel. 0264 - 15 559754 | 0264 - 15 4031540',
      marginX,
      pageH - 11.2,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...MUTED);
    doc.text('Visita nuestro sitio web', marginX, pageH - 7.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(...TEAL_ACCENT);
    doc.text('Powered by Grow Labs', pageW / 2, pageH - 9.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...CHARCOAL);
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, pageH - 9.5, { align: 'right' });
  }

  const fileName = buildMinuteOfficialFileName(opts, 'pdf');
  const blob = doc.output('blob');
  return { blob, fileName };
}

export async function exportOfficialMinutePdf(opts: OfficialMinuteDocxOptions): Promise<void> {
  const { blob, fileName } = await buildOfficialMinutePdfBlob(opts);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
