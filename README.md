# SceneTern

SceneTern is a local screen recorder and editor for narrated product walkthroughs. Record a workflow in short scenes, use an actual click to time a zoom or a spoken line, and retake a scene when the product changes. Export the finished tour as a chaptered MP4.

**[Watch the SceneTern editor walkthrough (1:12)](https://burakbarlas.github.io/scenetern/)**

Follow the Field Notes example through the editor. Label a recorded click, cover a private detail, reorder a chapter card, audition a Chatterbox narrator, and review the exported MP4. The walkthrough was recorded and exported with SceneTern.

[![SceneTern editing a click label in the Field Notes example](docs/editor.png)](https://burakbarlas.github.io/scenetern/)

## Quick start

Tested on Apple silicon macOS with Google Chrome, Node.js 20, npm, Python 3.14 and curl. From the cloned repository, run

```sh
npm run setup
npm start
```

Open the localhost address printed in the terminal. SceneTern starts at port 8768 and tries the next port if it is occupied. For your first edit, choose **Open example**, then press the play button below the viewer. The included *Field Notes* tour opens a fictional garden observation. Its clip, voice track and replayable page are included.

For locally generated English narration, install the optional Kokoro model and voices once (about 337 MiB).

```sh
npm run setup:voice
```

The installer verifies both release assets by SHA-256. In the editor, change the scene script and choose **Generate scene voice**. Microphone recording, audio uploads and playback of the sample narration work without the model download. [Kokoro model release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0)

### Chatterbox narration

For a more expressive English narrator, install [uv](https://docs.astral.sh/uv/) and run the following command from the repository. The installer creates a dedicated Python 3.11 environment and downloads about 3 GiB of English model weights. Once installed, speech generation runs locally using the selected narrator.

```sh
npm run setup:chatterbox
```

Select a scene, open the **Audio** inspector, and select **Chatterbox · English** under **Voice engine**. Choose **Heart** or **Bella** for a woman’s voice, **Michael** for a man’s voice, or **Original narrator** for the bundled Chatterbox speaker. Each scene saves its choice. Heart, Bella and Michael use locally synthesized Kokoro reference recordings as voice prompts for Chatterbox. **Expression** adjusts its delivery. Click **Preview voice** for an immediate sample at the default setting. To audition a different delivery or hear a product name, change the expression or the **Voice test text** and preview again. The test player is separate from the scene soundtrack. Choose **Generate scene voice** when you are ready to narrate the scene script. You can use timed lines with either engine. A successful take replaces that scene’s audio and extends its end hold if needed. The portable project includes the generated audio and the engine settings. [Chatterbox source](https://github.com/resemble-ai/chatterbox)

## Editing workspace

Click a clip in the **Project** timeline to move the playhead to that moment. The filmstrip shows the scene order and the green waveform shows the voice track. Drag a scene onto another clip to reorder the sequence with its narration. **Move earlier** and **Move later** do the same from the media browser.

Use the viewer’s play button or press **Space** to play or pause from the playhead. With focus outside a control, the left and right arrows step one frame. Choose **Scene detail** to inspect the selected scene’s zooms and recorded clicks. The two panel buttons beside the SceneTern logo give the viewer more room.

## Make a walkthrough

1. **Capture a scene.** Open the **Video** inspector and choose **Record scene** to share a product tab or screen, or **Replace clip** to import footage. For a repeatable take, enter a starting URL and steps under **Repeatable browser recording**. **Before recording** sets the page state. **Record these steps** performs the interactions in a fresh Chrome session. For a signed-in workflow, manually share the signed-in tab.
2. **Direct the viewer.** Trim the clip and add a reading hold under **Video**, then select a recorded action under **Actions**. **Zoom at action** sets the camera target and entry time. Adjust the magnification and hold, then choose **Apply zoom**. Manual zooms take priority over motion analysis. Click the scene timeline to seek across the filmstrip, voice waveform, zoom intervals, and click markers.
3. **Time the narration.** Record or upload audio for each scene, or generate a local voice from its script. **Insert voice cue** copies a selected action’s timestamp into the script. To time several lines, start each with an offset such as `2.50s  Open the field note.`
4. **Save and export.** Use **Save project** for a portable `.scenetern.json` file containing the clips, audio, scripts and recording steps. **Open project** also reads legacy Termways Studio JSON and HTML projects. Browser autosave is specific to the localhost address. Choose **Playback → Play project** to preview, then **Export MP4** and **Review last export** to check the encoded file. Exports support 720p and 1080p at 30 fps, with scene names as chapters. SRT and narration scripts are available as separate downloads.

### Assemble and mark up a tour

Use **Import clips** in the scene browser to append multiple video files or the scenes of another saved project. Drag scenes into order. Add a **Title card** for a chapter heading, then edit its text, background and duration in the inspector. Video scenes and title cards both support entrance and exit motion.

In **Layers**, choose text, an arrow, a line, an outline or a privacy cover. Set its timing, click **Draw in viewer** and drag over the footage. Layers follow the source as the camera zooms. You can place multiple covers on one scene. For a caption attached to an interaction, select a recorded click in **Actions** and choose **Add click label**. Edit the resulting text and timing in Layers.

In **Audio**, import background music and set its level alongside the scene’s voice. The music loops to the end of that scene. Save the project to keep the layers, title cards and audio editable. Privacy covers are rendered into the exported video. Editable projects embed the original source clips, so share the rendered video when the source contains private information.

### Repeatable recording example

Paste these lines into **Recorded steps** on the included example. The time before a step is measured from the beginning of the take. SceneTern waits for the target and saves the time the interaction actually occurred.

```text
0.80 click | button==Read field note
show | text=The pear tree shades
hold | 5
```

Use `show`, `click`, `scroll` and `hold` to direct the recording. Use a third column for a form value, as in `fill | textbox=Search | Garden`, `press | textbox=Search | Enter`, or `select | combobox=Season | Summer`. Targets accept text, CSS selectors, or accessible roles and names. Use `==` for an exact match and `>>` to scope a target. Recording steps act on the chosen website.

## Development

The browser editor lives in `src/`. The Python companion in `local/` serves the editor on loopback, runs Playwright Core for repeatable takes, and uses FFmpeg to render, mix and verify the final MP4. Kokoro ONNX and Chatterbox provide optional local speech synthesis. Saved projects embed media and the URLs and form values used in a recipe.

```sh
npm run build       # Build the browser app into dist/
npm run test:cuts   # Check legacy cuts, editing, privacy covers and audio timing in exported video
```

Serving `dist/` alone enables browser capture, editing and browser-native export. Use `npm start` for repeatable takes, generated narration and the verified local MP4 renderer. On a machine with the runtime installed, the standalone converter also accepts `.venv/bin/python convert.py input.webm output.mp4`.

## License

SceneTern is licensed under the [MIT License](LICENSE). The third-party packages and optional model files retain their upstream licenses. [Playwright](https://github.com/microsoft/playwright) · [Kokoro ONNX](https://github.com/thewh1teagle/kokoro-onnx) · [Kokoro model card](https://huggingface.co/hexgrad/Kokoro-82M) · [imageio-ffmpeg](https://github.com/imageio/imageio-ffmpeg)
