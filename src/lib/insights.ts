import { GoogleGenAI, Type } from '@google/genai';

/**
 * Granularity extraction — turns an AI call summary into structured, comparable
 * insights: the things the customer said/wanted/objected to, plus whether the
 * lead was receptive and whether a next step was agreed.
 *
 * Topics are emitted as canonical, reusable labels so similar points collapse
 * into one bubble in the stats view (e.g. "too expensive" -> "Price too high").
 *
 * Never throws: returns null on failure so the caller can mark the note failed.
 */

const MODEL = process.env.GEMINI_SUMMARY_MODEL || 'gemini-3.5-flash-lite';

const PROMPT = `You analyse AI-generated summaries of sales calls from a UK solar sales team (both commercial and residential leads).
You are given ONE AI summary of a sales call: a factual, machine-written record of what was discussed.

Your job is to surface the ACTUAL ISSUES the customer is facing - the real, underlying reasons - not the surface outcome of the call.

For every notable thing the customer said, wanted, asked, or objected to, produce a topic with:
- topic: a short canonical label of 2-4 words, chosen from the CONTROLLED VOCABULARY below wherever it fits, so the same issue always gets the exact same label.
- category: one of Price, Timing, Authority, Trust, Competition, Financing, Technical, Interest, Logistics, Other.
- raw_phrase: the short quote or wording from the summary this came from (max 15 words).
- sentiment: positive, neutral, or negative for that topic.
- is_objection: true if it is a reason the customer is hesitant or pushing back.

CRITICAL - extract the ROOT CAUSE, never just the disposition:
- When a customer declines or says they are "not interested", find the reason they give and emit THAT as the topic.
  Example: "not interested ... it's too expensive" -> emit "Cost too high". Do NOT also emit "Not interested".
- Only use "Not interested - no reason given" when the summary records no reason at all.
- Always prefer the most specific, actionable issue: "Cost too high" beats "Not interested"; "Already has solar" beats "Not interested".

CRITICAL - only extract when there was a real conversation:
- If the summary shows no real conversation (voicemail, no answer, automated message, wrong number, call ended before the customer spoke), return ZERO topics and set both flags false. Never use "Not interested - no reason given" for a call that did not connect.
- When the customer DID speak, infer the reason from what they said even if it is brief or indirect:
  - "works from home" / "no business premises" / "only has an office" -> "No business premises"
  - "no need for solar" / "already energy efficient" -> "Already energy efficient"
  - "not looking right now" / "keep my number in case" -> "Wants to wait"
  - "take me off your list" / "stop calling me" -> "Distrust of sales calls"
- Reserve "Not interested - no reason given" for calls where the customer stayed on the line, clearly declined, and gave no reason at all.

CONTROLLED VOCABULARY (reuse these exact labels; only invent a new short label if none fits):
Price: Cost too high, Budget constraints, Wants cheaper options
Timing: Bad timing, Wants to wait, Life event pending
Competition: Already has solar, Using another installer, Existing contract
Trust: Distrust of sales calls, Bad past experience, Worried about company
Authority: Not the decision maker, Needs spouse approval, Needs landlord approval
Financing: Wants finance, No finance available, Wants grant or subsidy
Technical: Roof unsuitable, Roof condition, Shading or obstruction, Electrical concerns, Already energy efficient
Logistics: Rented property, No business premises, Wrong location, Planning or listed building, Property move
Interest: Interested in solar, Wants a quote, Requested survey, Callback requested, Comparing options
Other: General enquiry, Not interested - no reason given

Also decide for the whole note:
- is_receptive: true if the customer showed genuine interest or openness.
- has_next_step: true if a concrete next action was agreed (send quote, book survey, call back on a date, etc).

Rules:
- Do not create topics for greetings, filler, or call admin (e.g. "reminder set", "uploaded a file", "call connected").
- Never emit two topics that are duplicates or near-duplicates of the same issue in one note.
- If there is no meaningful customer content, return zero topics and set both flags false.
- Never invent details that are not in the summary.`;

const SCHEMA = {
  type: Type.OBJECT,
  properties: {
    is_receptive: { type: Type.BOOLEAN, description: 'True if the customer showed genuine interest or openness.' },
    has_next_step: { type: Type.BOOLEAN, description: 'True if a concrete next step was agreed.' },
    topics: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          topic: { type: Type.STRING, description: 'Short canonical label, 2-4 words, consistent across similar points.' },
          category: { type: Type.STRING, description: 'One of: Price, Timing, Authority, Trust, Competition, Financing, Technical, Interest, Logistics, Other.' },
          raw_phrase: { type: Type.STRING, description: 'The short phrase from the note this topic was based on.' },
          sentiment: { type: Type.STRING, description: 'positive, neutral, or negative.' },
          is_objection: { type: Type.BOOLEAN, description: 'True if this is a hesitation or push-back from the customer.' },
        },
        required: ['topic', 'category', 'raw_phrase', 'sentiment', 'is_objection'],
      },
    },
  },
  required: ['is_receptive', 'has_next_step', 'topics'],
};

export interface InsightTopic {
  topic: string;
  category: string;
  raw_phrase: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  is_objection: boolean;
}

export interface NoteInsights {
  is_receptive: boolean;
  has_next_step: boolean;
  topics: InsightTopic[];
}

const SENTIMENTS: Array<InsightTopic['sentiment']> = ['positive', 'neutral', 'negative'];

function normalise(parsed: any): NoteInsights {
  const rawTopics = Array.isArray(parsed?.topics) ? parsed.topics : [];
  const topics: InsightTopic[] = [];

  for (const t of rawTopics) {
    const label = typeof t?.topic === 'string' ? t.topic.trim() : '';
    if (!label) continue;
    const sentiment = SENTIMENTS.includes(t?.sentiment) ? (t.sentiment as InsightTopic['sentiment']) : 'neutral';
    topics.push({
      topic: label,
      category: typeof t?.category === 'string' && t.category.trim() ? t.category.trim() : 'Other',
      raw_phrase: typeof t?.raw_phrase === 'string' ? t.raw_phrase.trim() : '',
      sentiment,
      is_objection: t?.is_objection === true,
    });
  }

  return {
    is_receptive: parsed?.is_receptive === true,
    has_next_step: parsed?.has_next_step === true,
    topics,
  };
}

export async function extractNoteInsights(text: string): Promise<NoteInsights | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('extractNoteInsights: GEMINI_API_KEY is not set');
    return null;
  }

  const trimmed = (text || '').trim();
  if (!trimmed) {
    return { is_receptive: false, has_next_step: false, topics: [] };
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ text: PROMPT }, { text: trimmed }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: SCHEMA,
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    return normalise(parsed);
  } catch (err) {
    console.error('extractNoteInsights failed:', err);
    return null;
  }
}
