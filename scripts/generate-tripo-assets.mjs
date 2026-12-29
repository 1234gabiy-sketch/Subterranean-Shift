#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const API = 'https://openapi.tripo3d.ai/v3';
const API_KEY = process.env.TRIPO_API_KEY;
const MODEL = process.env.TRIPO_MODEL || 'v3.5-20261108';
const OUTPUT = path.resolve('public/models');
const WAIT_MS = 2000;
const MAX_POLLS = 300;

const assets = [
  {
    file: 'splicer04.glb',
    prompt: 'A single terrifying bipedal hybrid dinosaur creature for a serious dark survival horror game. Long Baryonyx crocodilian skull and narrow elongated snout with serrated teeth, huge forward-curving blade claws inspired by Therizinosaurus, compact athletic body covered in dirty dark charcoal and deep rust-red feathers like a Pyroraptor, an enormous tall Spinosaurus dorsal sail and powerful aquatic tail. Mud, damp grime, scarred leathery skin, believable creature anatomy, grounded realistic PBR material, full body, neutral A-pose, isolated model, no text, no base, game-ready asset.'
  },
  {
    file: 'emissor_sismico.glb',
    prompt: 'A portable retro-futuristic industrial seismic emitter device for a serious underground survival horror game. Handheld heavy metal instrument, worn dark steel casing, exposed screws, two antenna rods, analog battery and temperature gauges, small sound-wave emitter grille, warning red indicator, chipped paint, grime, damp rust, detailed realistic PBR materials, isolated product model, no text labels, no hands.'
  },
  {
    file: 'props_prisao.glb',
    prompt: 'A compact modular environment prop kit for a subterranean maximum-security prison carved into a damp cave: rusted vertical cell bars and a heavy barred door, jagged cave rocks and stalactites, industrial freight elevator control panel, corroded metal pipes and warning light housings. Realistic worn PBR concrete, rust and wet stone. Arrange as separate clearly distinguishable props with sensible pivots, isolated asset set, no characters, no text.'
  }
];

async function requestJson(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(60000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || (typeof body.code === 'number' && body.code !== 0)) {
    throw new Error(`Tripo API ${response.status}: ${body.message || response.statusText}`);
  }
  return body.data ?? body;
}

async function generate(asset) {
  console.log(`[Tripo] A gerar ${asset.file}...`);
  const created = await requestJson(`${API}/generation/text-to-model`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: asset.prompt,
      model: MODEL,
      texture: true,
      pbr: true,
      texture_quality: 'standard',
      geometry_quality: 'detailed'
    })
  });
  const taskId = created.task_id;
  if (!taskId) throw new Error(`Tripo não devolveu task_id para ${asset.file}`);

  let modelUrl;
  for (let attempt = 0; attempt < MAX_POLLS; attempt += 1) {
    const task = await requestJson(`${API}/tasks/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${API_KEY}` }
    });
    console.log(`[Tripo] ${asset.file}: ${task.status || 'a processar'} (${task.progress ?? 0}%)`);
    if (task.status === 'success') {
      modelUrl = task.output?.model_url;
      break;
    }
    if (['failed', 'cancelled', 'banned', 'expired'].includes(task.status)) {
      throw new Error(`A geração de ${asset.file} terminou com estado ${task.status}`);
    }
    await new Promise(resolve => setTimeout(resolve, WAIT_MS));
  }
  if (!modelUrl) throw new Error(`Timeout ao gerar ${asset.file}; volta a executar o script para tentar novamente.`);

  const response = await fetch(modelUrl, { signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Falha ao descarregar ${asset.file}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 16 || bytes.subarray(0, 4).toString('utf8') !== 'glTF') {
    throw new Error(`O ficheiro recebido para ${asset.file} não é um GLB válido.`);
  }
  await writeFile(path.join(OUTPUT, asset.file), bytes);
  console.log(`[Tripo] Guardado: public/models/${asset.file} (${bytes.length} bytes)`);
}

if (!API_KEY) {
  console.log('[Tripo] TRIPO_API_KEY não definida. Mantém-se o fallback procedural; nada a descarregar.');
  process.exit(0);
}

await mkdir(OUTPUT, { recursive: true });
for (const asset of assets) await generate(asset);
console.log('[Tripo] Todos os GLBs foram gerados com materiais PBR.');
