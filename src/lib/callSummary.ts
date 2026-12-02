import { GoogleGenAI, Type } from '@google/genai';

/**
 * AI notetaker — turns a call recording into a short, plain-English outcome
 * summary. Uses Gemini so transcription and summarisation happen in a single
 * request (cheapest option). Never throws: returns null on any failure so the
 * caller can mark the note as failed and move on.
 */

const MODEL = process.env.GEMINI_SUMMARY_MODEL || 'gemini-3.5-flash-lite';

const PROMPT = `You are an AI notetaker for a UK sales team.
Listen to this phone call between a sales rep and a customer and write a short summary of the OUTCOME.
Rules:
- 1 to 2 sentences, maximum ~40 words.
- Cover: what the customer wanted, any objection raised, and the agreed next step.
- Plain English. No markdown, no bullet points, no quotes, no timestamps, no "the agent said".
- If the call is a voicemail or no meaningful conversation happened, reply exactly: "No conversation - voicemail or no answer."`;

export interface CallSummaryResult {
  summary: string;
}

// Base64-encode bytes without relying on Node's Buffer, which is not guaranteed
// in the edge/Workers runtime.
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function summarizeCallRecording(recordingUrl: string): Promise<CallSummaryResult | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('summarizeCallRecording: GEMINI_API_KEY is not set');
    return null;
  }

  try {
    // Twilio recording media lives behind HTTP Basic auth (account SID + token).
    // Without this the fetch 401s and the note is marked failed.
    const headers: Record<string, string> = {};
    if (recordingUrl.includes('api.twilio.com')) {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const token = process.env.TWILIO_AUTH_TOKEN;
      if (sid && token) {
        headers.Authorization = 'Basic ' + btoa(`${sid}:${token}`);
      }
    }

    const audioRes = await fetch(recordingUrl, { headers });
    if (!audioRes.ok) {
      console.warn('summarizeCallRecording: could not fetch recording', recordingUrl, audioRes.status);
      return null;
    }

    const arrayBuffer = await audioRes.arrayBuffer();
    const base64Audio = bytesToBase64(new Uint8Array(arrayBuffer));
    const mimeType = audioRes.headers.get('content-type')?.split(';')[0] || 'audio/mpeg';

    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [
        { text: PROMPT },
        { inlineData: { data: base64Audio, mimeType } },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Short 1-2 sentence plain-English summary of the call outcome.',
            },
          },
          required: ['summary'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    const summary = typeof parsed?.summary === 'string' ? parsed.summary.trim() : '';
    if (!summary) return null;

    return { summary };
  } catch (err) {
    console.error('summarizeCallRecording failed:', err);
    return null;
  }
}
