import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { httpError } from '../utils/httpError.js';
import { renderResume, MAX_FIT_LEVEL } from '../utils/latexRenderer.js';

async function build(latex, extraResources = []) {
  const res = await fetch('https://latex.ytotech.com/builds/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ compiler: 'pdflatex', resources: [{ main: true, content: latex }, ...extraResources] }),
  });
  if (!res.ok) throw httpError(400, (await res.text()).slice(-1200));
  return Buffer.from(await res.arrayBuffer());
}

// Cloudinary delivers the image as a JPG, which pdflatex can embed.
const asJpg = (u) => u.replace('/upload/', '/upload/f_jpg/');

async function attempt(data, templateConfig, watermark, level) {
  const photoUrl = data.personal.photoUrl;
  if (photoUrl) {
    try {
      return await build(renderResume(data, templateConfig, { photo: true, watermark, level }), [{ path: 'photo.jpg', url: asJpg(photoUrl) }]);
    } catch {
      // The photo could not be embedded; fall back to the resume without it.
    }
  }
  return build(renderResume(data, templateConfig, { photo: false, watermark, level }));
}

async function countPages(pdf) {
  try {
    return (await pdfParse(pdf)).numpages;
  } catch {
    return null;
  }
}

// Page modes (data.pageMode):
//   auto (default): one page if it fits, otherwise a normal-size two-page resume
//   one: always try to fit one page, tightening the layout if needed
//   two: up to two pages
// The result says how many pages the PDF has and whether it respects the chosen limit.
// watermark: true for resumes that have not been unlocked
export async function compileResume(data, templateConfig, { watermark = false } = {}) {
  const mode = data.pageMode || 'auto';
  const tries = {};
  const run = async (level) => {
    if (!tries[level]) {
      const pdf = await attempt(data, templateConfig, watermark, level);
      tries[level] = { pdf, pages: await countPages(pdf), level };
    }
    return tries[level];
  };
  const within = (r, limit) => r.pages == null || r.pages <= limit;
  const ok = (r) => ({ ...r, fits: true });

  const normal = await run(0);
  if (within(normal, 1) || (mode === 'two' && within(normal, 2))) return ok(normal);

  // Try to squeeze onto one page (auto only tightens one step, so the text stays readable)
  if (mode !== 'two') {
    for (let level = 1; level <= (mode === 'one' ? MAX_FIT_LEVEL : 1); level += 1) {
      const r = await run(level);
      if (within(r, 1)) return ok(r);
    }
    if (mode === 'one') return { ...normal, fits: false }; // cannot fit: show it readable, and say so
    if (within(normal, 2)) return ok(normal); // auto: long content becomes a normal-size two-page resume
  }

  // Up to two pages: tighten only if the normal layout runs past page two
  let last = normal;
  for (let level = 1; level <= MAX_FIT_LEVEL; level += 1) {
    last = await run(level);
    if (within(last, 2)) return ok(last);
  }
  return { ...last, fits: false };
}