import express from 'express';
import cors from 'cors';
import { corsOptions } from './config/cors.js';
import routes from './routes/index.js';
import { webhook } from './controllers/billing.controller.js';
import { notFound, errorHandler } from './middleware/error.middleware.js';

const app = express();

app.use(cors(corsOptions));
// Razorpay signs the raw body, so this route must come before express.json()
app.post('/api/billing/webhook', express.raw({ type: '*/*', limit: '1mb' }), webhook);

app.use(express.json({ limit: '2mb' }));

app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);

export default app;