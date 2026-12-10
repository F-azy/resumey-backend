import crypto from 'node:crypto';
import cloudinary from '../config/cloudinary.js';
import { env } from '../config/env.js';
import * as User from '../models/user.model.js';
import * as Otp from '../models/otp.model.js';
import { httpError } from '../utils/httpError.js';
import { sendEmail, emailConfigured, verificationEmail } from '../services/email.service.js';

const AVATAR_FOLDER = 'resumey/avatars'; // account pictures live apart from the photos used inside resumes
const OTP_MINUTES = 10;
const RESEND_SECONDS = 30;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_HOUR = 5;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const toProfile = (u) => ({ id: u.id, name: u.name, email: u.email, avatarUrl: u.avatar_url || null });
const normalizeEmail = (v) => String(v || '').trim().toLowerCase();
const devMode = () => process.env.OTP_DEV_MODE === 'true';

async function profileOrThrow(id) {
  const user = await User.findProfile(id);
  if (!user) throw httpError(404, 'User not found');
  return user;
}

export async function getProfile(req, res, next) {
  try {
    res.json({ profile: toProfile(await profileOrThrow(req.user.id)) });
  } catch (err) {
    next(err);
  }
}

export async function updateName(req, res, next) {
  try {
    const name = String(req.body.name || '').trim().replace(/\s+/g, ' ');
    if (!name) throw httpError(400, 'Please enter your name.');
    if (name.length > 80) throw httpError(400, 'Keep your name under 80 characters.');
    const user = await User.updateName(req.user.id, name);
    if (!user) throw httpError(404, 'User not found');
    res.json({ profile: toProfile(user) });
  } catch (err) {
    next(err);
  }
}

/* ---------- profile picture (stored on Cloudinary) ---------- */

const uploadToCloudinary = (buffer) =>
  new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        { folder: AVATAR_FOLDER, resource_type: 'image', transformation: [{ width: 800, height: 800, crop: 'limit' }] },
        (err, result) => (err ? reject(err) : resolve(result))
      )
      .end(buffer);
  });

// Only ever deletes pictures inside the avatar folder, so a resume photo can never be removed from here.
// Returns true when the picture is gone (deleted now, or it was already missing).
async function destroyAvatar(publicId) {
  if (!publicId) return true;
  if (!publicId.startsWith(`${AVATAR_FOLDER}/`)) return true;
  const r = await cloudinary.uploader.destroy(publicId, { resource_type: 'image', invalidate: true });
  return r.result === 'ok' || r.result === 'not found';
}

export async function uploadAvatar(req, res, next) {
  try {
    if (!req.file) throw httpError(400, 'Choose an image to upload.');
    const before = await User.getAvatarRef(req.user.id);

    let uploaded;
    try {
      uploaded = await uploadToCloudinary(req.file.buffer);
    } catch (e) {
      console.error('Cloudinary upload failed:', e.message);
      throw httpError(502, 'The image could not be uploaded. Please try again.');
    }

    let user;
    try {
      user = await User.setAvatar(req.user.id, { url: uploaded.secure_url, publicId: uploaded.public_id });
    } catch (e) {
      await destroyAvatar(uploaded.public_id).catch(() => {}); // do not leave an unused picture behind
      throw e;
    }

    // The new picture is saved, so the old one can go. A failure here is logged, not shown.
    if (before?.avatar_public_id && before.avatar_public_id !== uploaded.public_id) {
      await destroyAvatar(before.avatar_public_id).catch((e) => console.error('Old profile picture was not deleted:', e.message));
    }
    res.json({ profile: toProfile(user) });
  } catch (err) {
    next(err);
  }
}

export async function deleteAvatar(req, res, next) {
  try {
    const ref = await User.getAvatarRef(req.user.id);
    if (!ref) throw httpError(404, 'User not found');
    let gone;
    try {
      gone = await destroyAvatar(ref.avatar_public_id);
    } catch (e) {
      console.error('Cloudinary delete failed:', e.message);
      gone = false;
    }
    // If Cloudinary could not delete it, keep it on the account so the person can try again
    if (!gone) throw httpError(502, 'The photo could not be deleted. Please try again.');
    res.json({ profile: toProfile(await User.clearAvatar(req.user.id)) });
  } catch (err) {
    next(err);
  }
}

/* ---------- change email with a one-time code ---------- */

const hashOtp = (userId, email, otp) => crypto.createHmac('sha256', env.jwtSecret).update(`${userId}:${email}:${otp}`).digest('hex');
const makeOtp = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

export async function requestEmailOtp(req, res, next) {
  try {
    const userId = req.user.id;
    const email = normalizeEmail(req.body.email);
    if (!EMAIL.test(email) || email.length > 255) throw httpError(400, 'Enter a valid email address.');

    const current = await profileOrThrow(userId);
    if (email === current.email.toLowerCase()) throw httpError(400, 'That is already your email address.');
    if (await User.emailTaken(email, userId)) throw httpError(409, 'This email is already used by another account.');

    const state = await Otp.get(userId);
    if (state) {
      const sinceSend = (Date.now() - new Date(state.last_sent_at).getTime()) / 1000;
      if (sinceSend < RESEND_SECONDS) throw httpError(429, `Please wait ${Math.ceil(RESEND_SECONDS - sinceSend)} seconds before asking for a new code.`);
      const inWindow = Date.now() - new Date(state.window_start).getTime() < 60 * 60 * 1000;
      if (inWindow && state.window_count >= MAX_CODES_PER_HOUR) throw httpError(429, 'Too many codes were requested. Please try again in an hour.');
    }

    const otp = makeOtp();
    await Otp.save(userId, { email, hash: hashOtp(userId, email, otp), expiresAt: new Date(Date.now() + OTP_MINUTES * 60 * 1000) });

    // The code goes to the NEW address, which proves the person owns it
    const delivered = emailConfigured() ? await sendEmail({ to: email, ...verificationEmail(otp, OTP_MINUTES) }) : false;
    if (devMode()) console.log(`[OTP_DEV_MODE] Code for user ${userId} to ${email}: ${otp}`);
    if (!delivered && !devMode()) throw httpError(503, 'We could not send the code right now. Please try again later.');

    res.json({ expiresInSec: OTP_MINUTES * 60, resendInSec: RESEND_SECONDS, ...(devMode() ? { devOtp: otp } : {}) });
  } catch (err) {
    next(err);
  }
}

export async function verifyEmailOtp(req, res, next) {
  try {
    const userId = req.user.id;
    const email = normalizeEmail(req.body.email);
    const otp = String(req.body.otp || '').replace(/\D/g, '');
    if (otp.length !== 6) throw httpError(400, 'Enter the 6-digit code.');

    const state = await Otp.get(userId);
    if (!state || state.new_email !== email) throw httpError(400, 'Request a new code first.');
    if (new Date(state.expires_at).getTime() < Date.now()) {
      await Otp.remove(userId);
      throw httpError(400, 'That code has expired. Request a new one.');
    }
    if (state.attempts >= MAX_ATTEMPTS) {
      await Otp.remove(userId);
      throw httpError(429, 'Too many wrong attempts. Request a new code.');
    }

    const expected = Buffer.from(state.otp_hash, 'hex');
    const given = Buffer.from(hashOtp(userId, email, otp), 'hex');
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
      const used = await Otp.addAttempt(userId);
      const left = MAX_ATTEMPTS - used;
      if (left <= 0) {
        await Otp.remove(userId);
        throw httpError(429, 'Too many wrong attempts. Request a new code.');
      }
      throw httpError(400, `That code is not correct. ${left} ${left === 1 ? 'attempt' : 'attempts'} left.`);
    }

    // Someone else may have taken the address while the code was pending
    if (await User.emailTaken(email, userId)) {
      await Otp.remove(userId);
      throw httpError(409, 'This email is already used by another account.');
    }
    let user;
    try {
      user = await User.updateEmail(userId, email);
    } catch (e) {
      if (e.code === '23505') throw httpError(409, 'This email is already used by another account.');
      throw e;
    }
    await Otp.remove(userId);
    res.json({ profile: toProfile(user) });
  } catch (err) {
    next(err);
  }
}