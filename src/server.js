import path from 'node:path';
import express from 'express';
import app from './routes.js';
import { config } from './config.js';

const root = express();
root.use(express.static(path.resolve('public')));
root.use(app);
root.listen(config.port, () => console.log(`HanzPiw running on http://localhost:${config.port}`));
