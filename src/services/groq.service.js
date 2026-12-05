import { env } from '../config/env.js';
import { httpError } from '../utils/httpError.js';
import { RESUME_SHAPE, normalizeResume } from '../utils/resumeSchema.js';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

// Keys come from GROQ_API_KEY_1, _2 and _3 (separate Groq accounts). The older GROQ_API_KEY still works as the first key.
function apiKeys() {
  const all = [env.groqApiKey, process.env.GROQ_API_KEY_1, process.env.GROQ_API_KEY_2, process.env.GROQ_API_KEY_3];
  return [...new Set(all.map((k) => (k || '').trim()).filter(Boolean))];
}

// A key that hit its limit is parked until Groq says it is free again (retry-after), so later requests skip it.
const coolingUntil = new Map(); // key -> timestamp in ms
const park = (key, seconds) => coolingUntil.set(key, Date.now() + seconds * 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = (key) => `...${key.slice(-4)}`; // never log a full key

// Thrown when every key is at its limit. The frontend shows the "book your resume" pop-up for code AI_BUSY.
export const busyError = (waitSec) =>
  Object.assign(httpError(503, 'Our AI service is at capacity right now. Please try again later.'), { code: 'AI_BUSY', retryAfterSec: waitSec });

async function chat(system, user, opts = {}) {
  const keys = apiKeys();
  if (!keys.length) throw httpError(500, 'GROQ_API_KEY is missing on the server');

  const body = JSON.stringify({
    model: env.groqModel,
    temperature: 0.1,
    max_completion_tokens: opts.maxTokens || Number(process.env.GROQ_MAX_OUTPUT_TOKENS) || 8000,
    // gpt-oss models think before answering; medium gives better resumes than low
    ...(String(env.groqModel).includes('gpt-oss') ? { reasoning_effort: opts.effort || process.env.GROQ_REASONING_EFFORT || 'medium' } : {}),
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  });

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let soonest = Infinity;
    for (const key of keys) {
      const until = coolingUntil.get(key) || 0;
      if (until > Date.now()) { soonest = Math.min(soonest, until); continue; }

      let res;
      try {
        res = await fetch(GROQ_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
          body,
          signal: AbortSignal.timeout(90000),
        });
      } catch {
        lastError = httpError(502, 'Could not reach the AI service. Please try again.');
        continue; // network problem: try the next key
      }
      const data = await res.json().catch(() => ({}));

      if (res.ok) return data.choices?.[0]?.message?.content || '';

      if (res.status === 429) {
        const wait = Number(res.headers.get('retry-after'));
        const seconds = Number.isFinite(wait) && wait > 0 ? Math.ceil(wait) : 60;
        park(key, seconds);
        soonest = Math.min(soonest, Date.now() + seconds * 1000);
        console.warn(`Groq key ${tag(key)} is rate limited for ${seconds}s, trying the next key`);
        continue;
      }
      if (res.status === 401 || res.status === 403) {
        park(key, 3600);
        soonest = Math.min(soonest, Date.now() + 3600 * 1000);
        lastError = httpError(500, 'The AI service is not configured correctly.');
        console.error(`Groq key ${tag(key)} was rejected (${res.status})`);
        continue;
      }
      if (res.status === 413) {
        // The request itself is too big for the plan; another key will not help
        throw httpError(413, 'This resume is too long for the AI to process. Try a shorter file.');
      }
      if (res.status >= 500) {
        lastError = httpError(502, 'The AI service had a problem. Please try again.');
        continue;
      }
      throw httpError(res.status, data?.error?.message || 'Groq request failed');
    }

    if (soonest === Infinity) throw lastError || httpError(502, 'The AI service is unavailable.');
    const waitMs = soonest - Date.now();
    // A short per-minute limit clears in seconds: wait once instead of turning users away
    if (attempt === 0 && waitMs <= 15000) { await sleep(Math.max(waitMs, 0) + 250); continue; }
    throw busyError(Math.max(1, Math.ceil(waitMs / 1000)));
  }
  throw lastError || busyError(60);
}

// Tiny request used by the waitlist check. False while every key is parked or limited, so it costs nothing then.
export async function aiAvailable() {
  try {
    await chat('Reply with the word OK.', 'OK', { maxTokens: 50, effort: 'low' });
    return true;
  } catch {
    return false;
  }
}

function parseJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  try {
    if (start < 0 || end <= start) throw new Error('no json');
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw httpError(502, 'The AI response could not be read. Please try again.');
  }
}

export async function extractResume(text) {
  const system = `You extract resume data into JSON. Return ONLY one JSON object with exactly this shape:
${RESUME_SHAPE}
Rules: use only information present in the resume; never invent anything; use "" or [] when something is missing;
keep dates and links exactly as written; put any other section that does not fit the fields above into customSections; "score" is a grade such as "CGPA: 8.07"; "bullets" are short strings.`;
  const raw = await chat(system, text.slice(0, 15000));
  return normalizeResume(parseJson(raw));
}

const LIST_KEYS = ['education', 'skills', 'projects', 'experience', 'certifications', 'leadership', 'achievements'];

export async function refineResume(data, jobDescription, sections = []) {
  const system = `You improve resume content. You receive resume JSON and return the SAME JSON shape:
${RESUME_SHAPE}
Rules:
- Never invent facts, employers, dates, numbers, links or skills that are not in the input.
- Keep every entry, name, date, email, phone and link unchanged.
- Rewrite bullets to be concise and action-oriented, and fix grammar. Keep every entry and every bullet: tighten the wording but never delete content to save space. The resume may run to two pages.
- If a job description is given, put the most relevant skills first and make the headline fit the role, staying truthful.
- This resume template uses these sections: ${sections.join(', ') || 'all'}. Only the content of those sections matters.
- If "summary" is one of the sections and it is empty, write 2 or 3 sentences using only facts present in the resume.
- Return ONLY the JSON object.`;
  const input = JSON.stringify({ ...data, personal: { ...data.personal, photoUrl: undefined } });
  const user = `RESUME JSON:\n${input}\n\nJOB DESCRIPTION:\n${jobDescription?.trim() || 'None'}`;

  const refined = normalizeResume(parseJson(await chat(system, user)));

  // Safety net: never lose content or contact details because of the AI step.
  refined.personal = { ...data.personal, headline: refined.personal.headline || data.personal.headline };
  refined.additional = data.additional;
  refined.summary = refined.summary || data.summary;
  refined.pageMode = data.pageMode;
  if (!refined.customSections.length) refined.customSections = data.customSections;
  for (const key of LIST_KEYS) {
    if (!refined[key].length && data[key].length) refined[key] = data[key];
  }
  return refined;
}