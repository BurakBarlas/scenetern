const styles = ["None", "Fade", "Rise"];
export const layerTypes = ["Text", "Arrow", "Line", "Outline", "Cover"];
const color = (value) => /^#[a-f0-9]{6}$/i.test(value);

export function validateGraphics(scene) {
  if (!styles.includes(scene.enter) || !styles.includes(scene.exit))
    throw Error("Invalid scene animation.");
  if (
    scene.card &&
    (typeof scene.card.body !== "string" ||
      !color(scene.card.background) ||
      !styles.includes(scene.card.motion))
  )
    throw Error("Invalid title card.");
  if (!Array.isArray(scene.layers)) throw Error("Invalid visual layers.");
  for (const l of scene.layers) {
    if (
      !layerTypes.includes(l.kind) ||
      typeof l.text !== "string" ||
      !color(l.color) ||
      !styles.includes(l.motion) ||
      ![l.x, l.y, l.x2, l.y2].every(
        (n) => Number.isFinite(n) && n >= 0 && n <= 1,
      ) ||
      !Number.isFinite(l.from) ||
      l.from < 0 ||
      !(l.to === null || (Number.isFinite(l.to) && l.to > l.from))
    )
      throw Error("Invalid visual layer.");
  }
}

function animate(ctx, style, elapsed, remaining) {
  if (style === "None") return;
  const alpha = Math.max(0, Math.min(1, elapsed / 0.26, remaining / 0.26));
  ctx.globalAlpha *= alpha;
  if (style === "Rise") ctx.translate(0, 18 * (1 - alpha));
}

function wrap(ctx, text, width) {
  const lines = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      if (line && ctx.measureText(line + " " + word).width > width) {
        lines.push(line);
        line = "";
      }
      line = line ? line + " " + word : word;
    }
    lines.push(line);
  }
  return lines;
}

export function drawCard(ctx, scene, time) {
  const card = scene.card;
  ctx.fillStyle = card.background;
  ctx.fillRect(0, 0, 1280, 720);
  ctx.save();
  animate(ctx, card.motion, time, scene.end - scene.start + scene.hold - time);
  ctx.fillStyle = "#ffc8a4";
  ctx.fillRect(78, 91, 65, 7);
  let size = 70,
    heading,
    body,
    bodySize;
  do {
    ctx.font = "650 " + size + "px system-ui";
    heading = wrap(ctx, scene.title, 1110);
    bodySize = Math.max(14, Math.round(size * 0.48));
    ctx.font = bodySize + "px system-ui";
    body = card.body ? wrap(ctx, card.body, 1090) : [];
    if (
      heading.length * size * 1.15 + body.length * bodySize * 1.35 < 465 ||
      size <= 16
    )
      break;
    size -= 2;
  } while (true);
  let y = 144;
  ctx.textBaseline = "top";
  ctx.fillStyle = "white";
  ctx.font = "650 " + size + "px system-ui";
  for (const line of heading) {
    ctx.fillText(line, 77, y, 1110);
    y += size * 1.15;
  }
  y += 18;
  ctx.font = bodySize + "px system-ui";
  ctx.fillStyle = "#eff1ed";
  for (const line of body) {
    ctx.fillText(line, 80, y, 1090);
    y += bodySize * 1.35;
  }
  ctx.restore();
}

export function drawLayers(ctx, scene, time, view, sourceWidth, sourceHeight) {
  const sourceTime = scene.start + time;
  for (const layer of scene.layers || []) {
    if (
      sourceTime < layer.from ||
      (layer.to !== null && sourceTime >= layer.to)
    )
      continue;
    const x = ((layer.x * sourceWidth - view.x) * 1280) / view.w,
      y = ((layer.y * sourceHeight - view.y) * 720) / view.h;
    const x2 = ((layer.x2 * sourceWidth - view.x) * 1280) / view.w,
      y2 = ((layer.y2 * sourceHeight - view.y) * 720) / view.h;
    const left = Math.min(x, x2),
      top = Math.min(y, y2),
      w = Math.abs(x2 - x),
      h = Math.abs(y2 - y);
    ctx.save();
    ctx.strokeStyle = layer.color;
    ctx.fillStyle = layer.color;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (layer.kind === "Cover") {
      ctx.fillStyle = "#191e23";
      ctx.fillRect(
        Math.floor(left) - 1,
        Math.floor(top) - 1,
        Math.ceil(w) + 2,
        Math.ceil(h) + 2,
      );
    } else {
      animate(
        ctx,
        layer.motion,
        sourceTime - layer.from,
        (layer.to ?? scene.end + scene.hold) - sourceTime,
      );
      if (layer.kind === "Outline") ctx.strokeRect(left, top, w, h);
      if (layer.kind === "Text") {
        ctx.font = "600 24px system-ui";
        ctx.textBaseline = "top";
        const width = Math.max(50, w),
          lines = wrap(ctx, layer.text, Math.max(18, width - 24));
        ctx.fillStyle = "#18242a";
        ctx.fillRect(left, top, width, lines.length * 30 + 16);
        ctx.fillStyle = layer.color;
        lines.forEach((line, i) =>
          ctx.fillText(
            line,
            left + 12,
            top + 8 + i * 30,
            Math.max(18, width - 24),
          ),
        );
      }
      if (layer.kind === "Line" || layer.kind === "Arrow") {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        if (layer.kind === "Arrow") {
          const angle = Math.atan2(y2 - y, x2 - x);
          ctx.beginPath();
          ctx.moveTo(
            x2 - 18 * Math.cos(angle - 0.5),
            y2 - 18 * Math.sin(angle - 0.5),
          );
          ctx.lineTo(x2, y2);
          ctx.lineTo(
            x2 - 18 * Math.cos(angle + 0.5),
            y2 - 18 * Math.sin(angle + 0.5),
          );
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
}
