# SceneTern

SceneTern is a local screen recorder and editor for narrated product walkthroughs. Record a workflow in short scenes, use an actual click to time a zoom or a spoken line, and retake a scene when the product changes. Export the finished tour as a chaptered MP4.

**[Watch the SceneTern tutorial (1 min 38 sec)](https://burakbarlas.github.io/scenetern/)**

Follow one recorded click from capture to the final MP4. The tutorial shows how to retake a scene, time a zoom and a spoken line to that click, and review the export. It was recorded and narrated in SceneTern.

[![Open the tutorial showing SceneTern editing the Field Notes walkthrough](docs/editor.png)](https://burakbarlas.github.io/scenetern/)

## Quick start

Tested on Apple silicon macOS with Google Chrome, Node.js 20, npm, Python 3.14 and curl. From the cloned repository, run

```sh
npm run setup
npm start
```

Open the localhost address printed in the terminal. SceneTern starts at port 8768 and tries the next port if it is occupied. For your first edit, choose **Open example**, then **Preview scene**. The included *Field Notes* tour opens a fictional garden observation. Its clip, voice track and replayable page are included.

For locally generated English narration, install the optional Kokoro model and voices once (about 337 MiB).

```sh
npm run setup:voice
```

The installer verifies both release assets by SHA-256. In the editor, change the scene script and choose **Generate scene voice**. Microphone recording, audio uploads and playback of the sample narration work without the model download. [Kokoro model release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0)

## Make a walkthrough

1. **Capture a scene.** Choose **Record scene** to share a product tab or screen, or **Replace clip** to import footage. For a repeatable take, enter a starting URL and steps under **Repeatable browser recording**. **Before recording** sets the page state. **Record these steps** performs the interactions in a fresh Chrome session. For a signed-in workflow, manually share the signed-in tab.
2. **Direct the viewer.** Trim the clip, add a reading hold, and select a recorded action. **Zoom at action** sets the camera target and entry time. Adjust the magnification and hold, then choose **Apply zoom**. Manual zooms take priority over motion analysis.
3. **Time the narration.** Record or upload audio for each scene, or generate a local voice from its script. **Insert voice cue** copies a selected action’s timestamp into the script. To time several lines, start each with an offset such as `2.50s  Open the field note.`
4. **Save and export.** Use **Save project** for a portable `.scenetern.json` file containing the clips, audio, scripts and recording steps. **Open project** also reads legacy Termways Studio JSON and HTML projects. Browser autosave is specific to the localhost address. Choose **Play project** to preview, then **Export MP4** and **Review last export** to check the encoded file. Exports support 720p and 1080p at 30 fps, with scene names as chapters. SRT and narration scripts are available as separate downloads.

### Repeatable recording example

Paste these lines into **Recorded steps** on the included example. The time before a step is measured from the beginning of the take. SceneTern waits for the target and saves the time the interaction actually occurred.

```text
0.80 click | button==Read field note
show | text=The pear tree shades
hold | 5
```

Use `show`, `click`, `scroll` and `hold` to direct the recording. Use a third column for a form value, as in `fill | textbox=Search | Garden`, `press | textbox=Search | Enter`, or `select | combobox=Season | Summer`. Targets accept text, CSS selectors, or accessible roles and names. Use `==` for an exact match and `>>` to scope a target. Recording steps act on the chosen website.

## Development

The browser editor lives in `src/`. The Python companion in `local/` serves the editor on loopback, runs Playwright Core for repeatable takes, and uses FFmpeg to render, mix and verify the final MP4. Kokoro ONNX handles optional speech synthesis. Saved projects embed media and the URLs and form values used in a recipe.

```sh
npm run build       # Build the browser app into dist/
npm run test:cuts   # Import a legacy project and check every frame across two cuts
```

Serving `dist/` alone enables browser capture, editing and browser-native export. Use `npm start` for repeatable takes, generated narration and the verified local MP4 renderer. On a machine with the runtime installed, the standalone converter also accepts `.venv/bin/python convert.py input.webm output.mp4`.

## License

SceneTern is licensed under the [MIT License](LICENSE). The third-party packages and optional model files retain their upstream licenses. [Playwright](https://github.com/microsoft/playwright) · [Kokoro ONNX](https://github.com/thewh1teagle/kokoro-onnx) · [Kokoro model card](https://huggingface.co/hexgrad/Kokoro-82M) · [imageio-ffmpeg](https://github.com/imageio/imageio-ffmpeg)
