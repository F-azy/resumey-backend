import * as Resume from '../models/resume.model.js';
import * as Template from '../models/template.model.js';
import { extractResume, refineResume, editResume } from '../services/groq.service.js';
import { extractText } from '../services/fileText.service.js';
import { compileResume } from '../services/latex.service.js';
import { normalizeResume } from '../utils/resumeSchema.js';
import { httpError } from '../utils/httpError.js';
import { normalizeConfig } from '../utils/templateConfig.js';
import * as Purchase from '../models/purchase.model.js';
import { FREE_PREVIEW_LIMIT, AI_EDITS_PER_RESUME } from '../config/plans.js';

export async function parse(req, res, next) {
  try {
    if (!req.file) throw httpError(400, 'file is required');
    const text = await extractText(req.file);
    if (text.trim().length < 30) throw httpError(422, 'No text found in this file. Scanned PDFs are not supported.');
    res.json({ data: await extractResume(text) });
  } catch (err) {
    next(err);
  }
}

export async function generate(req, res, next) {
  try {
    const { data, jobDescription, templateId, title, useAi = true } = req.body;
    if (!data) throw httpError(400, 'data is required');

    const [locked, credits] = await Promise.all([Resume.countLocked(req.user.id), Purchase.credits(req.user.id)]);
    if (locked >= FREE_PREVIEW_LIMIT && credits.remaining === 0) {
      throw httpError(402, 'You have reached the limit of preview resumes. Unlock one to create more.');
    }

    let resumeData = normalizeResume(data);
    if (!resumeData.personal.fullName) throw httpError(400, 'Full name is required');

    const template = (templateId && (await Template.findById(templateId))) || (await Template.findFirst());
    if (useAi) resumeData = await refineResume(resumeData, jobDescription, normalizeConfig(template?.config).sections);

    const resume = await Resume.create({
      userId: req.user.id,
      templateId: template?.id,
      title: title?.trim() || `${resumeData.personal.fullName} - Resume`,
      data: resumeData,
      jobDescription,
    });
    res.status(201).json({ resume });
  } catch (err) {
    next(err);
  }
}

export async function list(req, res, next) {
  try {
    res.json({ resumes: await Resume.findAllByUser(req.user.id) });
  } catch (err) {
    next(err);
  }
}

export async function getOne(req, res, next) {
  try {
    const resume = await Resume.findById(req.params.id, req.user.id);
    if (!resume) throw httpError(404, 'Resume not found');
    if (resume.data) resume.data = normalizeResume(resume.data); // older resumes may miss newer fields
    resume.unlocked = Boolean(resume.unlocked_at);
    resume.ai_edits_left = Math.max(0, AI_EDITS_PER_RESUME - (resume.ai_edits_used || 0));
    res.json({ resume });
  } catch (err) {
    next(err);
  }
}

export async function update(req, res, next) {
  try {
    const { title, data } = req.body;
    const resume = await Resume.update({
      id: req.params.id,
      userId: req.user.id,
      title,
      data: data ? normalizeResume(data) : null,
    });
    if (!resume) throw httpError(404, 'Resume not found');
    res.json({ resume });
  } catch (err) {
    next(err);
  }
}

// Saves any edits that are sent, then returns the PDF
export async function pdf(req, res, next) {
  try {
    const { title, data } = req.body;
    const id = req.params.id;
    if (data && !(await Resume.update({ id, userId: req.user.id, title, data: normalizeResume(data) }))) {
      throw httpError(404, 'Resume not found');
    }
    const resume = await Resume.findById(id, req.user.id);
    if (!resume) throw httpError(404, 'Resume not found');
    if (!resume.data) throw httpError(400, 'This resume has no editable content');
    // The clean PDF is only ever produced for unlocked resumes; everything else is watermarked
    const watermark = !resume.unlocked_at;
    const result = await compileResume(normalizeResume(resume.data), resume.template_config, { watermark });
    res.set({ 'X-Resume-Pages': String(result.pages ?? ''), 'X-Resume-Fit': result.fits ? 'ok' : 'overflow' });
    res.type('application/pdf').send(result.pdf);
  } catch (err) {
    next(err);
  }
}

export async function remove(req, res, next) {
  try {
    if (!(await Resume.remove(req.params.id, req.user.id))) throw httpError(404, 'Resume not found');
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

// Uses one credit from a plan the user already bought
export async function unlock(req, res, next) {
  try {
    const resume = await Resume.findById(req.params.id, req.user.id);
    if (!resume) throw httpError(404, 'Resume not found');
    if (!resume.unlocked_at && !(await Purchase.unlockResume(req.user.id, resume.id))) {
      throw httpError(402, 'Choose a plan to unlock this resume');
    }
    res.json({ unlocked: true, credits: await Purchase.credits(req.user.id) });
  } catch (err) {
    next(err);
  }
}

// Edit with AI: a plan feature, so only unlocked resumes. The result is returned, not saved: the editor applies it and can undo it.
export async function aiEdit(req, res, next) {
  try {
    const instruction = String(req.body.instruction || '').trim();
    if (!instruction) throw httpError(400, 'Tell the AI what to change');
    if (instruction.length > 600) throw httpError(400, 'Keep the instruction under 600 characters');

    const resume = await Resume.findById(req.params.id, req.user.id);
    if (!resume) throw httpError(404, 'Resume not found');
    if (!resume.unlocked_at) throw httpError(402, 'Edit with AI is included once this resume is unlocked');
    if (!resume.data) throw httpError(400, 'This resume has no editable content');
    if ((resume.ai_edits_used || 0) >= AI_EDITS_PER_RESUME) {
      throw httpError(429, `You have used all ${AI_EDITS_PER_RESUME} AI edits for this resume`);
    }

    // The editor sends its current (possibly unsaved) content so the AI edits what the user sees
    const current = normalizeResume(req.body.data || resume.data);
    const { data, summary } = await editResume(current, instruction, normalizeConfig(resume.template_config).sections);

    const used = await Resume.addAiEdit(resume.id, req.user.id); // only counted when the edit succeeded
    res.json({ data, summary, remaining: Math.max(0, AI_EDITS_PER_RESUME - used) });
  } catch (err) {
    next(err);
  }
}