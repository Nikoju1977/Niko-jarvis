// Ce fichier est propre à JARVIS. Les notes et l'historique restent indépendants.
export const MODEL = Object.freeze({
  url: "https://huggingface.co/bartowski/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf",
  name: "niko-jarvis-qwen2.5-0.5b-q4-k-m-6eb923e7.gguf",
  size: 397808192,
  sha256: "6eb923e7d26e9cea28811e1a8e852009b21242fb157b26149d3b188f3a8c8653"
});

export const LOCK = "niko-jarvis-qwen";
const MiB = 1024 * 1024;

export async function savedBytes(storage) {
  try {
    const dir = await storage.getDirectory();
    return (await (await dir.getFileHandle(MODEL.name)).getFile()).size;
  } catch (e) {
    if (e.name === "NotFoundError") return 0;
    throw e;
  }
}

// A terminated worker can retain its lock briefly. Queue behind it, without
// starting another model or silently waiting forever for a second tab.
export async function withModelLock(locks, run, waitMs = 3500) {
  const request = new AbortController();
  const timer = setTimeout(() => request.abort(), waitMs);
  try {
    await locks.request(LOCK, {signal:request.signal}, async () => {
      clearTimeout(timer);
      await run();
    });
  } catch (e) {
    if (request.signal.aborted) throw Error("Qwen est déjà ouvert. Arrête-le dans l’autre onglet JARVIS.");
    throw e;
  } finally { clearTimeout(timer); }
}

async function openExclusive(entry) {
  for (let attempt = 0;; attempt++) {
    try { return await entry.createSyncAccessHandle(); }
    catch (e) {
      if (e.name !== "NoModificationAllowedError" || attempt >= 5) throw e;
      await new Promise(resolve => setTimeout(resolve, 75 * 2 ** attempt));
    }
  }
}

// Each write is bounded. An interrupted worker leaves only the received prefix on disk.
export async function transfer(file, model, request, report) {
  let offset = file.getSize();
  if (offset > model.size) {
    file.truncate(0);
    offset = 0;
  }
  if (offset === model.size) return;
  const options = { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" };
  const response = await request(model.url, {
    ...options, headers: offset ? { Range: "bytes=" + offset + "-" } : {}
  });
  const reader = response.body?.getReader();
  try {
    if (![200,206].includes(response.status) || !reader) {
      throw Error("Hugging Face indisponible (HTTP " + response.status + "). Réessaie en Wi-Fi.");
    }
    const range = response.headers.get("content-range");
    if (response.status === 206 && range && range !==
        "bytes " + offset + "-" + (model.size - 1) + "/" + model.size) {
      throw Error("Reprise refusée. Le fichier partiel est conservé.");
    }
    if (response.headers.get("content-type")?.includes("text/html")) {
      throw Error("Le téléchargement a renvoyé une page web. Vérifie le réseau.");
    }
    // Some CDNs ignore Range. Never append a full 200 response to a partial file.
    if (offset && response.status === 200) {
      file.truncate(0);
      offset = 0;
      report("Le serveur reprend depuis le début", 0);
    }
    let flushed = offset;
    report(offset ? "Reprise" : "Téléchargement", offset);
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (offset + value.byteLength > model.size) {
        throw Error("Taille du modèle inattendue. Réessaie en Wi-Fi.");
      }
      for (let i = 0; i < value.byteLength;) {
        const n = file.write(value.subarray(i, i + MiB), {at: offset});
        if (!n) throw Error("Écriture interrompue. Vérifie le stockage disponible.");
        i += n;
        offset += n;
      }
      if (offset - flushed >= 4 * MiB) {
        file.flush();
        flushed = offset;
      }
      report("Téléchargement", offset);
    }
    if (offset !== model.size) {
      throw Error("Téléchargement incomplet. Appuie sur Reprendre pour continuer.");
    }
  } finally {
    await reader?.cancel().catch(() => {});
    file.flush();
  }
}

export function verify(file, model, hash, report) {
  if (file.getSize() !== model.size) throw Error("Modèle incomplet.");
  const block = new Uint8Array(Math.min(MiB, model.size));
  hash.init();
  for (let at = 0; at < model.size;) {
    const n = file.read(block.subarray(0, model.size - at), {at});
    if (!n) throw Error("Lecture du modèle interrompue.");
    hash.update(block.subarray(0, n));
    at += n;
    report("Vérification SHA-256", at);
  }
  if (hash.digest("hex") !== model.sha256) {
    file.truncate(0);
    file.flush();
    throw Error("Fichier Qwen endommagé. Relance le téléchargement. Tes notes sont intactes.");
  }
}

export async function openModel(storage, hash, report) {
  if (!storage?.getDirectory) throw Error("Stockage privé indisponible. Ouvre JARVIS dans Chrome à jour, hors navigation privée.");
  const dir = await storage.getDirectory();
  const entry = await dir.getFileHandle(MODEL.name, {create: true});
  if (!entry.createSyncAccessHandle) throw Error("Ce navigateur ne permet pas l’installation par blocs. Mets Chrome à jour.");
  const estimate = await storage.estimate?.().catch(() => null);
  const handle = await openExclusive(entry);
  try {
    const size = handle.getSize();
    const missing = MODEL.size - (size <= MODEL.size ? size : 0);
    if (missing > 0 && estimate && estimate.quota - estimate.usage < missing + 8 * MiB) {
      throw Error("Stockage insuffisant. Il faut encore environ " +
        Math.ceil((missing + 8 * MiB) / 1e6) + " Mo disponibles pour Qwen.");
    }
    await transfer(handle, MODEL, fetch, report);
    verify(handle, MODEL, hash, report);
  } finally {
    handle.close();
  }
  return entry.getFile();
}
