# ABC Import (Local) — MuseScore 4 Plugin

A zero-dependency MuseScore 4 plugin that converts and imports **ABC notation** directly into MuseScore using the bundled `abc2xml.js` MusicXML 4.0 converter (`v1.0`). No internet connection, Python, or external tools required.

![ABC Import (Local) Dialog](screenshot.png)

---

## Features

* **One-click conversion & import:** Select an `.abc` file to convert to MusicXML and open directly in MuseScore—the plugin stays open so you can import multiple files in a row.
* **Built-in ABC editor:** Create (`New`), `Load…`, edit, `Save`, and `Convert and Import` ABC notation directly inside the dialog.
* **Configurable overwrite handling:** A global **"Overwrite existing MusicXML file"** checkbox (enabled by default) controls whether existing `.musicxml` files are overwritten automatically or saved with an incremented numeric suffix (`-1`, `-2`, …).
* **Cross-platform:** Works on Windows, macOS, and Linux using MuseScore's native `FileIO` and `readScore()` APIs.
* **Local & self-contained:** Powered by `abc2xml.js` (`v1.0`), a pure JavaScript ABC-to-MusicXML 4.0 converter.

---

## Installation

1. Download or clone this repository into a subfolder of your MuseScore 4 Plugins folder:
   * **Windows:** `%USERPROFILE%\Documents\MuseScore4\Plugins\abc-import-local\`
   * **macOS:** `~/Documents/MuseScore4/Plugins/abc-import-local/`
   * **Linux:** `~/Documents/MuseScore4/Plugins/abc-import-local/`
2. Ensure both `abc-import-local.qml` and `abc2xml.js` (plus any icon/thumbnail file) are in the same folder.
3. Open **MuseScore 4** and go to **Plugins → Plugin Manager**.
4. Check the box next to **ABC Import (Local)** and click **OK**.

---

## Usage

Open the plugin via **Plugins → ABC Import (Local)**.

### Quick Import (File)

1. Click **Convert and Import ABC File...**
2. Choose an `.abc` (or `.txt`) file.
3. The plugin converts it to a `.musicxml` file in the same folder and opens it in MuseScore.

### ABC Editor Workflow

1. Click **New** to start from a blank buffer, or **Load…** to open an existing `.abc` file.
2. Edit your ABC notation as needed.
3. Click **Save** to write back to the loaded file (or choose a filename if untitled, defaulting to `Untitled.abc`).
4. Click **Convert and Import** to generate the MusicXML file and open it in MuseScore.

### Overwrite Behavior

* **Checked (default):** Automatically overwrites an existing `.musicxml` file of the same name.
* **Unchecked:** Automatically appends an incrementing suffix (`filename-1.musicxml`, `filename-2.musicxml`, …) so no existing file is overwritten.

---

## Supported ABC Notation (`abc2xml.js` v1.0)

* **Headers & Metadata:** `T:` (title/subtitle), `C:` (composer), `R:` (rhythm/subtitle), `Q:` (tempo text & metronome), `M:` (meter), `L:` (unit note length, including per-voice and mid-measure changes), `K:` (key signatures & modes), `Z:`, `N:`, `O:`, `S:`, `B:`, `W:`.
* **Notes, Rhythm & Harmony:** Accidentals, octaves, rests (`z`, `x`), chords (`[CEG]`, including bracketed duration/tie handling), broken rhythms (`>`, `<`), extended tuplets (`(p:q:r`), grace notes, ties, beaming, and chord symbols.
* **Slurs & Articulations:** Nested and cross-barline slurs, dynamics, crescendo/diminuendo wedges, staccato, accents, tenuto, fermatas, ornaments, bowings, and user-defined macros (`U:`).
* **Lyrics:** Multi-verse `w:` lyric alignment across measures, including barline (`|`) sync, hyphens, melismas (`_`), and skips (`*`).
* **Voices & Staves:** Multiple voices, `%%score` grouping (before or after `K:`), grand-staff splitting (`{ ... | ... }`), bare clef keywords (e.g., `V:3 bass`), and per-staff MusicXML voice numbering (`1`–`4` on staff 1, `5`–`8` on staff 2).
* **Structure & Repeats:** Barlines (`|`, `||`, `|]`, `|:`, `:|`), first/second endings (`|1`, `:|2`), pickups/anacrusis, inline voice/meter/key/length/tempo changes, and system breaks.

---

## Versioning

* **Plugin (`abc-import-local.qml`):** `v1.0`
* **Converter (`abc2xml.js`):** `v1.0`

---

## License

This project is released into the public domain under the [CC0 1.0 Universal](LICENSE) license.
