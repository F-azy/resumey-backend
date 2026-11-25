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

// A resume is one page by default (two if the user chose so). If it runs over, the layout is tightened
// step by step; if it still does not fit, the PDF is returned with fits = false so the user can be told.
// watermark: true for resumes that have not been unlocked
export async function compileResume(data, templateConfig, { watermark = false } = {}) {
  const limit = data.pages === 2 ? 2 : 1;
  let result;
  for (let level = 0; level <= MAX_FIT_LEVEL; level += 1) {
    const pdf = await attempt(data, templateConfig, watermark, level);
    const pages = await countPages(pdf);
    result = { pdf, pages, fits: pages == null || pages <= limit, level };
    if (result.fits) break;
  }
  return result;
}