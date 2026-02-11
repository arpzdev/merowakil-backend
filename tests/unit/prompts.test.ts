import { describe, it, expect } from 'vitest';
import {
  SYSTEM_PROMPT,
  buildUserPrompt,
  buildNoResultsResponse,
} from '../../src/prompts/legal-template.js';
import type { GroupedCase } from '../../src/types/index.js';

describe('Legal Template Prompts', () => {
  describe('SYSTEM_PROMPT', () => {
    it('should contain critical guardrail instructions', () => {
      expect(SYSTEM_PROMPT).toContain('MUST ONLY use information');
      expect(SYSTEM_PROMPT).toContain('MUST NEVER fabricate');
      expect(SYSTEM_PROMPT).toContain(
        'I could not find relevant cases',
      );
    });

    it('should contain the response template format', () => {
      expect(SYSTEM_PROMPT).toContain('Decision No.');
      expect(SYSTEM_PROMPT).toContain('Key Points');
      expect(SYSTEM_PROMPT).toContain('Facts of the Case');
      expect(SYSTEM_PROMPT).toContain("Petitioner's Contention");
      expect(SYSTEM_PROMPT).toContain("Respondent's Contention");
      expect(SYSTEM_PROMPT).toContain('Legal Issues');
      expect(SYSTEM_PROMPT).toContain('Judgment');
      expect(SYSTEM_PROMPT).toContain('Significance');
      expect(SYSTEM_PROMPT).toContain('Source');
    });

    it('should define the Mero Wakil role', () => {
      expect(SYSTEM_PROMPT).toContain('Mero Wakil');
      expect(SYSTEM_PROMPT).toContain('Nepal');
    });

    it('should instruct multi-case response format', () => {
      expect(SYSTEM_PROMPT).toContain('Summary & Comparison');
    });
  });

  describe('buildUserPrompt', () => {
    it('should build a no-context prompt when no cases are provided', () => {
      const prompt = buildUserPrompt('land disputes', []);
      expect(prompt).toContain('land disputes');
      expect(prompt).toContain('No relevant cases were found');
      expect(prompt).toContain('Do NOT attempt to answer from your own knowledge');
    });

    it('should include case context when cases are provided', () => {
      const mockCase: GroupedCase = {
        caseId: '11000',
        sourceUrl: 'https://nkp.gov.np/full_detail/11000',
        decisionDateBs: '2079/01/13',
        decisionDateAd: 'N/A',
        chunks: [],
        bestDistance: 0.15,
        fullText:
          'Decision No. 11000 - Habeas Corpus\nThis is the full case text.',
      };

      const prompt = buildUserPrompt('habeas corpus', [mockCase]);
      expect(prompt).toContain('habeas corpus');
      expect(prompt).toContain('Decision No. 11000');
      expect(prompt).toContain('https://nkp.gov.np/full_detail/11000');
      expect(prompt).toContain('2079/01/13');
      expect(prompt).toContain('1 case(s) found');
      expect(prompt).toContain('This is the full case text');
      expect(prompt).toContain('ONLY the information below');
    });

    it('should include multiple cases with correct count', () => {
      const cases: GroupedCase[] = [
        {
          caseId: '11000',
          sourceUrl: 'https://nkp.gov.np/full_detail/11000',
          decisionDateBs: '2079/01/13',
          decisionDateAd: 'N/A',
          chunks: [],
          bestDistance: 0.1,
          fullText: 'Case 11000 text',
        },
        {
          caseId: '11050',
          sourceUrl: 'https://nkp.gov.np/full_detail/11050',
          decisionDateBs: '2079/03/01',
          decisionDateAd: 'N/A',
          chunks: [],
          bestDistance: 0.2,
          fullText: 'Case 11050 text',
        },
      ];

      const prompt = buildUserPrompt('property rights', cases);
      expect(prompt).toContain('2 case(s) found');
      expect(prompt).toContain('Case 1: Decision No. 11000');
      expect(prompt).toContain('Case 2: Decision No. 11050');
    });

    it('should include relevance score (cosine similarity)', () => {
      const mockCase: GroupedCase = {
        caseId: '11000',
        sourceUrl: 'https://nkp.gov.np/full_detail/11000',
        decisionDateBs: 'N/A',
        decisionDateAd: 'N/A',
        chunks: [],
        bestDistance: 0.15,
        fullText: 'text',
      };

      const prompt = buildUserPrompt('test', [mockCase]);
      // 1 - 0.15 = 0.85
      expect(prompt).toContain('0.850');
    });
  });

  describe('buildNoResultsResponse', () => {
    it('should include the original query', () => {
      const response = buildNoResultsResponse('land disputes');
      expect(response).toContain('land disputes');
    });

    it('should provide helpful suggestions', () => {
      const response = buildNoResultsResponse('test query');
      expect(response).toContain('different keywords');
      expect(response).toContain('broader terms');
    });

    it('should mention database size', () => {
      const response = buildNoResultsResponse('test');
      expect(response).toContain('411');
    });
  });
});
