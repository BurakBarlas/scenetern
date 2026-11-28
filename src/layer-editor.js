import { duration } from "./project.js";
import { viewport } from "./camera.js";

export function setupLayers({ scene, time, locked, changed, notify, open }) {
  const el = (id) => document.getElementById(id),
    canvas = el("canvas"),
    list = el("layerList");
  let armed = false,
    start = null,
    pointer = null;
  const box = document.createElement("div");
  box.className = "draw-box";
  box.hidden = true;
  canvas.parentNode.append(box);
  function cancel() {
    armed = false;
    start = null;
    box.hidden = true;
    canvas.classList.remove("drawing");
    if (pointer !== null && canvas.hasPointerCapture(pointer))
      canvas.releasePointerCapture(pointer);
    pointer = null;
  }
  function typeFields() {
    const kind = el("layerKind").value;
    el("layerTextLabel").hidden = kind !== "Text";
    el("layerColor").parentElement.hidden = el(
      "layerMotion",
    ).parentElement.hidden = kind === "Cover";
    el("layerHelp").textContent =
      kind === "Cover"
        ? "Opaque for its entire active interval. Project files include the original footage."
        : "Drag across the viewer to set the position and size.";
  }
  function refresh(selected = -1) {
    cancel();
    const s = scene(),
      item = s.layers[selected];
    list.replaceChildren(
      new Option("New layer", "-1"),
      ...s.layers.map(
        (l, i) =>
          new Option(
            i + 1 + ". " + (l.text && l.kind === "Text" ? l.text : l.kind),
            String(i),
          ),
      ),
    );
    list.value = String(item ? selected : -1);
    el("layerKind").value = item?.kind || "Text";
    el("layerText").value = item?.text || "";
    el("layerColor").value = item?.color || "#ffba83";
    el("layerMotion").value = item?.motion || "None";
    el("layerStart").value = Math.max(
      0,
      item ? item.from - s.start : time(),
    ).toFixed(2);
    el("layerEnd").value =
      item && item.to !== null ? Math.max(0, item.to - s.start).toFixed(2) : "";
    el("saveLayer").hidden = el("deleteLayer").hidden = !item;
    typeFields();
  }
  function settings() {
    const s = scene(),
      kind = el("layerKind").value,
      text = el("layerText").value.trim();
    const from = el("layerStart").valueAsNumber,
      last = el("layerEnd").value;
    const to = last === "" ? null : el("layerEnd").valueAsNumber;
    if (
      !Number.isFinite(from) ||
      from < 0 ||
      from >= duration(s) ||
      (to !== null &&
        (!Number.isFinite(to) || to <= from || to > duration(s) + 0.006))
    )
      throw Error("Choose a layer interval inside the scene.");
    if (kind === "Text" && !text) throw Error("Enter a label first.");
    return {
      kind,
      text,
      from: s.start + from,
      to: to === null ? null : s.start + to,
      color: el("layerColor").value,
      motion: kind === "Cover" ? "None" : el("layerMotion").value,
    };
  }
  function apply(bounds) {
    const s = scene(),
      i = Number(list.value),
      old = s.layers[i];
    const item = { ...old, ...bounds, ...settings() };
    if (old) s.layers[i] = item;
    else s.layers.push(item);
    refresh(old ? i : s.layers.length - 1);
    changed();
  }
  function action(fn) {
    return (e) => {
      if (locked()) return;
      try {
        fn(e);
      } catch (err) {
        cancel();
        notify(err.message);
      }
    };
  }
  list.onchange = () => refresh(Number(list.value));
  el("layerKind").onchange = () => {
    if (Number(list.value) < 0 && el("layerKind").value === "Cover") {
      el("layerStart").value = 0;
      el("layerEnd").value = "";
    }
    typeFields();
  };
  el("saveLayer").onclick = action(() => apply({}));
  el("deleteLayer").onclick = action(() => {
    scene().layers.splice(Number(list.value), 1);
    refresh();
    changed();
  });
  el("placeLayer").onclick = action(() => {
    if (!scene().video && !scene().card)
      throw Error("Add footage or a title card first.");
    settings();
    armed = true;
    canvas.classList.add("drawing");
    el("layerHelp").textContent = "Drag in the viewer. Press Escape to cancel.";
  });
  function point(e) {
    const r = canvas.getBoundingClientRect(),
      clip = (n) => Math.max(0, Math.min(1, n));
    return {
      x: clip((e.clientX - r.left) / r.width),
      y: clip((e.clientY - r.top) / r.height),
    };
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (!armed || locked() || e.button !== 0) return;
    e.preventDefault();
    start = point(e);
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!start || pointer !== e.pointerId) return;
    const p = point(e);
    box.hidden = false;
    Object.assign(box.style, {
      left: Math.min(start.x, p.x) * 100 + "%",
      top: Math.min(start.y, p.y) * 100 + "%",
      width: Math.abs(start.x - p.x) * 100 + "%",
      height: Math.abs(start.y - p.y) * 100 + "%",
    });
  });
  canvas.addEventListener(
    "pointerup",
    action((e) => {
      if (!start || pointer !== e.pointerId) return;
      const p = point(e),
        q = start,
        s = scene(),
        v = el("video");
      cancel();
      if (Math.hypot(p.x - q.x, p.y - q.y) < 0.012)
        throw Error("Drag a larger area in the viewer.");
      const vw = s.card ? 1280 : v.videoWidth,
        vh = s.card ? 720 : v.videoHeight;
      const view = s.card
        ? { x: 0, y: 0, w: vw, h: vh }
        : viewport(s, time(), vw, vh);
      apply({
        x: (view.x + q.x * view.w) / vw,
        y: (view.y + q.y * view.h) / vh,
        x2: (view.x + p.x * view.w) / vw,
        y2: (view.y + p.y * view.h) / vh,
      });
    }),
  );
  canvas.addEventListener("pointercancel", cancel);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && armed) {
      cancel();
      typeFields();
    }
  });
  function describe(event) {
    if (
      !event.label.startsWith("click ") ||
      ![event.x, event.y].every(Number.isFinite)
    )
      throw Error("Select a recorded click first.");
    const s = scene(),
      x = Math.max(0.01, Math.min(0.66, event.x)),
      y = Math.max(0.01, Math.min(0.88, event.y + 0.025));
    const text = event.label
      .replace(/^click\s+/, "")
      .split(" >> ")
      .at(-1)
      .replace(/^\w+={1,2}/, "");
    s.layers.push({
      kind: "Text",
      text,
      color: "#fff1cc",
      motion: "Fade",
      from: s.start + event.at,
      to: s.start + Math.min(duration(s), event.at + 2),
      x,
      y,
      x2: x + 0.32,
      y2: y + 0.08,
    });
    open();
    refresh(s.layers.length - 1);
    changed();
    el("layerText").focus();
  }
  return { refresh, cancel, describe };
}
