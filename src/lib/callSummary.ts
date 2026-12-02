import { GoogleGenAI, Type } from '@google/genai';

/**
 * AI notetaker — turns a call recording into a short, plain-English outcome
 * summary. Uses Gemini so transcription and summarisation happen in a single
 * request (cheapest option). Never throws: returns null on any failure so the
 * caller can mark the note as failed and move on.
 */

const MODEL = process.env.GEMINI_SUMMARY_MODEL || 'gemini-3.5-flash-lite';

const PROMPT = `You are an AI notetaker for a UK commercial solar sales team.
You are given a recording of a phone call between a sales rep and a customer. Transcribe and summarise the call in detail.
Write the summary as plain text with these exact labels, each on its own line followed by its content:
Summary: 2-3 sentences on what the call was about and the overall outcome.
What was discussed: 3-5 short lines covering the key points, numbers, and questions raised by both the rep and the customer.
Customer response: Did the customer object, hesitate, or push back? State any objection clearly, in the customer's own words. If they were positive, say so.
Notable quotes: One or two short direct quotes of the most important thing the customer said. If none are clear, write "None".
Next step: What was actually agreed, or what happens next (e.g. send a quote, book a survey, follow up on a date, not interested).
Rules:
- Base everything strictly on the recording. Never invent details.
- Plain English. No markdown symbols, no bullet characters, no timestamps.
- Refer to people only as "the rep" and "the customer".
- If the call is a voicemail, wrong number, or no meaningful conversation happened, reply exactly: "No conversation - voicemail or no answer."`;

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
              description: 'Detailed plain-text summary of the call, using the labelled sections Summary, What was discussed, Customer response, Notable quotes, and Next step.',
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
