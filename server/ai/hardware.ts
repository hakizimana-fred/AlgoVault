import { execFileSync } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import type { HardwareInfo, ModelInfo, Recommendation } from '../../shared/ai.ts';

/** Reads what the OS reports. Advisory only: it says nothing about how fast a particular model will run. */
export function detectHardware(): HardwareInfo {
  const c = cpus();
  const info: HardwareInfo = { totalMemGb: Math.round((totalmem() / 2 ** 30) * 10) / 10, cpuThreads: c.length, cpuModel: c[0]?.model.trim() ?? 'unknown' };
  try {
    const out = execFileSync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { timeout: 1500, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')[0] ?? '';
    const [name, mb] = out.split(',').map((x) => x.trim());
    if (name && Number(mb) > 0) info.gpu = { name, vramGb: Math.round((Number(mb) / 1024) * 10) / 10 };
  } catch { /* no NVIDIA GPU or no nvidia-smi: normal */ }
  return info;
}

interface Tier { upToGb: number; picks: { model: string; why: string; gb: number }[] }
// Download sizes are approximate (4-bit quantized builds) and only meant to set expectations.
const TIERS: Tier[] = [
  { upToGb: 6, picks: [{ model: 'qwen2.5-coder:1.5b', why: 'Small enough for modest machines; fine for hints and explanations, weaker at debugging.', gb: 1 }, { model: 'llama3.2:3b', why: 'General small model; reasonable for concept explanations.', gb: 2 }] },
  { upToGb: 12, picks: [{ model: 'qwen2.5-coder:7b', why: 'A common balance of code understanding and size.', gb: 4.7 }, { model: 'qwen3:8b', why: 'Stronger step-by-step reasoning in general; can be slower per answer.', gb: 5.2 }] },
  { upToGb: 24, picks: [{ model: 'qwen2.5-coder:14b', why: 'Noticeably better at spotting bugs in code than the 7B size.', gb: 9 }, { model: 'qwen3:14b', why: 'Better reasoning; needs more memory.', gb: 9.3 }] },
  { upToGb: Infinity, picks: [{ model: 'qwen2.5-coder:32b', why: 'Large coding model; needs plenty of memory and patience on CPU.', gb: 20 }, { model: 'qwen3-coder:30b', why: 'Large mixture-of-experts coding model.', gb: 19 }] },
];

/** The budget is GPU memory when a GPU was found, otherwise system RAM minus headroom for the OS and AlgoVault. */
export function recommend(hw: HardwareInfo, installed: ModelInfo[]): Recommendation[] {
  const budget = hw.gpu ? hw.gpu.vramGb : Math.max(1, hw.totalMemGb - 3);
  const tier = TIERS.find((t) => budget <= t.upToGb)!;
  const have = new Set(installed.map((m) => m.name));
  return tier.picks.map((p) => ({ model: p.model, why: p.why, approxDownloadGb: p.gb, installed: have.has(p.model) }));
}
