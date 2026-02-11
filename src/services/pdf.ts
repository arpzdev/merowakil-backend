import PDFDocument from 'pdfkit';
import type { ChatResponseMetadata } from '../types/index.js';

export interface PdfExportOptions {
  content: string;
  query: string;
  metadata: ChatResponseMetadata;
}

/**
 * Generate a PDF document from an AI response.
 *
 * Returns a Buffer containing the PDF binary data.
 */
export async function generatePdf(
  options: PdfExportOptions,
): Promise<Buffer> {
  const { content, query, metadata } = options;

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 60, bottom: 60, left: 60, right: 60 },
        info: {
          Title: `Mero Wakil - Legal Research Report`,
          Author: 'Mero Wakil AI Legal Research Assistant',
          Subject: query,
          Creator: 'Mero Wakil',
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // ── Header ──
      doc
        .fontSize(20)
        .font('Helvetica-Bold')
        .text('Mero Wakil', { align: 'center' });
      doc
        .fontSize(10)
        .font('Helvetica')
        .fillColor('#666666')
        .text('AI Legal Research Assistant — Nepal Supreme Court Cases', {
          align: 'center',
        });
      doc.moveDown(0.5);

      // Divider
      doc
        .moveTo(60, doc.y)
        .lineTo(535, doc.y)
        .strokeColor('#cccccc')
        .stroke();
      doc.moveDown(0.5);

      // ── Query Section ──
      doc
        .fontSize(11)
        .font('Helvetica-Bold')
        .fillColor('#333333')
        .text('Research Query:');
      doc
        .fontSize(11)
        .font('Helvetica')
        .fillColor('#000000')
        .text(query);
      doc.moveDown(0.3);

      // ── Metadata ──
      doc
        .fontSize(9)
        .font('Helvetica')
        .fillColor('#666666')
        .text(
          `Cases Found: ${metadata.caseIds.length} | ` +
            `Chunks Analyzed: ${metadata.totalChunksUsed} | ` +
            `Query Time: ${metadata.queryTimeMs}ms`,
        );
      doc.moveDown(0.3);

      if (metadata.sources.length > 0) {
        const caseList = metadata.sources
          .map((s) => `NKP ${s.caseId}`)
          .join(', ');
        doc.text(`Case References: ${caseList}`);
      }
      doc.moveDown(0.5);

      // Divider
      doc
        .moveTo(60, doc.y)
        .lineTo(535, doc.y)
        .strokeColor('#cccccc')
        .stroke();
      doc.moveDown(0.5);

      // ── Main Content ──
      // Parse markdown-like content into basic PDF formatting
      const lines = content.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();

        if (trimmed.startsWith('## ')) {
          // H2 heading
          doc.moveDown(0.5);
          doc
            .fontSize(14)
            .font('Helvetica-Bold')
            .fillColor('#1a1a1a')
            .text(trimmed.replace(/^##\s+/, ''));
          doc.moveDown(0.3);
        } else if (trimmed.startsWith('### ')) {
          // H3 heading
          doc.moveDown(0.3);
          doc
            .fontSize(12)
            .font('Helvetica-Bold')
            .fillColor('#333333')
            .text(trimmed.replace(/^###\s+/, ''));
          doc.moveDown(0.2);
        } else if (trimmed.startsWith('**') && trimmed.endsWith('**')) {
          // Bold line
          doc
            .fontSize(11)
            .font('Helvetica-Bold')
            .fillColor('#000000')
            .text(trimmed.replace(/\*\*/g, ''));
        } else if (trimmed.startsWith('- ') || trimmed.match(/^\d+\.\s/)) {
          // List item
          doc
            .fontSize(11)
            .font('Helvetica')
            .fillColor('#000000')
            .text(trimmed, { indent: 15 });
        } else if (trimmed === '---') {
          // Horizontal rule
          doc.moveDown(0.5);
          doc
            .moveTo(60, doc.y)
            .lineTo(535, doc.y)
            .strokeColor('#eeeeee')
            .stroke();
          doc.moveDown(0.5);
        } else if (trimmed === '') {
          doc.moveDown(0.3);
        } else {
          // Regular paragraph — handle inline bold (**text**)
          doc
            .fontSize(11)
            .font('Helvetica')
            .fillColor('#000000')
            .text(trimmed.replace(/\*\*/g, ''));
        }
      }

      // ── Footer ──
      doc.moveDown(1);
      doc
        .moveTo(60, doc.y)
        .lineTo(535, doc.y)
        .strokeColor('#cccccc')
        .stroke();
      doc.moveDown(0.5);

      // Source URLs
      if (metadata.sources.length > 0) {
        doc
          .fontSize(9)
          .font('Helvetica-Bold')
          .fillColor('#333333')
          .text('Sources:');
        for (const source of metadata.sources) {
          doc
            .fontSize(9)
            .font('Helvetica')
            .fillColor('#0066cc')
            .text(`NKP Case ${source.caseId}: ${source.sourceUrl}`, {
              link: source.sourceUrl,
              underline: true,
            });
        }
        doc.moveDown(0.5);
      }

      doc
        .fontSize(8)
        .font('Helvetica')
        .fillColor('#999999')
        .text(
          `Generated on: ${new Date().toISOString()} | Mero Wakil AI Legal Research Assistant`,
          { align: 'center' },
        );
      doc
        .fontSize(8)
        .text(
          'Disclaimer: This report is generated by AI for research purposes only and does not constitute legal advice.',
          { align: 'center' },
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
