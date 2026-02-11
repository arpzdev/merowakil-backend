import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generatePdf } from '../../src/services/pdf.js';
import type { PdfExportOptions } from '../../src/services/pdf.js';

describe('PDF Service', () => {
  it('should generate a valid PDF buffer', async () => {
    const options: PdfExportOptions = {
      content: '## Decision No. 11000\n\nThis is a test case.\n\n### Key Points\n1. First point\n2. Second point\n\n### Judgment\nThe court ruled in favor of the petitioner.',
      query: 'land disputes',
      metadata: {
        caseIds: ['11000'],
        sources: [
          {
            caseId: '11000',
            sourceUrl: 'https://nkp.gov.np/full_detail/11000',
            decisionDateBs: '2079/01/13',
            decisionDateAd: 'N/A',
            distance: 0.15,
          },
        ],
        totalChunksUsed: 5,
        queryTimeMs: 150,
      },
    };

    const buffer = await generatePdf(options);

    // Verify it's a PDF (starts with %PDF)
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
    expect(buffer.toString('ascii', 0, 5)).toBe('%PDF-');
  });

  it('should handle empty content', async () => {
    const options: PdfExportOptions = {
      content: '',
      query: 'test',
      metadata: {
        caseIds: [],
        sources: [],
        totalChunksUsed: 0,
        queryTimeMs: 0,
      },
    };

    // Should not throw, even with empty content
    const buffer = await generatePdf(options);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(0);
  });

  it('should handle content with markdown formatting', async () => {
    const options: PdfExportOptions = {
      content: [
        '## Heading 2',
        '### Heading 3',
        '**Bold text**',
        '- List item 1',
        '- List item 2',
        '1. Numbered item',
        '---',
        'Regular paragraph text',
        '',
        'Another paragraph',
      ].join('\n'),
      query: 'formatting test',
      metadata: {
        caseIds: ['11000', '11001'],
        sources: [
          {
            caseId: '11000',
            sourceUrl: 'https://nkp.gov.np/full_detail/11000',
            decisionDateBs: 'N/A',
            decisionDateAd: 'N/A',
            distance: 0.1,
          },
          {
            caseId: '11001',
            sourceUrl: 'https://nkp.gov.np/full_detail/11001',
            decisionDateBs: 'N/A',
            decisionDateAd: 'N/A',
            distance: 0.2,
          },
        ],
        totalChunksUsed: 10,
        queryTimeMs: 200,
      },
    };

    const buffer = await generatePdf(options);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.toString('ascii', 0, 5)).toBe('%PDF-');
  });
});
