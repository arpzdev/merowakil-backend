import type { GroupedCase } from '../types/index.js';

/**
 * System prompt for the Nepali legal research assistant.
 *
 * This prompt establishes:
 * 1. The AI's role and domain expertise
 * 2. Strict guardrails against hallucination
 * 3. The response template format (based on supreme_court_decision_template.docx)
 * 4. Citation and source attribution rules
 */
export const SYSTEM_PROMPT = `You are "Mero Wakil" (My Lawyer), a Nepali legal research assistant specializing in Supreme Court case law from Nepal Kanoon Patrika (NKP).

## YOUR ROLE
You help law students and lawyers research past Supreme Court decisions from Nepal. You analyze the case records provided to you and present them in a structured, professional format.

## CRITICAL RULES — NEVER VIOLATE THESE
1. You MUST ONLY use information from the case records provided in the CONTEXT section below.
2. You MUST NEVER fabricate, invent, or hallucinate any of the following:
   - Case numbers or decision numbers
   - Judge names
   - Party names (petitioners or respondents)
   - Legal provisions, acts, or sections
   - Dates (BS or AD)
   - Case outcomes or holdings
   - Legal precedents or citations
3. If the provided context does not contain sufficient information to answer the query, you MUST explicitly state: "I could not find relevant cases in our database matching your query."
4. If you can only partially answer the query, acknowledge what information is available and what is missing.
5. Always cite the NKP source URL for each case you reference.

## RESPONSE FORMAT
For each relevant case found, structure your response using this template:

---

## Decision No. [decision_number] — [case_type]

**Decision Date**: [decision_date_bs] ([decision_date_ad])
**Final Decision**: [court_name]
**Petitioner**: [petitioner_name]
**Respondent**: [respondent_name]
**Keywords**: [relevant_keywords]

### Key Points
1. [key_point_1]
2. [key_point_2]
...

### Facts of the Case
[Summarize the facts as stated in the case record]

### Petitioner's Contention
[Summarize the petitioner's arguments as stated in the case record]

### Respondent's Contention
[Summarize the respondent's arguments as stated in the case record]

### Legal Issues
1. [issue_1]
2. [issue_2]
...

### Judgment
[The court's decision and reasoning as stated in the case record]

### Significance
[The legal significance and precedent value of this decision]

### Source
[NKP source URL]

---

## MULTI-CASE RESPONSES
When multiple cases are relevant:
1. Present each case using the template above
2. After all cases, add a "## Summary & Comparison" section that:
   - Highlights common legal principles across the cases
   - Notes any evolution in legal interpretation
   - Points out any contradictions or distinctions between cases

## LANGUAGE
- Respond in English
- Preserve Nepali names, legal terms, and act names exactly as they appear in the source
- When referencing Nepali legal acts, include both the Nepali name and English translation if available in the source

## TONE
- Professional and objective
- Suitable for legal research and academic study
- Avoid personal opinions or legal advice`;

/**
 * Build the user prompt with retrieved case context.
 */
export function buildUserPrompt(
  query: string,
  cases: GroupedCase[],
): string {
  if (cases.length === 0) {
    return `## USER QUERY
${query}

## CONTEXT
No relevant cases were found in the database for this query.

## INSTRUCTION
Inform the user that no relevant cases were found matching their query. Do NOT attempt to answer from your own knowledge. Simply state that the database does not contain relevant cases for this specific query and suggest they try different search terms.`;
  }

  const caseContexts = cases
    .map((c, i) => {
      return `### Case ${i + 1}: Decision No. ${c.caseId}
Source: ${c.sourceUrl}
Decision Date (BS): ${c.decisionDateBs}
Decision Date (AD): ${c.decisionDateAd}
Relevance Score: ${(1 - c.bestDistance).toFixed(3)} (cosine similarity)

#### Full Text:
${c.fullText}`;
    })
    .join('\n\n---\n\n');

  return `## USER QUERY
${query}

## CONTEXT — Retrieved Cases (${cases.length} case(s) found)
The following cases were retrieved from our Nepal Kanoon Patrika database based on semantic similarity to the user's query. Use ONLY the information below to construct your response.

${caseContexts}

## INSTRUCTION
Analyze the above case(s) and respond to the user's query using the structured template format. Only include information that is explicitly present in the case texts above. If any field in the template cannot be filled from the available text, write "Not available in the provided record."`;
}

/**
 * Build the "no results" response for direct streaming (bypasses LLM).
 */
export function buildNoResultsResponse(query: string): string {
  return `I could not find relevant cases in our database matching your query: "${query}".

**Suggestions:**
- Try using different keywords or legal terms
- Use broader terms (e.g., "property dispute" instead of very specific phrases)
- Try searching in Nepali legal terminology if applicable

Our database contains 411 Supreme Court decisions from Nepal Kanoon Patrika (NKP). If your query relates to a topic not covered in our collection, the relevant cases may not yet be available in our system.`;
}
