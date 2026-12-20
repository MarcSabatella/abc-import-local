/**
 * abc2xml.js - Offline ABC notation to MusicXML 4.0 converter for MuseScore 4
 *
 * Usage (from QML):
 *   import "abc2xml.js" as Abc2Xml
 *   var xml = Abc2Xml.convert(abcText);
 *   var ver = Abc2Xml.VERSION;
 *
 * Note for MuseScore 4 QML loader:
 *   Keep top-level `var` and `function` declarations (no ES module exports).
 *
 * Supported ABC features (v0.3.1):
 *   - Multi-voice & grand staves (V:, %%score, %%staves, treble + bass clef)
 *   - Chord symbols ("C", "Dm7", "G/B", etc.) -> MusicXML <harmony>
 *   - Slash notation (stemless / stemmed beat slashes via notehead="slash")
 *   - Simultaneous chords ([AC]), ties (-), grace notes ({g}, {/g})
 *   - Headers: T:, C:, M:, L:, K:, m: (macros)
 *   - Mid-score changes: standalone and inline [M:...], [K:...], [L:...]
 *   - Anacrusis / pickup detection (measure 0, implicit="yes")
 *   - 1st/2nd volta endings ([1, [2, |1, |2) and repeat barlines (|:, :|)
 *   - Slurs (( ... )), lyrics (w:), articulations (., !fermata!, !>!, !tenuto!, !marcato!)
 *   - System breaks ($) and %%begintext staff text
 */

var VERSION = "0.3.1";
var DIVISIONS = 480;

var KEY_FIFTHS = {
    "C": 0, "G": 1, "D": 2, "A": 3, "E": 4, "B": 5, "F#": 6, "C#": 7,
    "F": -1, "Bb": -2, "Eb": -3, "Ab": -4, "Db": -5, "Gb": -6, "Cb": -7,
    "Am": 0, "Em": 1, "Bm": 2, "F#m": 3, "C#m": 4, "G#m": 5, "D#m": 6, "A#m": 7,
    "Dm": -1, "Gm": -2, "Cm": -3, "Fm": -4, "Bbm": -5, "Ebm": -6, "Abm": -7,
    "Cmajor": 0, "Gmajor": 1, "Dmajor": 2, "Amajor": 3, "Emajor": 4, "Bmajor": 5,
    "Fmajor": -1, "Bbmajor": -2, "Ebmajor": -3, "Abmajor": -4, "Dbmajor": -5,
    "Aminor": 0, "Eminor": 1, "Bminor": 2, "Dminor": -1, "Gminor": -2, "Cminor": -3,
    "Ddor": 0, "Ador": -1, "Edor": 1, "Gdor": -2, "Cdor": -3, "Bdor": 2,
    "Gmix": 0, "Dmix": 1, "Amix": 2, "Cmix": -1, "Fmix": -2, "Emix": 3,
    "Ephr": 0, "Aphr": -1, "Bphr": 1, "Flyn": 0, "Glyd": 1
};

var FIFTHS_ACC = [
    ["F", "C", "G", "D", "A", "E", "B"],
    ["B", "E", "A", "D", "G", "C", "F"]
];

function xmlEscape(s) {
    return String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function parseKeySpec(spec) {
    var s = String(spec || "C").trim();
    var clef = "";
    var clefMatch = /\bclef\s*=\s*(\S+)/i.exec(s);
    if (clefMatch) {
        clef = clefMatch[1].toLowerCase();
        s = s.replace(clefMatch[0], "").trim();
    }
    var token = s.split(/\s+/)[0] || "C";
    var norm = token.replace(/maj$/i, "").replace(/min$/i, "m");
    var fifths = 0;
    if (KEY_FIFTHS.hasOwnProperty(norm)) {
        fifths = KEY_FIFTHS[norm];
    } else if (KEY_FIFTHS.hasOwnProperty(token)) {
        fifths = KEY_FIFTHS[token];
    } else {
        var k = norm.charAt(0).toUpperCase() + norm.slice(1);
        if (KEY_FIFTHS.hasOwnProperty(k)) fifths = KEY_FIFTHS[k];
    }
    return { fifths: fifths, clef: clef, raw: token };
}

function buildKeyAccMap(fifths) {
    var map = {};
    if (fifths > 0) {
        for (var i = 0; i < Math.min(fifths, 7); i++) map[FIFTHS_ACC[0][i]] = 1;
    } else if (fifths < 0) {
        for (var j = 0; j < Math.min(-fifths, 7); j++) map[FIFTHS_ACC[1][j]] = -1;
    }
    return map;
}

function parseMeterSpec(spec) {
    var s = String(spec || "4/4").trim();
    if (s === "C" || s === "c") return { num: 4, den: 4 };
    if (s === "C|" || s === "c|") return { num: 2, den: 2 };
    var m = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
    if (m) return { num: parseInt(m[1], 10), den: parseInt(m[2], 10) };
    return { num: 4, den: 4 };
}

function parseUnitLen(spec) {
    var s = String(spec || "1/8").trim();
    var m = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
    if (m) return { num: parseInt(m[1], 10), den: parseInt(m[2], 10) };
    return { num: 1, den: 8 };
}

function parseDurationFactor(durStr) {
    if (!durStr) return { num: 1, den: 1 };
    var m = /^(\d*)(\/+)?(\d*)$/.exec(durStr);
    if (!m) return { num: 1, den: 1 };
    var num = m[1] ? parseInt(m[1], 10) : 1;
    var slashes = m[2] ? m[2].length : 0;
    var den = 1;
    if (slashes > 0) {
        den = m[3] ? parseInt(m[3], 10) : Math.pow(2, slashes);
    }
    return { num: num, den: den };
}

function durationToDivs(unitNum, unitDen, facNum, facDen) {
    var beats = (unitNum * facNum * 4) / (unitDen * facDen);
    return Math.max(1, Math.round(beats * DIVISIONS));
}

function divsToTypeAndDots(divs) {
    var table = [
        { d: 1920, t: "whole", dots: 0 },
        { d: 1440, t: "half", dots: 1 },
        { d: 960,  t: "half", dots: 0 },
        { d: 720,  t: "quarter", dots: 1 },
        { d: 480,  t: "quarter", dots: 0 },
        { d: 360,  t: "eighth", dots: 1 },
        { d: 240,  t: "eighth", dots: 0 },
        { d: 180,  t: "16th", dots: 1 },
        { d: 120,  t: "16th", dots: 0 },
        { d: 90,   t: "32nd", dots: 1 },
        { d: 60,   t: "32nd", dots: 0 },
        { d: 30,   t: "64th", dots: 0 }
    ];
    for (var i = 0; i < table.length; i++) {
        if (Math.abs(divs - table[i].d) <= 8) return { type: table[i].t, dots: table[i].dots };
    }
    if (divs >= 1600) return { type: "whole", dots: 0 };
    if (divs >= 800) return { type: "half", dots: 0 };
    if (divs >= 380) return { type: "quarter", dots: 0 };
    if (divs >= 190) return { type: "eighth", dots: 0 };
    if (divs >= 95) return { type: "16th", dots: 0 };
    return { type: "32nd", dots: 0 };
}

function buildHarmonyXml(chordText) {
    var s = String(chordText || "").trim();
    if (!s) return "";
    var slashParts = s.split("/");
    var main = slashParts[0].trim();
    var bass = slashParts.length > 1 ? slashParts[1].trim() : "";

    var rm = /^([A-Ga-g])([#b]?)(.*)$/.exec(main);
    if (!rm) {
        return "      <direction placement=\"above\"><direction-type><words>" + xmlEscape(s) + "</words></direction-type></direction>\n";
    }
    var rootStep = rm[1].toUpperCase();
    var rootAlter = rm[2] === "#" ? 1 : (rm[2] === "b" ? -1 : 0);
    var suffix = (rm[3] || "").trim();

    var kind = "major";
    if (/^(m|min|-)(?!aj)/i.test(suffix)) {
        if (/7/.test(suffix)) kind = "minor-seventh";
        else if (/6/.test(suffix)) kind = "minor-sixth";
        else if (/9/.test(suffix)) kind = "minor-ninth";
        else kind = "minor";
    } else if (/maj7|ma7|Δ7|Δ/i.test(suffix)) {
        kind = "major-seventh";
    } else if (/maj9|ma9/i.test(suffix)) {
        kind = "major-ninth";
    } else if (/dim7|o7/i.test(suffix)) {
        kind = "diminished-seventh";
    } else if (/dim|o/i.test(suffix)) {
        kind = "diminished";
    } else if (/aug|\+/i.test(suffix)) {
        kind = "augmented";
    } else if (/sus4/i.test(suffix)) {
        kind = "suspended-fourth";
    } else if (/sus2/i.test(suffix)) {
        kind = "suspended-second";
    } else if (/7/.test(suffix)) {
        kind = "dominant";
    } else if (/6/.test(suffix)) {
        kind = "major-sixth";
    } else if (/9/.test(suffix)) {
        kind = "dominant-ninth";
    }

    var xml = "      <harmony>\n";
    xml += "        <root>\n";
    xml += "          <root-step>" + rootStep + "</root-step>\n";
    if (rootAlter !== 0) xml += "          <root-alter>" + rootAlter + "</root-alter>\n";
    xml += "        </root>\n";
    xml += "        <kind text=\"" + xmlEscape(suffix) + "\">" + kind + "</kind>\n";
    if (bass) {
        var bm = /^([A-Ga-g])([#b]?)/.exec(bass);
        if (bm) {
            xml += "        <bass>\n";
            xml += "          <bass-step>" + bm[1].toUpperCase() + "</bass-step>\n";
            if (bm[2] === "#") xml += "          <bass-alter>1</bass-alter>\n";
            else if (bm[2] === "b") xml += "          <bass-alter>-1</bass-alter>\n";
            xml += "        </bass>\n";
        }
    }
    xml += "      </harmony>\n";
    return xml;
}

function parseLyricLine(wText) {
    var tokens = [];
    var s = String(wText || "").trim();
    if (!s) return tokens;

    var rawParts = s.split(/\s+/);
    for (var i = 0; i < rawParts.length; i++) {
        var part = rawParts[i];
        if (part === "|") continue;
        if (part === "*") { tokens.push({ type: "skip" }); continue; }
        if (part === "_") { tokens.push({ type: "extend" }); continue; }
        var sub = part.split("-");
        for (var j = 0; j < sub.length; j++) {
            var syl = sub[j].replace(/~/g, " ").replace(/\\-/g, "-");
            if (syl === "") {
                if (j < sub.length - 1) tokens.push({ type: "skip" });
                continue;
            }
            var syllabic = "single";
            if (sub.length > 1) {
                if (j === 0) syllabic = "begin";
                else if (j === sub.length - 1) syllabic = "end";
                else syllabic = "middle";
            }
            tokens.push({ type: "syl", text: syl, syllabic: syllabic });
        }
    }
    return tokens;
}

function applyMacros(line, macros) {
    var out = line;
    for (var key in macros) {
        if (!macros.hasOwnProperty(key)) continue;
        var val = macros[key];
        var esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        var re = new RegExp(esc, "g");
        out = out.replace(re, val);
    }
    return out;
}

function tokenizeMusicLine(line) {
    var tokens = [];
    var i = 0;
    var n = line.length;

    while (i < n) {
        var ch = line[i];

        if (ch === " " || ch === "\t") { i++; continue; }

        // Inline fields [M:...], [K:...], [L:...], [V:...]
        if (ch === "[" && i + 2 < n && line[i + 2] === ":") {
            var closeIdx = line.indexOf("]", i);
            if (closeIdx !== -1) {
                var fld = line[i + 1];
                var val = line.substring(i + 3, closeIdx).trim();
                if (fld === "M" || fld === "K" || fld === "L" || fld === "V") {
                    tokens.push({ type: "field", field: fld, value: val });
                }
                i = closeIdx + 1;
                continue;
            }
        }

        // Decorations !...! or +...+
        if (ch === "!" || ch === "+") {
            var endDec = line.indexOf(ch, i + 1);
            if (endDec !== -1) {
                var decName = line.substring(i + 1, endDec).trim().toLowerCase();
                tokens.push({ type: "dec", value: decName });
                i = endDec + 1;
                continue;
            }
        }

        if (ch === ".") {
            tokens.push({ type: "dec", value: "staccato" });
            i++;
            continue;
        }

        // Grace notes {g} or {/g}
        if (ch === "{") {
            var endBrace = line.indexOf("}", i + 1);
            if (endBrace !== -1) {
                var gBody = line.substring(i + 1, endBrace).trim();
                var slashed = false;
                if (gBody.charAt(0) === "/") {
                    slashed = true;
                    gBody = gBody.substring(1);
                }
                tokens.push({ type: "grace", slashed: slashed, body: gBody });
                i = endBrace + 1;
                continue;
            }
        }

        // Barlines & volta endings
        if (ch === "|" || ch === ":" || (ch === "[" && i + 1 < n && (line[i + 1] === "|" || line[i + 1] === "1" || line[i + 1] === "2"))) {
            var barStr = "";
            while (i < n && (line[i] === "|" || line[i] === ":" || line[i] === "[" || line[i] === "]")) {
                barStr += line[i];
                i++;
                if (barStr === "[|" || barStr === "|]" || barStr === "||" || barStr === "|:" || barStr === ":|" || barStr === ":||:" || barStr === "::") {
                    break;
                }
            }
            if (i < n && (line[i] === "1" || line[i] === "2")) {
                barStr += line[i];
                i++;
            }
            tokens.push({ type: "bar", value: barStr });
            continue;
        }

        // Slur start or tuplet (2 .. (9
        if (ch === "(") {
            if (i + 1 < n && line[i + 1] >= "2" && line[i + 1] <= "9") {
                tokens.push({ type: "tuplet", n: parseInt(line[i + 1], 10) });
                i += 2;
            } else {
                tokens.push({ type: "slurStart" });
                i++;
            }
            continue;
        }

        if (ch === ")") {
            tokens.push({ type: "slurStop" });
            i++;
            continue;
        }

        if (ch === "-") {
            tokens.push({ type: "tie" });
            i++;
            continue;
        }

        // Chord symbols "..."
        if (ch === "\"") {
            var endQ = line.indexOf("\"", i + 1);
            if (endQ !== -1) {
                tokens.push({ type: "chordSym", value: line.substring(i + 1, endQ) });
                i = endQ + 1;
                continue;
            }
        }

        // Simultaneous chord [...]
        if (ch === "[") {
            var endBr = line.indexOf("]", i + 1);
            if (endBr !== -1) {
                var cBody = line.substring(i + 1, endBr);
                i = endBr + 1;
                var cDur = "";
                while (i < n && /[0-9/]/.test(line[i])) {
                    cDur += line[i];
                    i++;
                }
                tokens.push({ type: "chord", body: cBody, dur: cDur });
                continue;
            }
        }

        // Rests z, Z, x
        if (ch === "z" || ch === "Z" || ch === "x") {
            var rDur = "";
            i++;
            while (i < n && /[0-9/]/.test(line[i])) {
                rDur += line[i];
                i++;
            }
            tokens.push({ type: "rest", restChar: ch, dur: rDur });
            continue;
        }

        // Slash notes B (beat/rhythmic slash convention)
        var noteRe = /^(\^\^|\^|__|_|\=)?([A-Ga-g])([,']*)([0-9/]*)/;
        var nm = noteRe.exec(line.substring(i));
        if (nm) {
            tokens.push({
                type: "note",
                acc: nm[1] || "",
                letter: nm[2],
                octMod: nm[3] || "",
                dur: nm[4] || ""
            });
            i += nm[0].length;
            continue;
        }

        if (ch === "$") {
            tokens.push({ type: "break" });
            i++;
            continue;
        }

        i++;
    }
    return tokens;
}

function parsePitch(acc, letter, octMod, keyAcc, measAcc) {
    var step = letter.toUpperCase();
    var isLower = (letter >= "a" && letter <= "g");
    var octave = isLower ? 5 : 4;

    for (var i = 0; i < octMod.length; i++) {
        if (octMod[i] === "'") octave++;
        else if (octMod[i] === ",") octave--;
    }

    var pitchKey = step + octave;
    var alter = 0;
    var accidentalTag = "";

    if (acc === "^^") { alter = 2; accidentalTag = "double-sharp"; measAcc[pitchKey] = alter; }
    else if (acc === "^") { alter = 1; accidentalTag = "sharp"; measAcc[pitchKey] = alter; }
    else if (acc === "__") { alter = -2; accidentalTag = "flat-flat"; measAcc[pitchKey] = alter; }
    else if (acc === "_") { alter = -1; accidentalTag = "flat"; measAcc[pitchKey] = alter; }
    else if (acc === "=") { alter = 0; accidentalTag = "natural"; measAcc[pitchKey] = alter; }
    else if (measAcc.hasOwnProperty(pitchKey)) { alter = measAcc[pitchKey]; }
    else if (keyAcc.hasOwnProperty(step)) { alter = keyAcc[step]; }

    return { step: step, octave: octave, alter: alter, accidental: accidentalTag };
}

function renderSingleNoteXml(p, divs, options) {
    var isGrace = options && options.grace;
    var isChord = options && options.chord;
    var isSlash = options && options.slash;
    var staffNum = (options && options.staff) ? options.staff : 1;
    var voiceNum = (options && options.voice) ? options.voice : 1;
    var td = isGrace ? { type: "eighth", dots: 0 } : divsToTypeAndDots(divs);

    var xml = "      <note>\n";
    if (isGrace) {
        xml += options.slashed ? "        <grace slash=\"yes\"/>\n" : "        <grace/>\n";
    }
    if (isChord) {
        xml += "        <chord/>\n";
    }
    xml += "        <pitch>\n";
    xml += "          <step>" + (isSlash ? (staffNum === 2 ? "D" : "B") : p.step) + "</step>\n";
    if (!isSlash && p.alter !== 0) xml += "          <alter>" + p.alter + "</alter>\n";
    xml += "          <octave>" + (isSlash ? (staffNum === 2 ? 3 : 4) : p.octave) + "</octave>\n";
    xml += "        </pitch>\n";

    if (!isGrace) {
        xml += "        <duration>" + divs + "</duration>\n";
    }
    if (options && options.tieStop) {
        xml += "        <tie type=\"stop\"/>\n";
    }
    if (options && options.tieStart) {
        xml += "        <tie type=\"start\"/>\n";
    }
    xml += "        <voice>" + voiceNum + "</voice>\n";
    xml += "        <type>" + td.type + "</type>\n";
    for (var d = 0; d < td.dots; d++) {
        xml += "        <dot/>\n";
    }
    if (!isSlash && p.accidental) {
        xml += "        <accidental>" + p.accidental + "</accidental>\n";
    }
    if (isSlash) {
        xml += "        <notehead>slash</notehead>\n";
    }
    xml += "        <staff>" + staffNum + "</staff>\n";

    var notations = [];
    if (options && options.tieStop) notations.push("<tied type=\"stop\"/>");
    if (options && options.tieStart) notations.push("<tied type=\"start\"/>");
    if (options && options.slurStops) {
        for (var ss = 0; ss < options.slurStops.length; ss++) {
            notations.push("<slur type=\"stop\" number=\"" + options.slurStops[ss] + "\"/>");
        }
    }
    if (options && options.slurStarts) {
        for (var st = 0; st < options.slurStarts.length; st++) {
            notations.push("<slur type=\"start\" number=\"" + options.slurStarts[st] + "\"/>");
        }
    }
    if (options && options.fermata) notations.push("<fermata type=\"upright\"/>");
    if (options && options.artics && options.artics.length > 0) {
        notations.push("<articulations>" + options.artics.join("") + "</articulations>");
    }

    if (notations.length > 0) {
        xml += "        <notations>\n";
        for (var ni = 0; ni < notations.length; ni++) {
            xml += "          " + notations[ni] + "\n";
        }
        xml += "        </notations>\n";
    }

    if (options && options.lyric) {
        var ly = options.lyric;
        xml += "        <lyric number=\"1\">\n";
        if (ly.type === "extend") {
            xml += "          <extend/>\n";
        } else {
            xml += "          <syllabic>" + ly.syllabic + "</syllabic>\n";
            xml += "          <text>" + xmlEscape(ly.text) + "</text>\n";
        }
        xml += "        </lyric>\n";
    }

    xml += "      </note>\n";
    return xml;
}

function splitTokensIntoMeasures(tokens) {
    var measures = [];
    var current = [];
    var pendingMeta = {};

    for (var i = 0; i < tokens.length; i++) {
        var tok = tokens[i];
        if (tok.type === "bar") {
            if (tok.value.indexOf("1") !== -1) pendingMeta.endingStart = 1;
            else if (tok.value.indexOf("2") !== -1) pendingMeta.endingStart = 2;
            if (tok.value.indexOf("|:") !== -1) pendingMeta.repeatLeft = true;
            if (tok.value.indexOf(":|") !== -1) {
                if (measures.length > 0) measures[measures.length - 1].repeatRight = true;
            }

            if (current.length === 0 && measures.length === 0 && tok.value === "[|") {
                continue;
            }
            if (current.length > 0) {
                measures.push({ tokens: current, meta: pendingMeta });
                current = [];
                pendingMeta = {};
            }
        } else {
            current.push(tok);
        }
    }
    if (current.length > 0) {
        measures.push({ tokens: current, meta: pendingMeta });
    }
    return measures;
}

function convert(abcText) {
    var lines = String(abcText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");

    var meta = {
        title: "Untitled",
        composer: "",
        meter: { num: 4, den: 4 },
        unit: { num: 1, den: 8 },
        key: { fifths: 0, clef: "treble", raw: "C" },
        keyAcc: {}
    };

    var macros = {};
    var voiceOrder = [];
    var voiceMeta = {};      // voiceId -> { clef, staff, name }
    var voiceTokens = {};    // voiceId -> [tokens]
    var voiceLyrics = {};    // voiceId -> [lyricTokens]
    var currentVoice = "1";
    var inHeader = true;
    var inBeginText = false;
    var pendingTextBlocks = [];
    var slashVoices = {};    // voiceId -> bool (true if style=slash or slash directive)

    function ensureVoice(vid) {
        if (!voiceTokens.hasOwnProperty(vid)) {
            voiceOrder.push(vid);
            voiceTokens[vid] = [];
            voiceLyrics[vid] = [];
            voiceMeta[vid] = { clef: (voiceOrder.length === 2 ? "bass" : "treble"), staff: voiceOrder.length, name: "" };
        }
    }

    for (var i = 0; i < lines.length; i++) {
        var rawLine = lines[i].trim();
        if (!rawLine) continue;

        if (/^%%begintext/i.test(rawLine)) {
            inBeginText = true;
            continue;
        }
        if (/^%%endtext/i.test(rawLine)) {
            inBeginText = false;
            continue;
        }
        if (inBeginText) {
            pendingTextBlocks.push(rawLine);
            continue;
        }

        if (/^%%(linebreak|newpage|break)/i.test(rawLine)) {
            ensureVoice(currentVoice);
            voiceTokens[currentVoice].push({ type: "break" });
            continue;
        }

        if (/^%%style\s+slash/i.test(rawLine) || /^%%rhythm/i.test(rawLine)) {
            slashVoices[currentVoice] = true;
            continue;
        }

        if (rawLine.charAt(0) === "%") continue;

        var pctIdx = rawLine.indexOf("%");
        if (pctIdx !== -1) {
            rawLine = rawLine.substring(0, pctIdx).trim();
            if (!rawLine) continue;
        }

        var hdrMatch = /^([A-Za-z]):\s*(.*)$/.exec(rawLine);
        if (hdrMatch) {
            var field = hdrMatch[1];
            var val = hdrMatch[2].trim();

            if (field === "T" && meta.title === "Untitled") {
                meta.title = val || "Untitled";
            } else if (field === "C") {
                meta.composer = val;
            } else if (field === "m") {
                var mm = /^(\S+)\s*=\s*(.+)$/.exec(val);
                if (mm) macros[mm[1]] = mm[2];
            } else if (field === "M") {
                if (inHeader) {
                    meta.meter = parseMeterSpec(val);
                } else {
                    ensureVoice(currentVoice);
                    voiceTokens[currentVoice].push({ type: "field", field: "M", value: val });
                }
            } else if (field === "L") {
                if (inHeader) {
                    meta.unit = parseUnitLen(val);
                } else {
                    ensureVoice(currentVoice);
                    voiceTokens[currentVoice].push({ type: "field", field: "L", value: val });
                }
            } else if (field === "V") {
                var vm = /^(\S+)(.*)$/.exec(val);
                if (vm) {
                    currentVoice = vm[1];
                    ensureVoice(currentVoice);
                    var vAttrs = vm[2] || "";
                    var cm = /\bclef\s*=\s*(\S+)/i.exec(vAttrs);
                    if (cm) voiceMeta[currentVoice].clef = cm[1].toLowerCase();
                    if (/\bstaff\s*=\s*(\d+)/i.test(vAttrs)) {
                        voiceMeta[currentVoice].staff = parseInt(RegExp.$1, 10);
                    }
                    if (/style\s*=\s*slash/i.test(vAttrs)) {
                        slashVoices[currentVoice] = true;
                    }
                }
            } else if (field === "K") {
                if (inHeader) {
                    meta.key = parseKeySpec(val);
                    meta.keyAcc = buildKeyAccMap(meta.key.fifths);
                    inHeader = false;
                } else {
                    ensureVoice(currentVoice);
                    voiceTokens[currentVoice].push({ type: "field", field: "K", value: val });
                }
            } else if (field === "w" && !inHeader) {
                ensureVoice(currentVoice);
                var lToks = parseLyricLine(val);
                for (var li = 0; li < lToks.length; li++) {
                    voiceLyrics[currentVoice].push(lToks[li]);
                }
            }
            continue;
        }

        inHeader = false;
        ensureVoice(currentVoice);
        var expanded = applyMacros(rawLine, macros);
        var lineToks = tokenizeMusicLine(expanded);
        for (var ti = 0; ti < lineToks.length; ti++) {
            var lt = lineToks[ti];
            if (lt.type === "field" && lt.field === "V") {
                currentVoice = lt.value.split(/\s+/)[0];
                ensureVoice(currentVoice);
            } else {
                voiceTokens[currentVoice].push(lt);
            }
        }
    }

    if (voiceOrder.length === 0) {
        ensureVoice("1");
    }

    var numStaves = 1;
    for (var vi = 0; vi < voiceOrder.length; vi++) {
        var st = voiceMeta[voiceOrder[vi]].staff;
        if (st > numStaves) numStaves = st;
    }
    if (numStaves > 2) numStaves = 2;

    var voiceMeasures = {};
    var maxMeasures = 0;
    for (var v2 = 0; v2 < voiceOrder.length; v2++) {
        var vid2 = voiceOrder[v2];
        var mList = splitTokensIntoMeasures(voiceTokens[vid2]);
        voiceMeasures[vid2] = mList;
        if (mList.length > maxMeasures) maxMeasures = mList.length;
    }
    if (maxMeasures === 0) maxMeasures = 1;

    var curMeter = { num: meta.meter.num, den: meta.meter.den };
    var curUnit = { num: meta.unit.num, den: meta.unit.den };
    var curKey = { fifths: meta.key.fifths, clef: meta.key.clef };
    var curKeyAcc = buildKeyAccMap(curKey.fifths);

    var slurStack = [];
    var nextSlurId = 1;
    var lyricIdxMap = {};
    for (var v3 = 0; v3 < voiceOrder.length; v3++) lyricIdxMap[voiceOrder[v3]] = 0;
    var hasPickup = false;

    var xmlMeasures = [];

    for (var mIdx = 0; mIdx < maxMeasures; mIdx++) {
        var measureBodies = [];
        var measureDivs = 0;
        var pendingMeterChange = null;
        var pendingKeyChange = null;
        var needBreak = false;
        var repeatLeft = false;
        var repeatRight = false;
        var endingStart = 0;

        for (var vIdx = 0; vIdx < voiceOrder.length; vIdx++) {
            var vid = voiceOrder[vIdx];
            var mObj = (voiceMeasures[vid] && mIdx < voiceMeasures[vid].length) ? voiceMeasures[vid][mIdx] : null;
            var mToks = mObj ? mObj.tokens : [];
            if (mObj && mObj.meta) {
                if (mObj.meta.repeatLeft) repeatLeft = true;
                if (mObj.meta.repeatRight) repeatRight = true;
                if (mObj.meta.endingStart) endingStart = mObj.meta.endingStart;
            }

            var staffNum = voiceMeta[vid].staff <= 2 ? voiceMeta[vid].staff : 1;
            var isSlashVoice = !!slashVoices[vid];
            var measAcc = {};
            var pendingArtics = [];
            var pendingFermata = false;
            var pendingSlurStarts = [];
            var tieNext = false;
            var noteXmlParts = [];
            var totalDivs = 0;

            for (var t = 0; t < mToks.length; t++) {
                var tok = mToks[t];

                if (tok.type === "break") { needBreak = true; continue; }

                if (tok.type === "chordSym") {
                    if (vIdx === 0) noteXmlParts.push(buildHarmonyXml(tok.value));
                    continue;
                }

                if (tok.type === "field") {
                    if (tok.field === "M") { curMeter = parseMeterSpec(tok.value); pendingMeterChange = curMeter; }
                    else if (tok.field === "L") { curUnit = parseUnitLen(tok.value); }
                    else if (tok.field === "K") {
                        var nk = parseKeySpec(tok.value);
                        curKey = { fifths: nk.fifths, clef: nk.clef || curKey.clef };
                        curKeyAcc = buildKeyAccMap(curKey.fifths);
                        pendingKeyChange = curKey;
                    }
                    continue;
                }

                if (tok.type === "dec") {
                    if (tok.value === "fermata") pendingFermata = true;
                    else if (tok.value === ">" || tok.value === "accent") pendingArtics.push("<accent/>");
                    else if (tok.value === "staccato") pendingArtics.push("<staccato/>");
                    else if (tok.value === "tenuto") pendingArtics.push("<tenuto/>");
                    else if (tok.value === "marcato" || tok.value === "^") pendingArtics.push("<strong-accent/>");
                    else if (tok.value === "staccatissimo" || tok.value === "wedge") pendingArtics.push("<staccatissimo/>");
                    continue;
                }

                if (tok.type === "slurStart") {
                    var sid = nextSlurId++;
                    slurStack.push(sid);
                    pendingSlurStarts.push(sid);
                    continue;
                }

                if (tok.type === "slurStop") {
                    if (slurStack.length > 0 && noteXmlParts.length > 0) {
                        var stopId = slurStack.pop();
                        var lastIdx = noteXmlParts.length - 1;
                        var lastXml = noteXmlParts[lastIdx];
                        var slurTag = "<slur type=\"stop\" number=\"" + stopId + "\"/>";
                        if (lastXml.indexOf("</notations>") !== -1) {
                            noteXmlParts[lastIdx] = lastXml.replace("</notations>", "  " + slurTag + "\n        </notations>");
                        } else if (lastXml.indexOf("</note>") !== -1) {
                            noteXmlParts[lastIdx] = lastXml.replace("      </note>", "        <notations>\n          " + slurTag + "\n        </notations>\n      </note>");
                        }
                    }
                    continue;
                }

                if (tok.type === "tie") {
                    tieNext = true;
                    if (noteXmlParts.length > 0) {
                        var prevIdx = noteXmlParts.length - 1;
                        var prevXml = noteXmlParts[prevIdx];
                        if (prevXml.indexOf("<tie type=\"start\"/>") === -1 && prevXml.indexOf("</type>") !== -1) {
                            noteXmlParts[prevIdx] = prevXml.replace("</type>", "</type>\n        <tie type=\"start\"/>");
                            if (noteXmlParts[prevIdx].indexOf("</notations>") !== -1) {
                                noteXmlParts[prevIdx] = noteXmlParts[prevIdx].replace("</notations>", "  <tied type=\"start\"/>\n        </notations>");
                            } else {
                                noteXmlParts[prevIdx] = noteXmlParts[prevIdx].replace("      </note>", "        <notations>\n          <tied type=\"start\"/>\n        </notations>\n      </note>");
                            }
                        }
                    }
                    continue;
                }

                if (tok.type === "grace") {
                    var gToks = tokenizeMusicLine(tok.body);
                    for (var gi = 0; gi < gToks.length; gi++) {
                        if (gToks[gi].type === "note") {
                            var gp = parsePitch(gToks[gi].acc, gToks[gi].letter, gToks[gi].octMod, curKeyAcc, measAcc);
                            noteXmlParts.push(renderSingleNoteXml(gp, 0, {
                                grace: true,
                                slashed: tok.slashed,
                                staff: staffNum,
                                voice: vIdx + 1
                            }));
                        }
                    }
                    continue;
                }

                if (tok.type === "rest") {
                    var rf = parseDurationFactor(tok.dur);
                    var rDivs = durationToDivs(curUnit.num, curUnit.den, rf.num, rf.den);
                    if (tok.restChar === "Z") rDivs = Math.round((curMeter.num * 4 * DIVISIONS) / curMeter.den);
                    var rtd = divsToTypeAndDots(rDivs);
                    var rXml = "      <note>\n";
                    rXml += "        <rest" + (tok.restChar === "Z" ? " measure=\"yes\"" : "") + "/>\n";
                    rXml += "        <duration>" + rDivs + "</duration>\n";
                    rXml += "        <voice>" + (vIdx + 1) + "</voice>\n";
                    if (tok.restChar !== "Z") {
                        rXml += "        <type>" + rtd.type + "</type>\n";
                        for (var rd = 0; rd < rtd.dots; rd++) rXml += "        <dot/>\n";
                    }
                    rXml += "        <staff>" + staffNum + "</staff>\n";
                    rXml += "      </note>\n";
                    noteXmlParts.push(rXml);
                    totalDivs += rDivs;
                    pendingArtics = []; pendingFermata = false; pendingSlurStarts = []; tieNext = false;
                    continue;
                }

                if (tok.type === "chord") {
                    var cf = parseDurationFactor(tok.dur);
                    var cDivs = durationToDivs(curUnit.num, curUnit.den, cf.num, cf.den);
                    var cToks = tokenizeMusicLine(tok.body);
                    var firstChordNote = true;
                    for (var ci = 0; ci < cToks.length; ci++) {
                        if (cToks[ci].type === "note") {
                            var cp = parsePitch(cToks[ci].acc, cToks[ci].letter, cToks[ci].octMod, curKeyAcc, measAcc);
                            var lyObj = null;
                            if (firstChordNote && lyricIdxMap[vid] < voiceLyrics[vid].length) {
                                if (voiceLyrics[vid][lyricIdxMap[vid]].type !== "skip") lyObj = voiceLyrics[vid][lyricIdxMap[vid]];
                                lyricIdxMap[vid]++;
                            }
                            noteXmlParts.push(renderSingleNoteXml(cp, cDivs, {
                                chord: !firstChordNote,
                                slash: isSlashVoice,
                                staff: staffNum,
                                voice: vIdx + 1,
                                tieStop: firstChordNote ? tieNext : false,
                                slurStarts: firstChordNote ? pendingSlurStarts : [],
                                fermata: firstChordNote ? pendingFermata : false,
                                artics: firstChordNote ? pendingArtics : [],
                                lyric: lyObj
                            }));
                            firstChordNote = false;
                        }
                    }
                    totalDivs += cDivs;
                    pendingArtics = []; pendingFermata = false; pendingSlurStarts = []; tieNext = false;
                    continue;
                }

                if (tok.type === "note") {
                    var nf = parseDurationFactor(tok.dur);
                    var nDivs = durationToDivs(curUnit.num, curUnit.den, nf.num, nf.den);
                    var np = parsePitch(tok.acc, tok.letter, tok.octMod, curKeyAcc, measAcc);
                    var nLyric = null;
                    if (lyricIdxMap[vid] < voiceLyrics[vid].length) {
                        if (voiceLyrics[vid][lyricIdxMap[vid]].type !== "skip") nLyric = voiceLyrics[vid][lyricIdxMap[vid]];
                        lyricIdxMap[vid]++;
                    }
                    noteXmlParts.push(renderSingleNoteXml(np, nDivs, {
                        slash: isSlashVoice,
                        staff: staffNum,
                        voice: vIdx + 1,
                        tieStop: tieNext,
                        slurStarts: pendingSlurStarts,
                        fermata: pendingFermata,
                        artics: pendingArtics,
                        lyric: nLyric
                    }));
                    totalDivs += nDivs;
                    pendingArtics = []; pendingFermata = false; pendingSlurStarts = []; tieNext = false;
                    continue;
                }
            }

            if (vIdx === 0) measureDivs = totalDivs;
            measureBodies.push({ xml: noteXmlParts.join(""), divs: totalDivs });
        }

        var measureCapacity = Math.round((curMeter.num * 4 * DIVISIONS) / curMeter.den);
        if (mIdx === 0 && measureDivs > 0 && measureDivs < measureCapacity) {
            hasPickup = true;
        }

        var measAttr = hasPickup
            ? (mIdx === 0 ? " number=\"0\" implicit=\"yes\"" : " number=\"" + mIdx + "\"")
            : " number=\"" + (mIdx + 1) + "\"";

        var mXml = "    <measure" + measAttr + ">\n";
        if (needBreak && mIdx > 0) {
            mXml += "      <print new-system=\"yes\"/>\n";
        }
        if (repeatLeft || endingStart > 0) {
            mXml += "      <barline location=\"left\">\n";
            if (repeatLeft) mXml += "        <repeat direction=\"forward\"/>\n";
            if (endingStart > 0) mXml += "        <ending number=\"" + endingStart + "\" type=\"start\"/>\n";
            mXml += "      </barline>\n";
        }

        if (mIdx === 0) {
            mXml += "      <attributes>\n";
            mXml += "        <divisions>" + DIVISIONS + "</divisions>\n";
            mXml += "        <key><fifths>" + meta.key.fifths + "</fifths></key>\n";
            mXml += "        <time><beats>" + meta.meter.num + "</beats><beat-type>" + meta.meter.den + "</beat-type></time>\n";
            if (numStaves > 1) {
                mXml += "        <staves>" + numStaves + "</staves>\n";
                mXml += "        <clef number=\"1\"><sign>G</sign><line>2</line></clef>\n";
                mXml += "        <clef number=\"2\"><sign>F</sign><line>4</line></clef>\n";
            } else {
                var cSign = (meta.key.clef === "bass") ? "F" : "G";
                var cLine = (meta.key.clef === "bass") ? "4" : "2";
                mXml += "        <clef><sign>" + cSign + "</sign><line>" + cLine + "</line></clef>\n";
            }
            mXml += "      </attributes>\n";
            if (pendingTextBlocks.length > 0) {
                mXml += "      <direction placement=\"above\"><direction-type><words>" + xmlEscape(pendingTextBlocks.join(" ")) + "</words></direction-type></direction>\n";
            }
        } else if (pendingMeterChange || pendingKeyChange) {
            mXml += "      <attributes>\n";
            if (pendingKeyChange) mXml += "        <key><fifths>" + pendingKeyChange.fifths + "</fifths></key>\n";
            if (pendingMeterChange) mXml += "        <time><beats>" + pendingMeterChange.num + "</beats><beat-type>" + pendingMeterChange.den + "</beat-type></time>\n";
            mXml += "      </attributes>\n";
        }

        for (var mb = 0; mb < measureBodies.length; mb++) {
            if (mb > 0 && measureBodies[mb - 1].divs > 0) {
                mXml += "      <backup><duration>" + measureBodies[mb - 1].divs + "</duration></backup>\n";
            }
            mXml += measureBodies[mb].xml;
        }

        if (repeatRight) {
            mXml += "      <barline location=\"right\"><repeat direction=\"backward\"/></barline>\n";
        }
        mXml += "    </measure>\n";
        xmlMeasures.push(mXml);
    }

    var doc = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
    doc += "<!DOCTYPE score-partwise PUBLIC \"-//Recordare//DTD MusicXML 4.0 Partwise//EN\" \"http://www.musicxml.org/dtds/partwise.dtd\">\n";
    doc += "<score-partwise version=\"4.0\">\n";
    doc += "  <work><work-title>" + xmlEscape(meta.title) + "</work-title></work>\n";
    if (meta.composer) {
        doc += "  <identification><creator type=\"composer\">" + xmlEscape(meta.composer) + "</creator></identification>\n";
    }
    doc += "  <part-list>\n";
    doc += "    <score-part id=\"P1\"><part-name>Music</part-name></score-part>\n";
    doc += "  </part-list>\n";
    doc += "  <part id=\"P1\">\n";
    doc += xmlMeasures.join("");
    doc += "  </part>\n";
    doc += "</score-partwise>\n";
    return doc;
}

