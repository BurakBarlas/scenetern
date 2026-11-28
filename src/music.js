// Produce the same scene-length narration and looping music bed for local MP4 export.
export async function mixedAudio(scene, frames) {
  if (!scene.music || scene.musicGain === 0) return scene.audio;
  const samples = frames * 1600,
    mix = new OfflineAudioContext(1, samples, 48000);
  async function add(data, level, loop) {
    if (!data) return;
    const bytes = await (await fetch(data)).arrayBuffer();
    const source = mix.createBufferSource(),
      gain = mix.createGain();
    source.buffer = await mix.decodeAudioData(bytes);
    source.loop = loop;
    gain.gain.value = level;
    source.connect(gain).connect(mix.destination);
    source.start();
  }
  await Promise.all([
    add(scene.audio, 1, false),
    add(scene.music, scene.musicGain, true),
  ]);
  const rendered = (await mix.startRendering()).getChannelData(0);
  const buffer = new ArrayBuffer(44 + samples * 2),
    view = new DataView(buffer);
  function tag(at, s) {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  }
  tag(0, "RIFF");
  view.setUint32(4, buffer.byteLength - 8, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 48000, true);
  view.setUint32(28, 96000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++)
    view.setInt16(
      44 + i * 2,
      Math.round(Math.max(-1, Math.min(1, rendered[i])) * 32767),
      true,
    );
  return new Promise((ok, no) => {
    const reader = new FileReader();
    reader.onload = () => ok(reader.result);
    reader.onerror = () => no(reader.error);
    reader.readAsDataURL(new Blob([buffer], { type: "audio/wav" }));
  });
}
