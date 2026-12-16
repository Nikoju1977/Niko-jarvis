import { MODEL, openModel, openSession, verifyBlob, withModelLock } from "./qwen-store.js?v=1.1.2";

const CDN = "https://cdn.jsdelivr.net/npm/";
const LLAMA = CDN + "@wllama/wllama@4.0.0/esm/";
const SHA = CDN + "hash-wasm@4.12.0/dist/index.esm.js";
let runtime = null;
let source = "install";
let phase = "", lastReport = 0, running = false, ctx = 1024;
function progress(label, bytes) {
  const now = performance.now();
  if (label === phase && now - lastReport < 250 && bytes !== MODEL.size) return;
  lastReport = now;
  phase = label;
  postMessage({type: "progress", text: label, bytes, total: MODEL.size});
}

function failure(e) {
  const detail = String(e?.message || e).replace(/https?:\/\/\S+/g, "").slice(0,200);
  let text = detail;
  const storageProblem = e?.name === "QuotaExceededError" || /stockage|installation par blocs/i.test(detail);
  if (storageProblem && source === "install") text = "Chrome ne peut pas enregistrer Qwen. Choisis « Utiliser sans installer » ou ouvre le fichier GGUF.";
  else if (e?.name === "QuotaExceededError") text = "Espace insuffisant. Ouvre le fichier GGUF depuis tes téléchargements.";
  else if (e?.name === "NoModificationAllowedError") text = "Le fichier est encore ouvert. Ferme l’autre onglet JARVIS et réessaie.";
  else if (/out of memory|allocat|memory access|bad.alloc/i.test(detail)) text = "Mémoire vive insuffisante. Ferme les autres applis et choisis le mode minimal.";
  else if (/failed to fetch|network|importing a module|load failed|networkerror/i.test(detail)) text = "Connexion interrompue. Vérifie le Wi-Fi et relance Qwen pour reprendre.";
  else if (/context (size|length)|exceed.*context|too many tokens/i.test(detail)) text = "Question trop longue pour ce mode. Raccourcis-la.";
  else if (/WebAssembly|SIMD|CompileError/.test(detail)) text = "Ce moteur nécessite une version récente de Chrome avec WebAssembly.";
  postMessage({type: "error", text: phase + " — " + text, recoverable: !!e?.keepLoaded, storageProblem});
}

async function start(device, localFile) {
  if (device === "webgpu" && !navigator.gpu) throw Error("WebGPU est indisponible. Choisis Mobile.");
  progress("Préparation du moteur");
  const {Wllama} = await import(LLAMA + "index.js");
  const {createSHA256} = await import(SHA);
  const engine = new Wllama({default: LLAMA + "wasm/wllama.wasm"}, {
    suppressNativeLog: true,
    logger: {
      log() {}, debug() {}, warn() {},
      error(event) { if (event instanceof ErrorEvent) failure(Error(event.message || "Erreur du moteur de calcul.")); }
    }
  });
  const gpu = device === "webgpu";
  const minimal = device === "minimal";
  ctx = minimal ? 512 : 1024;
  progress(source === "file" ? "Ouverture du fichier" : "Ouverture du stockage");
  const hash = await createSHA256();
  const file = source === "file" ? await verifyBlob(localFile, MODEL, hash, progress) :
    source === "session" ? await openSession(navigator.storage, hash, progress) :
    await openModel(navigator.storage, hash, progress);
  // Never materialize the GGUF as one JavaScript ArrayBuffer.
  progress("Démarrage de Qwen");
  await engine.loadModel([file], {
    n_threads: 1, n_parallel: 1, rpc_workers: 0, n_ctx: ctx,
    n_batch: minimal ? 8 : 32, n_ubatch: minimal ? 8 : 16,
    n_gpu_layers: gpu ? 4 : 0, warmup: false, ctx_shift: false
  });
  runtime = engine;
  postMessage({type:"ready",source});
}

async function generate(messages) {
  progress("Préparation de la réponse");
  const limit = ctx === 512 ? 80 : 160;
  const count = async () => (await runtime.tokenize(messages.map(m => m.content).join("\n"))).length;
  // Drop retrieved excerpts first. Never silently cut the user's own question.
  if (await count() > ctx - limit - 48 && messages[0].role === "system") {
    messages[0].content = messages[0].content.split("\n")[0];
  }
  if (await count() > ctx - limit - 48) {
    throw Object.assign(Error("Question trop longue pour ce mode. Raccourcis-la ou passe en mode Mobile."), {keepLoaded:true});
  }
  progress("Calcul local");
  const stream = await runtime.createChatCompletion({
    messages, stream: true, temperature: 0, max_tokens: limit
  });
  let text = "";
  for await (const chunk of stream) {
    const piece = chunk.choices?.[0]?.delta?.content;
    if (piece) {
      text += piece;
      postMessage({type:"partial", text});
    }
  }
  if (!text.trim()) throw Object.assign(Error("Réponse vide. Reformule la demande."), {keepLoaded:true});
  postMessage({type:"answer", text:text.trim()});
}

self.onmessage = async ({data}) => {
  try {
    if (data.type === "load") {
      if (running) throw Error("Moteur déjà actif.");
      running = true;
      source = data.source || "install";
      progress("Vérification de la disponibilité");
      if (!navigator.locks?.request) throw Error("Ouvre JARVIS dans une version récente de Chrome.");
      // Retain one lock for the worker lifetime, including generation. Termination releases it.
      await withModelLock(navigator.locks, async () => {
        await start(data.device, data.localFile);
        await new Promise(() => {});
      });
    } else if (data.type === "generate") {
      if (!runtime) throw Error("Qwen est arrêté.");
      await generate(data.messages);
    }
  } catch (e) { failure(e); }
};
