import { duration } from "./project.js";

import {drawCard} from "./graphics.js";

const byId = (id) => document.getElementById(id);
const filmCache = new WeakMap();
const audioCache = new WeakMap();
let filmQueue = Promise.resolve();

function frames(scene, setMedia, seek) {
  if(scene.card){
    const thumb=document.createElement("canvas");thumb.width=160;thumb.height=90;
    const ctx=thumb.getContext("2d");ctx.scale(1/8,1/8);
    drawCard(ctx,scene,Math.min(.4,duration(scene)/2));
    return Promise.resolve(Array(8).fill(thumb.toDataURL("image/jpeg",.75)));
  }
  const { video, start, end } = scene;
  const cached = filmCache.get(scene);
  if (
    cached &&
    cached.video === video &&
    cached.start === start &&
    cached.end === end
  )
    return cached.result;
  const result = filmQueue
    .then(async () => {
      if (!video) return [];
      const probe = document.createElement("video");
      probe.muted = true;
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 90;
      const images = [];
      try {
        await setMedia(probe, video);
        for (let i = 0; i < 8; i++) {
          await seek(probe, start + ((end - start) * (i + 0.05)) / 8);
          canvas.getContext("2d").drawImage(probe, 0, 0, 160, 90);
          images.push(canvas.toDataURL("image/jpeg", 0.72));
        }
      } finally {
        probe.removeAttribute("src");
        probe.load();
      }
      return images;
    })
    .catch(() => []);
  filmQueue = result;
  filmCache.set(scene, { video, start, end, result });
  return result;
}

export function sceneThumb(scene, node, setMedia, seek) {
  frames(scene, setMedia, seek).then((images) => {
    if (node.isConnected && images.length)
      node.style.backgroundImage = "url(" + images[0] + ")";
  });
}

function waveform(scene) {
  const { audio } = scene;
  const cached = audioCache.get(scene);
  if (cached?.audio === audio) return cached.result;
  const result = (async () => {
    if (!audio) return null;
    const bytes = await (await fetch(audio)).arrayBuffer();
    const buffer = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(
      bytes,
    );
    const samples = buffer.getChannelData(0);
    const peaks = new Float32Array(1024);
    for (let i = 0; i < samples.length; i++) {
      const bin = Math.floor((i * peaks.length) / samples.length);
      peaks[bin] = Math.max(peaks[bin], Math.abs(samples[i]));
    }
    return { peaks, seconds: buffer.duration };
  })().catch(() => null);
  audioCache.set(scene, { audio, result });
  return result;
}

let revision = 0;
export function updateTracks(scene, setMedia, seek) {
  const token = ++revision;
  const length = duration(scene);
  const pct = (seconds) => (100 * seconds) / length + "%";
  byId("ruler").replaceChildren(
    ...Array.from({ length: 6 }, (_, i) => {
      const tick = document.createElement("span");
      tick.textContent = ((length * i) / 5).toFixed(1) + "s";
      return tick;
    }),
  );
  byId("zoomTrack").replaceChildren();
  for (const [source, points] of [
    ["Manual", scene.manual],
    ["Auto", scene.camera.length ? [] : scene.automatic],
  ]) {
    for (const zoom of points.filter(
      (point) => point.at >= 0 && point.at < length,
    )) {
      const mark = document.createElement("span");
      mark.className = "block";
      mark.style.left = pct(zoom.at);
      mark.style.width = pct(Math.min(length - zoom.at, zoom.hold + 0.52));
      mark.textContent = zoom.scale + "×";
      mark.title = source + " zoom at " + zoom.at.toFixed(2) + "s";
      byId("zoomTrack").append(mark);
    }
  }
  for (const [index, key] of scene.camera.entries()) {
    if (key.w >= 1 || key.at >= length) continue;
    const next = scene.camera[index + 1];
    const end = Math.min(length, next?.at ?? length);
    const mark = document.createElement("span");
    mark.className = "block";
    mark.style.left = pct(key.at);
    mark.style.width = pct(end - key.at);
    mark.textContent = (1 / key.w).toFixed(2) + "×";
    mark.title = "Recorded camera at " + key.at.toFixed(2) + "s";
    byId("zoomTrack").prepend(mark);
  }
  const clicks = [
    ...scene.events
      .filter((e) => e.label.startsWith("click "))
      .map((e) => e.at - scene.start),
    ...scene.camera.filter((c) => c.click).map((c) => c.at),
  ];
  byId("clickTrack").replaceChildren(
    ...clicks
      .filter((t) => t >= 0 && t <= length)
      .map((t) => {
        const mark = document.createElement("span");
        mark.className = "dot";
        mark.style.left = pct(t);
        mark.title = "Click at " + t.toFixed(2) + "s";
        return mark;
      }),
  );
  const layers=scene.layers.filter(l=>l.from-scene.start<length&&(l.to===null||l.to>scene.start));
  byId("layerTrack").replaceChildren(...layers.map(layer=>{
    const mark=document.createElement('span'),start=Math.max(0,layer.from-scene.start);
    mark.className='block';mark.style.left=pct(start);
    mark.style.width=pct(Math.min(length,layer.to===null?length:layer.to-scene.start)-start);
    mark.textContent=layer.kind==='Text'?layer.text:layer.kind;
    return mark;
  }));
  byId("film").replaceChildren();
  frames(scene, setMedia, seek).then((images) => {
    if (token !== revision || !images.length) return;
    // Sample uniformly in output time so end holds repeat the last frame.
    for (let i = 0; i < 16; i++) {
      const image = new Image();
      image.alt = "";
      image.src =
        images[
          Math.min(
            7,
            Math.floor(((i * length) / (16 * (scene.end - scene.start))) * 8),
          )
        ];
      byId("film").append(image);
    }
  });
  const canvas = byId("wave"),
    ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  waveform(scene).then((data) => {
    if (!data || token !== revision) return;
    ctx.fillStyle = "#b29bd9";
    const { peaks, seconds } = data;
    for (let x = 0; x < canvas.width; x++) {
      const i = Math.floor(
        (((x / canvas.width) * length) / seconds) * peaks.length,
      );
      if (i >= peaks.length) break;
      const h = Math.max(1, Math.min(1, peaks[i] * 1.6) * canvas.height);
      ctx.fillRect(x, (canvas.height - h) / 2, 1, h);
    }
  });
}

export function timecode(seconds) {
  const frames = Math.max(0, Math.floor(seconds * 30 + 0.0001));
  const pad = (n) => String(n).padStart(2, "0");
  return [Math.floor(frames / 1800), Math.floor(frames / 30) % 60, frames % 30]
    .map(pad)
    .join(":");
}

export function projectTracks(
  scenes,
  selected,
  setMedia,
  seek,
  onSelect,
  onReorder,
) {
  const clips = byId("storyClips"),
    voices = byId("storyVoice");
  const total = scenes.reduce((sum, s) => sum + duration(s), 0);
  const ruler = byId("storyRuler");
  ruler.replaceChildren(
    ...Array.from({ length: 7 }, (_, n) => {
      const el = document.createElement("span");
      const seconds = Math.floor((total * n) / 6);
      el.textContent =
        Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
      return el;
    }),
  );
  clips.replaceChildren();
  voices.replaceChildren();
  let dragIndex = null;
  for (const [i, s] of scenes.entries()) {
    const clip = document.createElement("button");
    clip.className = "story-clip";
    clip.style.flexGrow = duration(s);
    clip.title = s.title + " · " + timecode(duration(s));
    clip.setAttribute("aria-current", String(i === selected));
    clip.setAttribute("aria-label", "Go to " + s.title);
    const strip = document.createElement("span"),
      title = document.createElement("span");
    strip.className = "strip";
    title.className = "strip-title";
    title.textContent = s.title;
    clip.append(strip, title);
    clips.append(clip);
    clip.onclick = (e) => {
      e.stopPropagation();
      const r = clip.getBoundingClientRect();
      onSelect(
        i,
        e.detail ? (duration(s) * (e.clientX - r.left)) / r.width : 0,
      );
    };
    clip.draggable = true;
    clip.ondragstart = (e) => {
      dragIndex = i;
      e.dataTransfer.setData("text/plain", s.title);
      e.dataTransfer.effectAllowed = "move";
    };
    clip.ondragend = () => {
      dragIndex = null;
    };
    clip.ondragover = (e) => {
      if (dragIndex !== null) e.preventDefault();
    };
    clip.ondrop = (e) => {
      if (dragIndex === null) return;
      e.preventDefault();
      if (dragIndex !== i) onReorder(dragIndex, i);
    };
    frames(s, setMedia, seek).then((images) => {
      if (!strip.isConnected) return;
      for (const src of images) {
        const img = new Image();
        img.draggable = false;
        img.alt = "";
        img.src = src;
        strip.append(img);
      }
    });
    const lane = document.createElement("div");
    lane.className = "voice-segment";
    lane.style.flexGrow = duration(s);
    voices.append(lane);
    waveform(s).then((data) => {
      if (!data || !lane.isConnected) return;
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 34;
      canvas.setAttribute("aria-label", s.title + " narration");
      lane.append(canvas);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#7de4bc";
      for (let x = 0; x < canvas.width; x++) {
        const at = Math.floor(
          (((x / canvas.width) * duration(s)) / data.seconds) *
            data.peaks.length,
        );
        if (at >= data.peaks.length) break;
        const h = Math.max(1, Math.min(1, data.peaks[at] * 1.9) * 31);
        ctx.fillRect(x, (34 - h) / 2, 1, h);
      }
    });
  }
}
