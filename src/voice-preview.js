// Auditions own their audio player and URLs. Only the scene generation path assigns narration.
export function setupVoicePreview({post, isLocked}) {
  const byId = id => document.getElementById(id);
  const button = byId('previewVoice'), player = byId('samplePlayer');
  const text = byId('sampleText'), message = byId('previewMessage');
  const sceneAudio = byId('audio');
  let revision = 0;
  let busy = false;
  let loadedKey = '';
  let sampleUrl = '';

  function updateButton() {
    button.disabled = busy || isLocked() || !text.value.trim();
    button.textContent = busy ? 'Preparing sample…' : 'Preview voice';
  }

  function clear() {
    revision++;
    player.pause();
    if (player.hasAttribute('src')) {
      player.removeAttribute('src');
      player.load();
    }
    if (sampleUrl) URL.revokeObjectURL(sampleUrl);
    sampleUrl = '';
    loadedKey = '';
    player.hidden = true;
    message.textContent = '';
    updateButton();
  }

  for (const id of ['sampleText','expression','narrator','engine','speaker','speed']) {
    byId(id).addEventListener('input', clear);
  }
  sceneAudio.addEventListener('play', () => player.pause());
  player.addEventListener('play', () => sceneAudio.pause());

  button.addEventListener('click', async () => {
    if (busy || isLocked()) return;
    const script = text.value.trim();
    if (!script) return;
    const engine = byId('engine').value;
    const settings = engine === 'chatterbox'
      ? {engine, script, narrator: byId('narrator').value, expression: Number(byId('expression').value)}
      : {engine, script, voice: byId('speaker').value, speed: Number(byId('speed').value)};
    const key = JSON.stringify(settings);
    const token = revision;
    message.textContent = '';
    try {
      if (loadedKey !== key) {
        const bundled = engine === 'chatterbox' && settings.expression === 0.5 && script === text.defaultValue;
        if (bundled) {
          player.src = settings.narrator === 'original'
            ? 'chatterbox-preview.mp3'
            : 'chatterbox-' + settings.narrator + '-preview.mp3';
        } else {
          busy = true;
          updateButton();
          message.textContent = 'Generating a local sample…';
          const result = await post('voice', settings);
          const audio = await result.blob();
          if (token !== revision) return;
          sampleUrl = URL.createObjectURL(audio);
          player.src = sampleUrl;
        }
        loadedKey = key;
      }
      player.hidden = false;
      player.currentTime = 0;
      message.textContent = '';
      await player.play();
    } catch (error) {
      if (token !== revision) return;
      if (error.name === 'NotAllowedError') {
        message.textContent = 'Press play below to hear the sample.';
      } else {
        clear();
        message.textContent = error.message || 'Could not play this voice sample.';
      }
    } finally {
      busy = false;
      updateButton();
    }
  });
  return {clear, updateButton};
}
