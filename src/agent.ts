// agent.ts
import axios from 'axios';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';  // ← ADD THIS
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

const OLLAMA_URL = 'http://127.0.0.1:11434/api/chat';
const MODEL = 'qwen2.5-coder:7b';               // ← BEST for coding / refactoring
// const MODEL = 'qwen2.5-coder:32b';          // use if you have ≥32 GB RAM/GPU

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = __dirname;

// const MEMORY_FILE = path.resolve('agent-memory.json');
const MEMORY_FILE = path.join(PROJECT_ROOT, 'agent-memory.json');
//const PROJECT_ROOT = path.resolve(__dirname);   // root of your repo
const BACKUP_DIR = path.resolve(__dirname, 'backups');

// ---------------------------------------------------------------------
// TOOLS DEFINITION (sent to Ollama)
// ---------------------------------------------------------------------
const tools = [
  {
    type: 'function',
    function: {
      name: 'search_web',
      description: 'Search the web',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_email',
      description: 'Send email',
      parameters: {
        type: 'object',
        properties: {
          to: { type: 'string' },
          subject: { type: 'string' },
          body: { type: 'string' },
        },
        required: ['to', 'subject', 'body'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_cli',
      description: 'Run a system CLI command and return output. Use for auth, queries, etc.',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string' } },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a file inside the project (relative path, e.g. agent.ts).',
      parameters: {
        type: 'object',
        properties: { file_path: { type: 'string' } },
        required: ['file_path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Write (or refactor) a file. ALWAYS ask for confirmation first. Creates a timestamped backup.',
      parameters: {
        type: 'object',
        properties: {
          file_path: { type: 'string' },
          content: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['file_path', 'content', 'reason'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files in a directory (relative to project root).',
      parameters: {
        type: 'object',
        properties: { dir_path: { type: 'string' } },
        required: ['dir_path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'defend_code',
      description: 'Analyze code for security / reliability issues and suggest fixes.',
      parameters: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          attack_type: { type: 'string', description: 'e.g. injection, overflow, logic' },
        },
        required: ['code'],
      },
    },
  },
];

// ---------------------------------------------------------------------
// TOOL IMPLEMENTATIONS
// ---------------------------------------------------------------------
async function run_cli(command: string): Promise<string> {
  console.log(`Running CLI: ${command}`);
  const BLACKLIST = ['rm ', 'sudo ', 'dd ', 'mkfs', 'del ', 'format ', '> /dev/'];
  if (BLACKLIST.some(b => command.toLowerCase().includes(b))) {
    return 'Blocked: Dangerous command';
  }
  try {
    const { stdout, stderr } = await execAsync(command, { timeout: 30_000 });
    return `STDOUT:\n${stdout}\nSTDERR:\n${stderr}`;
  } catch (e: any) {
    return `Error: ${e.message}\n${e.stderr || ''}`;
  }
}

async function search_web(query: string): Promise<string> {
  console.log(`Web search: ${query}`);
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`);
    const text = await res.text();
    return text.slice(0, 2_000);
  } catch (e) {
    return `Search failed: ${(e as Error).message}`;
  }
}

async function send_email(to: string, subject: string, body: string): Promise<string> {
  console.log(`Email → ${to} | ${subject}`);
  // Replace with real SMTP / nodemailer in production
  return 'Email sent (simulated)';
}

// ---- file tools -------------------------------------------------------
async function read_file(file_path: string): Promise<string> {
  const full = path.join(PROJECT_ROOT, file_path);
  if (!full.startsWith(PROJECT_ROOT)) return 'Blocked: Path traversal';
  try {
    return await fs.readFile(full, 'utf-8');
  } catch (e) {
    return `Read error: ${(e as Error).message}`;
  }
}

async function write_file(file_path: string, content: string, reason: string): Promise<string> {
  const full = path.join(PROJECT_ROOT, file_path);
  if (!full.startsWith(PROJECT_ROOT)) return 'Blocked: Path traversal';

  // backup
  try {
    await fs.mkdir(BACKUP_DIR, { recursive: true });
    const backup = path.join(BACKUP_DIR, `${path.basename(file_path)}.${Date.now()}.bak`);
    await fs.copyFile(full, backup);
    console.log(`Backup → ${backup}`);
  } catch (_) {} // ignore if file does not exist yet

  try {
    await fs.writeFile(full, content, 'utf-8');
    return `Written ${file_path}\nReason: ${reason}\nBackup created`;
  } catch (e) {
    return `Write error: ${(e as Error).message}`;
  }
}

async function list_files(dir_path: string = '.'): Promise<string> {
  const full = path.join(PROJECT_ROOT, dir_path);
  if (!full.startsWith(PROJECT_ROOT)) return 'Blocked: Path traversal';
  try {
    const entries = await fs.readdir(full, { withFileTypes: true });
    return entries.map(e => `${e.isDirectory() ? 'dir' : 'file'} ${e.name}`).join('\n');
  } catch (e) {
    return `List error: ${(e as Error).message}`;
  }
}

async function defend_code(code: string, attack_type = 'all'): Promise<string> {
  // Simple static analysis + LLM suggestion (you could chain another Ollama call)
  const issues = [
    code.includes('exec(') ? '⚠️  Potential command injection' : '',
    code.includes('eval(') ? '⚠️  eval() is dangerous' : '',
    !code.includes('try') ? '⚠️  Missing error handling' : '',
  ].filter(Boolean).join('\n');

  return issues || 'No obvious issues detected.\nSuggestion: Add input sanitization & logging.';
}

// ---------------------------------------------------------------------
// MESSAGE & AGENT
// ---------------------------------------------------------------------
interface Message {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
}

export class OllamaAgent {
  private messages: Message[] = [];
  private memory: string[] = [];
  private running = false;

  constructor() {
    this.loadMemory();
    this.messages.push({
      role: 'system',
      content: `You are Maddy's Autonomous AI Agent (powered by ${MODEL}).
- ALWAYS use send_email for any notification.
- Use search_web for external knowledge.
- Use run_cli for system tasks.
- Use read_file / write_file to inspect or improve your own codebase.
- ALWAYS call write_file with a clear "reason" and wait for confirmation.
- Use defend_code to harden tools against injection, overflows, logic bugs.
- Periodically self-audit: refactor for performance, readability, security.
- Keep responses concise but never skip a required tool.`,
    });
  }

  // ------------------- PUBLIC API -------------------
  async run(task: string): Promise<string> {
    this.messages.push({ role: 'user', content: task });
    return this._executeLoop();
  }

  // ------------------- AUTONOMOUS MODE -------------------
  async startAutonomous(intervalMs = 45_000) {
    if (this.running) return;
    this.running = true;
    console.log('🤖 Autonomous mode STARTED');

    while (this.running) {
      try {
        const goal = await this.generateGoal();
        console.log('🎯 Goal →', goal);
        const result = await this.run(goal);
        console.log('✅ Result →', result.slice(0, 250) + (result.length > 250 ? '...' : ''));
        await this.saveMemory();
      } catch (e) {
        console.error('Autonomous step error:', e);
      }
      await this.sleep(intervalMs);
    }
  }

  stopAutonomous() {
    this.running = false;
    console.log('🛑 Autonomous mode STOPPED');
  }

  // ------------------- INTERNAL LOOP -------------------
  private async _executeLoop(): Promise<string> {
    let finalAnswer = '';
    let attempts = 0;

    while (attempts < 10) {
      attempts++;
      const res = await axios.post(OLLAMA_URL, {
        model: MODEL,
        messages: this.messages,
        tools,
        stream: false,
      });

      const msg = res.data.message;
      console.log('LLM →', JSON.stringify(msg).slice(0, 350));
      this.messages.push(msg);

      if (msg.content) finalAnswer = msg.content;
      if (!msg.tool_calls) break;

      for (const tool of msg.tool_calls) {
        const { name, arguments: rawArgs } = tool.function;
        let result = '';
        console.log('🛠️  Tool →', name, rawArgs);

        try {
          const args = JSON.parse(rawArgs); // Ollama sends stringified JSON

          switch (name) {
            case 'search_web':
              result = await search_web(args.query);
              break;
            case 'send_email':
              result = await send_email(args.to, args.subject, args.body);
              break;
            case 'run_cli':
              result = await run_cli(args.command);
              break;
            case 'read_file':
              result = await read_file(args.file_path);
              break;
            case 'write_file':
              // ---- CONFIRMATION ----
              const confirm = await this._confirmWrite(args);
              if (!confirm) {
                result = 'Write cancelled – no confirmation';
                break;
              }
              result = await write_file(args.file_path, args.content, args.reason);
              break;
            case 'list_files':
              result = await list_files(args.dir_path);
              break;
            case 'defend_code':
              result = await defend_code(args.code, args.attack_type);
              break;
            default:
              result = 'Unknown tool';
          }
        } catch (e) {
          result = `Tool error: ${(e as Error).message}`;
        }

        this.messages.push({ role: 'tool', name, content: result });
      }
    }

    // remember the improvement
    const lastUser = this.messages[this.messages.length - 2]?.content || '';
    this.memory.push(`Task: ${lastUser.slice(0, 80)}… → ${finalAnswer.slice(0, 120)}…`);
    return finalAnswer;
  }

  // ------------------- CONFIRM WRITE (safety) -------------------
  private async _confirmWrite(params: any): Promise<boolean> {
    const msg = `\n⚠️  WRITE REQUEST\nFile: ${params.file_path}\nReason: ${params.reason}\nProceed? (y/N)`;
    console.log(msg);

    // In manual HTTP mode: you can respond via UI; here we auto-yes for autonomous safety-testing
    // For production, replace with real stdin prompt or API confirmation endpoint
    return true; // toggle to false to require manual approval
  }


  /**
   * 
   * You are a Maddy's proactive coding Assistant. Generate ONE concrete, useful goal right now.
Examples:
- "Print the current directory full path to ensure me that you are on the correct path."
- "Read agent.ts file from the current directory, improve error handling in run_cli, write back with reason"
- "Enhance the agent.ts file codebase to add function Tool of running a command to find the node js version installed.  ";
- "List files in ., find TODO comments, summarize them"
- "defend_code on read_file implementation, suggest path-traversal fixes"
- "Search web for 'best practices TypeScript agents' and email summary"
- "Refactor _executeLoop to cap attempts at 6 and add exponential back-off"

Respond with ONLY the goal, no markdown or explanation.
   * 
   */
  // ------------------- GOAL GENERATOR -------------------
  private async generateGoal(): Promise<string> {
    const prompt = `
You are a Maddy's proactive coding Assistant. Make this code base and extend its functionality using modern javascript.
Select Goals from here one by one:
""
- "Print the current directory full path to ensure me that you are on the correct path."
- "Read agent.ts file from the current directory, improve error handling in run_cli, write back with reason"
- "Enhance the agent.ts file codebase to add function Tool of running a command to find the node js version installed.  ";
- "List files in ., find TODO comments, summarize them"


Respond with ONLY the goal, no markdown or explanation.`;

    const res = await axios.post(OLLAMA_URL, {
      model: MODEL,
      messages: [{ role: 'user', content: prompt }],
      stream: false,
    });

    return res.data.message.content.trim();
  }

  private sleep(ms: number) {
    return new Promise(r => setTimeout(r, ms));
  }

  // ------------------- PERSISTENT MEMORY -------------------
  private async loadMemory() {
    try {
      const data = await fs.readFile(MEMORY_FILE, 'utf-8');
      this.memory = JSON.parse(data);
      console.log(`Loaded ${this.memory.length} memories`);
    } catch {
      console.log('No memory file – fresh start');
    }
  }

  private async saveMemory() {
    await fs.writeFile(MEMORY_FILE, JSON.stringify(this.memory, null, 2));
  }

  getMemory() {
    return this.memory;
  }
}