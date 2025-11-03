// server.ts
import express from 'express';
import { OllamaAgent } from './agent.js';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const agent = new OllamaAgent();

// -------------------------------------------------
// HTTP API – manual tasks
// -------------------------------------------------
app.post('/task', async (req, res) => {
  const { task } = req.body;
  if (!task) return res.status(400).json({ error: 'task required' });

  try {
    const result = await agent.run(task);
    res.json({ result, memory: agent.getMemory() });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

app.post('/voice', async (req, res) => {
  const { text } = req.body!;
  const task: string = text!;
  
  if (!task) return res.status(400).json({ error: 'Prompt Required!' });

  try {
    const result = await agent.run(task);
    res.json({ result, memory: agent.getMemory() });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'voice.html'));
});

// -------------------------------------------------
// AUTONOMOUS MODE – starts immediately
// -------------------------------------------------
const AUTONOMOUS_INTERVAL_MS = 45_000; // 45 seconds between goals
agent.startAutonomous(AUTONOMOUS_INTERVAL_MS);

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down...');
  agent.stopAutonomous();
  process.exit(0);
});

app.listen(3000, () => {
  console.log('Server → http://localhost:3000');
  console.log(`Autonomous loop every ${AUTONOMOUS_INTERVAL_MS / 1000}s`);
});