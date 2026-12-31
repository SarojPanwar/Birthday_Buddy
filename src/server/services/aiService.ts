import { GoogleGenAI } from '@google/genai';
import type { GeneratedWish, WishLanguage, WishTone } from '../../shared/types.ts';

let geminiClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI | null {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return geminiClient;
}

export function isAiConfigured(): boolean {
  return getClient() !== null;
}

export async function generateBirthdayWishes(params: {
  personName: string;
  relationship: string;
  tone: WishTone;
  language: WishLanguage;
  notes?: string;
  turningAge?: number | null;
}): Promise<GeneratedWish[]> {
  const ai = getClient();
  if (!ai) {
    throw new Error(
      'AI wish generation is currently unavailable because no Gemini API key is configured on the server.',
    );
  }

  const toneInstructions: Record<WishTone, string> = {
    emotional: 'warm, heartfelt, sincere, and deeply appreciative without sounding cliché',
    funny: 'lighthearted, witty, playful, and genuinely funny while remaining kind',
    formal: 'polished, respectful, gracious, and well-suited for a professional or esteemed connection',
    short: 'concise (1 to 2 crisp sentences), memorable, and easy to send in a text or push note',
  };

  const langRule =
    params.language === 'Hindi'
      ? 'Write EVERY title and message naturally in Hindi (Devanagari script), culturally warm and idiomatic—not awkward literal translation.'
      : 'Write EVERY title and message in natural, crisp English.';

  const contextLines = [
    `Recipient name: ${params.personName.trim()}`,
    `Relationship: ${params.relationship.trim()}`,
    `Desired tone: ${params.tone} (${toneInstructions[params.tone]})`,
    `Language: ${params.language}`,
  ];
  if (params.turningAge && params.turningAge > 0) {
    contextLines.push(`Milestone age they are turning: ${params.turningAge}`);
  }
  if (params.notes?.trim()) {
    contextLines.push(`Personal detail/memory to weave in subtly: ${params.notes.trim().slice(0, 300)}`);
  }

  let rawJson: string | undefined;
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: [
        'You are an eloquent personal greeting card writer for Birthday Buddy.',
        'Generate exactly 3 distinct, thoughtful birthday wish options tailored to the recipient.',
        langRule,
        'Avoid excessive emojis (0 or 1 subtle emoji max). Do not include placeholders like [Your Name].',
      ].join(' '),
      input: contextLines.join('\n'),
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            wishes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string', description: 'Short 2-5 word label for the wish style.' },
                  message: { type: 'string', description: 'The complete birthday wish ready to copy and send.' },
                },
                required: ['title', 'message'],
              },
            },
          },
          required: ['wishes'],
        },
      },
    });
    rawJson = interaction.output_text?.trim();
  } catch (err) {
    console.error('Gemini interaction error:', err);
    throw new Error('Unable to generate birthday wishes right now. Please try again shortly.');
  }

  if (!rawJson) {
    throw new Error('Unable to generate birthday wishes right now. Please try again shortly.');
  }

  try {
    const parsed = JSON.parse(rawJson) as { wishes?: GeneratedWish[] };
    if (!Array.isArray(parsed.wishes) || parsed.wishes.length === 0) {
      throw new Error('Invalid wish structure');
    }

    return parsed.wishes.slice(0, 4).map((w) => ({
      title: String(w.title || 'Birthday Wish').trim(),
      message: String(w.message || '').trim(),
    }));
  } catch (err) {
    console.error('Gemini response parse error:', err);
    throw new Error('Unable to generate birthday wishes right now. Please try again shortly.');
  }
}
