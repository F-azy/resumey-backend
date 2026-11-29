import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

// Always read backend/.env, whichever folder the command is run from (scripts, nodemon, npm...).
// On Render there is no .env file; the values come from the service's environment instead.
dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env') });

export const env = {
  port: process.env.PORT || 3001,
  // Comma-separated list of allowed frontend origins. Supports * wildcards, e.g.
  // https://resumey-swart.vercel.app,https://resumey-*-f-azys-projects.vercel.app
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((u) => u.trim().replace(/\/$/, ''))
    .filter(Boolean),

  // Hosted (Render): set DATABASE_URL. Local: leave it empty and use DB_* values.
  databaseUrl: process.env.DATABASE_URL,
  dbSsl: process.env.DB_SSL === 'true',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'resumey',
  },

  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
    folder: process.env.CLOUDINARY_FOLDER || 'resumey/profile-images',
  },

  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID,
    keySecret: process.env.RAZORPAY_KEY_SECRET,
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
  },

  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  groqApiKey: process.env.GROQ_API_KEY,
  groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
};

if (!env.jwtSecret) {
  throw new Error('JWT_SECRET is missing in backend/.env');
}