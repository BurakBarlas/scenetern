import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export async function checkAuthoring(browser, address, folder, scenes, ffmpeg) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const file = (name) => path.join(folder, name);
  const status = (text) =>
    page.waitForFunction(
      (text) => document.querySelector("#status").textContent.includes(text),
      text,
    );
  const ready = () =>
    page.waitForFunction(() => !document.querySelector("#save").disabled);
  const ff = (args) => execFileSync(ffmpeg, ["-v", "error", ...args]);
  const set = async (id, value) => {
    await page.locator(id).fill(value);
    await page.locator(id).press("Tab");
  };
  await page.goto(address);
  await page.waitForSelector("#emptyImport");
  await page
    .locator("#appendFiles")
    .setInputFiles([file("red.mp4"), file("lime.mp4")]);
  await status("Imported 2 scenes.");
  assert.equal(await page.locator(".story-clip").count(), 2);
  const merge = {
    ...scenes[0],
    title: "Evidence",
    events: [{ at: 0.05, label: "click button==Inspect", x: 0.5, y: 0.5 }],
  };
  await writeFile(
    file("merge.json"),
    JSON.stringify({ format: "scenetern-scenes", version: 2, scenes: [merge] }),
  );
  await page.locator("#appendFiles").setInputFiles(file("merge.json"));
  await status("Imported 1 scene.");
  await page.click("#tab-Layers");
  const box = await page.locator("#canvas").boundingBox();
  async function draw(kind, x, y) {
    await page.selectOption("#layerList", "-1");
    await page.selectOption("#layerKind", kind);
    await page.click("#placeLayer");
    await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
    await page.mouse.down();
    await page.mouse.move(
      box.x + box.width * (x + 0.15),
      box.y + box.height * (y + 0.14),
      { steps: 6 },
    );
    await page.mouse.up();
  }
  await draw("Cover", 0.1, 0.12);
  await draw("Cover", 0.7, 0.15);
  await draw("Arrow", 0.3, 0.25);
  await page.click("#tab-Clicks");
  await page.click("#describeClick");
  await page.waitForFunction(
    () => document.querySelector("#layerText").value === "Inspect",
  );
  await page.click("#tab-Narration");
  for (const [control, name, hz, length] of [
    ["#musicFile", "music", 660, 0.1],
    ["#audioFile", "voice", 440, 0.5],
  ]) {
    ff([
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=" + hz + ":duration=" + length,
      "-ar",
      "48000",
      file(name + ".wav"),
    ]);
    await page.locator(control).setInputFiles(file(name + ".wav"));
    if (name === "music")
      await page.waitForFunction(
        () => document.querySelector("#musicName").textContent === "music.wav",
      );
    else await status("Voice saved");
    await ready();
  }
  await page.locator("#musicGain").evaluate((el) => {
    el.value = 50;
    el.dispatchEvent(new Event("change"));
  });
  await page.click("#addCard");
  await page.waitForFunction(
    () => document.querySelector("#title").value === "Title card",
  );
  await set("#title", "Scene guide");
  await set("#cardBody", "Review the original evidence.");
  await set("#end", "1");
  await page.selectOption("#enter", "Rise");
  await page.selectOption("#exit", "Fade");
  const saved = page.waitForEvent("download");
  await page.click("#save");
  await (await saved).saveAs(file("edited.json"));
  const project = JSON.parse(await readFile(file("edited.json"), "utf8"));
  assert.deepEqual(
    project.scenes.map((s) => s.title),
    ["red", "lime", "Evidence", "Scene guide"],
  );
  const evidence = project.scenes[2];
  assert.deepEqual(
    evidence.layers.map((l) => l.kind),
    ["Cover", "Cover", "Arrow", "Text"],
  );
  assert.equal(evidence.layers[3].from, 0.05);
  assert.equal(evidence.musicGain, 0.5);
  assert.match(evidence.music, /^data:audio/);
  assert.equal(project.scenes[3].card.body, "Review the original evidence.");
  await page.locator("#open").setInputFiles(file("edited.json"));
  await status("Project opened.");
  await page.click("#export");
  await page.waitForFunction(
    () => !document.querySelector("#export").disabled,
    null,
    { timeout: 120000 },
  );
  assert.match(await page.locator("#status").innerText(), /MP4 ready/);
  const downloaded = page.waitForEvent("download");
  await page.click("#download");
  const movie = file("edited.mp4");
  await (await downloaded).saveAs(movie);
  const frame = (t) =>
    ff([
      "-ss",
      String(t),
      "-i",
      movie,
      "-frames:v",
      "1",
      "-vf",
      "scale=320:180,format=rgb24",
      "-f",
      "rawvideo",
      "-",
    ]);
  const masked = frame(1.25);
  const pixel = (image, x, y) => [
    ...image.subarray(3 * (320 * y + x), 3 * (320 * y + x) + 3),
  ];
  for (const [x, y] of [
    [56, 34],
    [248, 40],
  ]) {
    const actual = pixel(masked, x, y);
    assert.ok(
      actual.every((n, i) => Math.abs(n - [25, 30, 35][i]) < 10),
      "Mask pixel: " + actual,
    );
  }
  assert.ok(pixel(masked, 15, 15)[0] > 200);
  const card = frame(2);
  assert.ok(
    Array.from(card).filter((n) => n > 205).length > 350,
    "Title card contains readable foreground pixels.",
  );
  const samples = ff([
    "-ss",
    "1.15",
    "-i",
    movie,
    "-t",
    "0.25",
    "-vn",
    "-ac",
    "1",
    "-ar",
    "48000",
    "-f",
    "s16le",
    "-",
  ]);
  function energy(hz) {
    let sin = 0,
      cos = 0;
    const count = samples.length / 2;
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * hz * i) / 48000,
        amplitude = samples.readInt16LE(2 * i);
      sin += amplitude * Math.sin(angle);
      cos += amplitude * Math.cos(angle);
    }
    return Math.hypot(sin, cos) / count;
  }
  assert.ok(
    energy(440) > 350 && energy(660) > 200,
    "Expected both tones in exported audio, measured " +
      [energy(440), energy(660)],
  );
  assert.ok(
    ff(["-i", movie, "-t", "0.8", "-map", "0:a:0", "-f", "s16le", "-"]).every(
      (sample) => sample === 0,
    ),
    "Earlier scenes stay silent.",
  );
  assert.deepEqual(errors, []);
  await page.close();
  console.log(
    "Passed: batch import, project merge, two masks, arrow, click label, music mix and animated title survived save/reopen and MP4 export.",
  );
}
