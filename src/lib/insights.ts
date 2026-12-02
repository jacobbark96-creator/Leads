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
Extract the following strictly from the text. Never invent anything.

For every notable thing the customer said, wanted, asked, or objected to, produce a topic with:
- topic: a short canonical label of 2-4 words, written the same way every time so similar points share one label (always "Price too high", never "too expensive" / "can't afford").
- category: one of Price, Timing, Authority, Trust, Competition, Financing, Technical, Interest, Logistics, Other.
- raw_phrase: the short quote or wording from the note this came from (max 15 words).
- sentiment: positive, neutral, or negative for that topic.
- is_objection: true if it is a reason the customer is hesitant or pushing back.

Also decide for the whole note:
- is_receptive: true if the customer showed genuine interest or openness.
- has_next_step: true if a concrete next action was agreed (send quote, book survey, call back on a date, etc).

Rules:
- Do not create topics for greetings, filler, or call admin (e.g. "reminder set", "uploaded a file", "call connected").
- If there is no meaningful customer content, return zero topics and set both flags false.
- Keep labels short and reusable.`;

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
