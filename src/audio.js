
const AUDIO_CONFIG = {
  maxFileSize: 25 * 1024 * 1024,
  allowedExtensions: [".mp3"],
  coinCost: 2,
  accessDuration: 15 * 60,
  maxListens: 5,
  maxDownloads: 2
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function isValidSong(song) {
  if (!song || typeof song !== "object") return false;

  if (typeof song.filename !== "string") return false;
  if (typeof song.storage_key !== "string") return false;
  if (!/^[a-zA-Z0-9._-]+\.mp3$/i.test(song.filename)) return false;
  if (!/^[a-zA-Z0-9._-]+\.mp3$/i.test(song.storage_key)) return false;

  if (!Number.isInteger(song.size_bytes)) return false;
  if (song.size_bytes <= 0) return false;
  if (song.size_bytes > AUDIO_CONFIG.maxFileSize) return false;

  if (!/^[a-f0-9]{64}$/i.test(song.sha256)) return false;

  return song.status === "ready_for_private_storage";
}

async function loadAudioManifest(env) {
  if (!env.ASSETS) {
    throw new Error("Static assets binding is unavailable.");
  }

  const response = await env.ASSETS.fetch(
    new Request("https://internal/Activities/metadata/audio_manifest.json")
  );

  if (!response.ok) {
    throw new Error("Audio manifest is unavailable.");
  }

  const manifest = await response.json();

  if (
    manifest.project !== "Moeinbon Music" ||
    !Array.isArray(manifest.songs)
  ) {
    throw new Error("Invalid audio manifest.");
  }

  return manifest.songs.filter(isValidSong);
}

export async function getAudioCatalog(env) {
  try {
    const songs = await loadAudioManifest(env);

    return jsonResponse({
      success: true,
      count: songs.length,
      songs: songs.map(song => ({
        filename: song.filename,
        size_bytes: song.size_bytes,
        status: song.status
      }))
    });
  } catch (error) {
    return jsonResponse({
      success: false,
      message: "Audio catalog is unavailable."
    }, 503);
  }
}

export function getAudioConfig() {
  return { ...AUDIO_CONFIG };
}
