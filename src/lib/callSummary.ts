import { GoogleGenAI, Type } from '@google/genai';

/**
 * AI notetaker — turns a call recording into a short, plain-English outcome
 * summary plus per-call coaching for the rep. Uses Gemini so transcription,
 * summarisation and coaching happen in a single request (cheapest option).
 * Never throws: returns null on any failure so the caller can mark the note as
 * failed and move on.
 */

const MODEL = process.env.GEMINI_SUMMARY_MODEL || 'gemini-3.5-flash-lite';

const PROMPT = `You are an AI notetaker and sales coach for a UK commercial solar sales team.
You are given a recording of a phone call between a sales rep and a customer. Transcribe the call, then produce (1) a detailed summary and (2) coaching for the rep.
Write the summary as plain text with these exact labels, each on its own line followed by its content:
Summary: 2-3 sentences on what the call was about and the overall outcome.
What was discussed: 3-5 short lines covering the key points, numbers, and questions raised by both the rep and the customer.
Customer response: Did the customer object, hesitate, or push back? State any objection clearly, in the customer's own words. If they were positive, say so.
Notable quotes: One or two short direct quotes of the most important thing the customer said. If none are clear, write "None".
Next step: What was actually agreed, or what happens next (e.g. send a quote, book a survey, follow up on a date, not interested).
Then write coaching for the rep on THIS call, as plain text under this exact label:
Coaching: 3-4 short lines of direct, constructive coaching for the rep on this call, covering what they could have done better and how they sounded (tone, energy, pace, clarity, rapport). Only cover things the rep controls. Be specific, practical and encouraging.
Rules:
- Base everything strictly on the recording. Never invent details.
- Plain English. No markdown symbols, no bullet characters, no timestamps.
- Refer to people only as "the rep" and "the customer".
- If the call is a voicemail, wrong number, or no meaningful conversation happened, reply for Summary exactly: "No conversation - voicemail or no answer." and for Coaching exactly: "No coaching - no conversation."`;

// Used to backfill coaching onto calls that already have an AI summary but no
// coaching (e.g. calls summarised before coaching existed). Text-only, so it
// works even after the Twilio recording has expired.
const COACHING_FROM_SUMMARY_PROMPT = `You are a sales coach for a UK commercial solar sales team.
You are given a written summary of a phone call between a rep and a customer (not the recording itself). Write short, direct coaching for the rep on this call.
Rules:
- 3-4 short lines in plain English under the exact label "Coaching:".
- Cover what the rep could have done better and how they likely sounded (tone, energy, pace, clarity, rapport). Only cover things the rep controls.
- Base everything strictly on the summary. Never invent details. Be specific, practical and encouraging.
- If the summary says no conversation happened (voicemail or no answer), reply exactly: "No coaching - no conversation."`;

// Rolls many per-call coaching notes into one scrollable rep-level feedback
// view for the Improvement Centre's Coach tab.
const REP_COACHING_PROMPT = `You are a supportive sales coach for a UK commercial solar sales team.
You are given the per-call coaching notes that an AI produced for ONE rep across many recent calls. Write a single, motivating coaching summary for that rep.
Write plain text with these exact labels, each on its own line followed by its content:
Strengths: what the rep is consistently doing well (2-3 lines).
Patterns to work on: the recurring weaknesses or habits that show up across multiple calls (2-3 lines).
How you sound: honest, kind feedback on tone, energy, pace and rapport (2-3 lines).
Focus for next week: 3 numbered, specific, actionable things to try on the next calls.
Rules:
- Base everything strictly on the coaching notes provided. Never invent details.
- Be encouraging and constructive, never harsh or personal.
- Plain English. No markdown symbols or bullet characters. Numbers are allowed for the focus list.`;

export interface CallSummaryResult {
  summary: string;
  coaching: string;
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
            coaching: {
              type: Type.STRING,
              description: 'Plain-text coaching for the rep on this call: what they could have done better and how they sounded. 3-4 short lines.',
            },
          },
          required: ['summary', 'coaching'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    const summary = typeof parsed?.summary === 'string' ? parsed.summary.trim() : '';
    if (!summary) return null;

    const coaching = typeof parsed?.coaching === 'string' ? parsed.coaching.trim() : '';

    return { summary, coaching };
  } catch (err) {
    console.error('summarizeCallRecording failed:', err);
    return null;
  }
}

/**
 * Derive coaching from an existing call summary (no audio needed). Used to
 * backfill coaching onto calls summarised before coaching existed, including
 * calls whose recording has since expired. Returns null on failure.
 */
export async function deriveCoachingFromSummary(summary: string): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  const text = (summary || '').trim();
  if (!apiKey || !text) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ text: `${COACHING_FROM_SUMMARY_PROMPT}\n\nCALL SUMMARY:\n${text}` }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            coaching: {
              type: Type.STRING,
              description: 'Plain-text coaching for the rep on this call, 3-4 short lines.',
            },
          },
          required: ['coaching'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    const coaching = typeof parsed?.coaching === 'string' ? parsed.coaching.trim() : '';
    return coaching || null;
  } catch (err) {
    console.error('deriveCoachingFromSummary failed:', err);
    return null;
  }
}

/**
 * Roll many per-call coaching notes into one rep-level coaching summary.
 * Returns null on failure or when there is nothing to summarise.
 */
export async function summarizeRepCoaching(perCallCoaching: string[]): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('summarizeRepCoaching: GEMINI_API_KEY is not set');
    return null;
  }

  const cleaned = perCallCoaching.map((c) => (c || '').trim()).filter(Boolean);
  if (cleaned.length === 0) return null;

  try {
    const joined = cleaned.map((c, i) => `Call ${i + 1} coaching:\n${c}`).join('\n\n');
    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ text: `${REP_COACHING_PROMPT}\n\nCOACHING NOTES:\n${joined}` }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Plain-text rep coaching summary with the labelled sections Strengths, Patterns to work on, How you sound, and Focus for next week.',
            },
          },
          required: ['summary'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    const summary = typeof parsed?.summary === 'string' ? parsed.summary.trim() : '';
    return summary || null;
  } catch (err) {
    console.error('summarizeRepCoaching failed:', err);
    return null;
  }
}
