// abc2xml.js — Zero-dependency ABC to MusicXML 4.0 converter for MuseScore 4
// Import in QML with: import "abc2xml.js" as Abc2Xml
// Call with: var xml = Abc2Xml.convert(abcText);

var VERSION = "1.0.0";

function createMeta() {
    return {
        title: 'Untitled',
        subtitles: [],
        composer: '',
        subtitle: '',
        meterNum: 4,
        meterDen: 4,
        unitNum: 1,
        unitDen: 8,
        keyStr: 'C',
        fifths: 0,
        keyAcc: {},
        tempoText: '',
        rights: [],
        notes: [],
        wordsBlock: []
    };
}

function parseHeaderField(field, val, state) {
    var meta = state.meta;
    if (field === 'T') {
        if (!state.inBody) {
            if (meta.title === 'Untitled') meta.title = val;
            else meta.subtitles.push(val);
        }
    } else if (field === 'C') {
        meta.composer = val;
    } else if (field === 'R') {
        meta.subtitle = val;
    } else if (field === 'Q') {
        if (!state.inBody) {
            meta.tempoText = val;
        } else {
            state.appendMusicToVoice(state.currentVoice, '@@Q:' + val + '@@', false);
        }
    } else if (field === 'Z') {
        meta.rights.push(val);
    } else if (field === 'N' || field === 'O' || field === 'S' || field === 'B') {
        meta.notes.push({ name: field, value: val });
    } else if (field === 'W') {
        meta.wordsBlock.push(val);
    } else if (field === 'w') {
        if (state.inBody && state.attachLyrics) {
            state.attachLyrics(val);
        }
    } else if (field === 'M') {
        if (!state.inBody) {
            var mParsed = parseMeter(val);
            meta.meterNum = mParsed.num;
            meta.meterDen = mParsed.den;
        } else {
            state.appendMusicToVoice(state.currentVoice, '@@M:' + val + '@@', false);
        }
    } else if (field === 'L') {
        var lParts = val.split('/');
        var uNum = (lParts.length === 2) ? (parseInt(lParts[0], 10) || 1) : 1;
        var uDen = (lParts.length === 2) ? (parseInt(lParts[1], 10) || 8) : 8;

        if (!state.inBody) {
            if (state.headerVoice && state.voiceDefs[state.headerVoice]) {
                state.voiceDefs[state.headerVoice].unitNum = uNum;
                state.voiceDefs[state.headerVoice].unitDen = uDen;
            } else {
                meta.unitNum = uNum;
                meta.unitDen = uDen;
            }
        } else {
            state.appendMusicToVoice(state.currentVoice, '@@L:' + val + '@@', false);
        }
    } else if (field === 'U') {
        var uMatch = /^([A-Za-z~])\s*=\s*(.+)$/.exec(val);
        if (uMatch) {
            state.userMacros[uMatch[1]] = uMatch[2].trim();
        }
    } else if (field === 'K') {
        if (!state.inBody) {
            meta.keyStr = val;
            meta.fifths = keyToFifths(val);
            meta.keyAcc = fifthsToAccidentals(meta.fifths);
            state.inBody = true;
        } else {
            state.appendMusicToVoice(state.currentVoice, '@@K:' + val + '@@', false);
        }
    } else if (field === 'P') {
        if (state.inBody) state.pendingPart = val;
    } else if (field === 'V') {
        var vMatch = /^(\S+)(?:\s+(.*))?$/.exec(val);
        if (vMatch) {
            var vId = vMatch[1];
            var vAttrs = vMatch[2] || '';
            state.ensureVoice(vId);
            var clefM = /(?:clef=|\b)(treble|bass|alto|tenor)\b/i.exec(vAttrs);
            if (clefM) state.voiceDefs[vId].clef = clefM[1].toLowerCase();
            var stemM = /stem=([a-z]+)/i.exec(vAttrs);
            if (stemM) state.voiceDefs[vId].stem = stemM[1].toLowerCase();
            var nameM = /(?:name|nm)="([^"]*)"/i.exec(vAttrs);
            if (nameM) state.voiceDefs[vId].name = nameM[1];
            if (!state.inBody) {
                state.headerVoice = vId;
            } else {
                state.currentVoice = vId;
                state.syncSecondaryVoiceToSystem(vId);
            }
        }
    }
}

function buildIdentificationXml(meta) {
    var out = [];
    out.push('  <work>');
    out.push('    <work-title>' + escapeXml(meta.title) + '</work-title>');
    out.push('  </work>');
    out.push('  <identification>');
    if (meta.composer) {
        out.push('    <creator type="composer">' + escapeXml(meta.composer) + '</creator>');
    }
    for (var ri = 0; ri < meta.rights.length; ri++) {
        out.push('    <rights>' + escapeXml(meta.rights[ri]) + '</rights>');
    }
    out.push('    <encoding><software>abc2xml.js v' + VERSION + ' (MuseScore 4 Native)</software></encoding>');

    var hasMisc = meta.subtitles.length > 0 || meta.notes.length > 0;
    if (hasMisc) {
        out.push('    <miscellaneous>');
        if (meta.subtitles.length > 0) {
            out.push('      <miscellaneous-field name="subtitle">' + escapeXml(meta.subtitles.join(' — ')) + '</miscellaneous-field>');
        }
        for (var ni = 0; ni < meta.notes.length; ni++) {
            out.push('      <miscellaneous-field name="' + escapeXml(meta.notes[ni].name) + '">' + escapeXml(meta.notes[ni].value) + '</miscellaneous-field>');
        }
        out.push('    </miscellaneous>');
    }

    out.push('  </identification>');
    if (meta.wordsBlock.length > 0) {
        out.push('  <credit page="1">');
        out.push('    <credit-words justify="left" valign="bottom">' + escapeXml(meta.wordsBlock.join('\n')) + '</credit-words>');
        out.push('  </credit>');
    }
    return out;
}

var DYNAMICS_MAP = {
    'pppp': true, 'ppp': true, 'pp': true, 'p': true,
    'mp': true, 'mf': true,
    'f': true, 'ff': true, 'fff': true, 'ffff': true,
    'sfz': true, 'sfp': true, 'sf': true, 'fz': true, 'fp': true, 'rf': true, 'rfz': true
};

var ARTICULATION_MAP = {
    'staccato':   { tag: 'articulations', elem: 'staccato' },
    'staccatissimo': { tag: 'articulations', elem: 'staccatissimo' },
    'accent':     { tag: 'articulations', elem: 'accent' },
    'emphasis':   { tag: 'articulations', elem: 'accent' },
    'tenuto':     { tag: 'articulations', elem: 'tenuto' },
    'marcato':    { tag: 'articulations', elem: 'strong-accent type="up"' },
    'wedge':      { tag: 'articulations', elem: 'staccatissimo' },
    'breath':     { tag: 'articulations', elem: 'breath-mark' },
    'fermata':    { tag: 'fermata', elem: null },
    'invertedfermata': { tag: 'fermata', elem: 'inverted' },
    'trill':      { tag: 'ornaments', elem: 'trill-mark' },
    'mordent':    { tag: 'ornaments', elem: 'mordent' },
    'lowermordent': { tag: 'ornaments', elem: 'mordent' },
    'uppermordent': { tag: 'ornaments', elem: 'inverted-mordent' },
    'turn':       { tag: 'ornaments', elem: 'turn' },
    'invertedturn': { tag: 'ornaments', elem: 'inverted-turn' },
    'roll':       { tag: 'ornaments', elem: 'turn' },
    'arpeggio':   { tag: 'arpeggiate', elem: null },
    'upbow':      { tag: 'technical', elem: 'up-bow' },
    'downbow':    { tag: 'technical', elem: 'down-bow' },
    'open':       { tag: 'technical', elem: 'open-string' },
    'snap':       { tag: 'technical', elem: 'snap-pizzicato' },
    'thumb':      { tag: 'technical', elem: 'thumb-position' }
};

// Shorthand single-character ABC decorations attached directly before a note
// ('>' is intentionally excluded so broken rhythms like a>b / d > c parse properly; use L or !accent!)
var SHORT_DECORATION_MAP = {
    '.': 'staccato',
    'H': 'fermata',
    'T': 'trill',
    'M': 'lowermordent',
    'P': 'uppermordent',
    'L': 'accent',
    'u': 'upbow',
    'v': 'downbow',
    'O': 'open',
    'R': 'roll'
};

function classifyDecorations(tokens) {
    var result = {
        directions: [],
        articulations: [],
        ornaments: [],
        technical: [],
        fermata: null,
        arpeggiate: false
    };

    for (var i = 0; i < tokens.length; i++) {
        var raw = tokens[i];
        var key = raw.toLowerCase();

        if (key === 'crescendo(' || key === '<(') {
            result.directions.push(
                '        <direction placement="below">\n' +
                '          <direction-type><wedge type="crescendo"/></direction-type>\n' +
                '        </direction>'
            );
            continue;
        }
        if (key === 'crescendo)' || key === '<)') {
            result.directions.push(
                '        <direction placement="below">\n' +
                '          <direction-type><wedge type="stop"/></direction-type>\n' +
                '        </direction>'
            );
            continue;
        }
        if (key === 'diminuendo(' || key === '>(') {
            result.directions.push(
                '        <direction placement="below">\n' +
                '          <direction-type><wedge type="diminuendo"/></direction-type>\n' +
                '        </direction>'
            );
            continue;
        }
        if (key === 'diminuendo)' || key === '>)') {
            result.directions.push(
                '        <direction placement="below">\n' +
                '          <direction-type><wedge type="stop"/></direction-type>\n' +
                '        </direction>'
            );
            continue;
        }

        if (DYNAMICS_MAP[key]) {
            result.directions.push(
                '        <direction placement="below">\n' +
                '          <direction-type><dynamics><' + key + '/></dynamics></direction-type>\n' +
                '        </direction>'
            );
            continue;
        }

        var spec = ARTICULATION_MAP[key];
        if (!spec) continue;

        if (spec.tag === 'fermata') {
            result.fermata = spec.elem === 'inverted'
                ? '            <fermata type="inverted"/>'
                : '            <fermata type="upright"/>';
        } else if (spec.tag === 'arpeggiate') {
            result.arpeggiate = true;
        } else if (spec.tag === 'articulations') {
            result.articulations.push('              <' + spec.elem + '/>');
        } else if (spec.tag === 'ornaments') {
            result.ornaments.push('              <' + spec.elem + '/>');
        } else if (spec.tag === 'technical') {
            result.technical.push('              <' + spec.elem + '/>');
        }
    }

    return result;
}

function buildDecorationNotationsXml(deco) {
    var lines = [];
    if (deco.articulations.length > 0) {
        lines.push('            <articulations>');
        for (var a = 0; a < deco.articulations.length; a++) {
            lines.push(deco.articulations[a]);
        }
        lines.push('            </articulations>');
    }
    if (deco.ornaments.length > 0) {
        lines.push('            <ornaments>');
        for (var o = 0; o < deco.ornaments.length; o++) {
            lines.push(deco.ornaments[o]);
        }
        lines.push('            </ornaments>');
    }
    if (deco.technical.length > 0) {
        lines.push('            <technical>');
        for (var t = 0; t < deco.technical.length; t++) {
            lines.push(deco.technical[t]);
        }
        lines.push('            </technical>');
    }
    if (deco.fermata) {
        lines.push(deco.fermata);
    }
    if (deco.arpeggiate) {
        lines.push('            <arpeggiate/>');
    }
    return lines;
}

function parseLyricLine(lyricStr) {
    var tokens = [];
    var s = String(lyricStr || '').trim();
    if (!s) return tokens;

    var rawParts = s.split(/(\|)/);
    for (var p = 0; p < rawParts.length; p++) {
        var chunk = rawParts[p];
        if (chunk === '|') {
            tokens.push({ bar: true });
            continue;
        }
        var words = chunk.trim().split(/\s+/);
        for (var w = 0; w < words.length; w++) {
            var word = words[w];
            if (!word) continue;
            if (word === '*') {
                tokens.push({ skip: true });
                continue;
            }
            if (word === '_') {
                tokens.push({ extend: true });
                continue;
            }

            var subParts = word.split('-');
            for (var si = 0; si < subParts.length; si++) {
                var part = subParts[si].replace(/~/g, ' ');
                if (part === '') {
                    if (si > 0 && si < subParts.length - 1) {
                        tokens.push({ skip: true });
                    }
                    continue;
                }

                while (part.length > 0 && (part.charAt(0) === '*' || part.charAt(0) === '_')) {
                    if (part.charAt(0) === '*') tokens.push({ skip: true });
                    else tokens.push({ extend: true });
                    part = part.slice(1);
                }

                var trailing = [];
                while (part.length > 0 && (part.charAt(part.length - 1) === '*' || part.charAt(part.length - 1) === '_')) {
                    trailing.unshift(part.charAt(part.length - 1) === '*' ? { skip: true } : { extend: true });
                    part = part.slice(0, -1);
                }

                if (part) {
                    var syllabic = 'single';
                    if (subParts.length > 1) {
                        if (si === 0) syllabic = 'begin';
                        else if (si === subParts.length - 1) syllabic = 'end';
                        else syllabic = 'middle';
                    }
                    tokens.push({ text: part, syllabic: syllabic });
                }

                for (var ti = 0; ti < trailing.length; ti++) {
                    tokens.push(trailing[ti]);
                }
            }
        }
    }
    return tokens;
}

function countPlayableNotesInMeasure(measureText, userMacros) {
    var mainLayer = splitOverlaysOutsideQuotes(measureText)[0] || '';
    var patterns = buildMeasureTokenPatterns(userMacros);
    var count = 0;
    var match;
    while ((match = patterns.tokRegex.exec(mainLayer)) !== null) {
        var tok = match[1];
        if (tok.indexOf('@@') === 0 || tok.charAt(0) === '"' ||
            tok.charAt(0) === '+' || tok.charAt(0) === '!' ||
            tok.charAt(0) === '{' || /^\([2-9]$/.test(tok) ||
            tok === '(' || tok === ')' ||
            /^[<>]+$/.test(tok) ||
            (tok.length === 1 && SHORT_DECORATION_MAP.hasOwnProperty(tok))) {
            continue;
        }
        if (tok.charAt(0) === '[') {
            count++;
            continue;
        }
        var nMatch = patterns.noteRegex.exec(tok);
        if (nMatch) {
            var letter = nMatch[3];
            if (letter !== 'z' && letter !== 'x') {
                count++;
            }
        }
    }
    return count;
}

function attachLyricsToMeasures(voiceMeasures, startMeasureIdx, lyricStr, verseNum, userMacros) {
    var tokens = parseLyricLine(lyricStr);
    if (tokens.length === 0) return;

    var curMeasure = startMeasureIdx;
    var tokIdx = 0;

    while (tokIdx < tokens.length && curMeasure < voiceMeasures.length) {
        var m = voiceMeasures[curMeasure];
        if (!m.lyrics) m.lyrics = [];
        if (!m.lyrics[verseNum - 1]) m.lyrics[verseNum - 1] = [];

        var maxSlots = countPlayableNotesInMeasure(m.text, userMacros || {});

        while (tokIdx < tokens.length) {
            var tok = tokens[tokIdx];
            if (tok.bar) {
                tokIdx++;
                curMeasure++;
                break;
            }
            if (maxSlots > 0 && m.lyrics[verseNum - 1].length >= maxSlots) {
                curMeasure++;
                break;
            }
            m.lyrics[verseNum - 1].push(tok);
            tokIdx++;
        }
    }
}

function buildLyricXml(lyricsByVerse, noteIndex) {
    if (!lyricsByVerse || lyricsByVerse.length === 0) return [];
    var lines = [];
    for (var v = 0; v < lyricsByVerse.length; v++) {
        var verseList = lyricsByVerse[v];
        if (!verseList || noteIndex >= verseList.length) continue;
        var entry = verseList[noteIndex];
        if (!entry || entry.skip) continue;
        if (entry.extend) {
            lines.push('        <lyric number="' + (v + 1) + '"><extend type="stop"/></lyric>');
        } else {
            var nextEntry = (noteIndex + 1 < verseList.length) ? verseList[noteIndex + 1] : null;
            var startsExtend = nextEntry && nextEntry.extend;
            lines.push('        <lyric number="' + (v + 1) + '">');
            lines.push('          <syllabic>' + entry.syllabic + '</syllabic>');
            lines.push('          <text>' + escapeXml(entry.text) + '</text>');
            if (startsExtend) {
                lines.push('          <extend type="start"/>');
            }
            lines.push('        </lyric>');
        }
    }
    return lines;
}

function buildTempoXml(qStr, meta) {
    var s = String(qStr || '').trim();
    if (!s) return '';

    var textPart = '';
    var qMatch = /"([^"]*)"/.exec(s);
    if (qMatch) {
        textPart = qMatch[1].trim();
        s = s.replace(qMatch[0], '').trim();
    }

    var beatUnit = null;
    var bpm = null;
    var mFull = /(\d+)\/(\d+)\s*=\s*(\d+)/.exec(s);
    var mNumOnly = /^(\d+)$/.exec(s);

    if (mFull) {
        var frac = parseInt(mFull[1], 10) + '/' + parseInt(mFull[2], 10);
        bpm = parseInt(mFull[3], 10);
        var unitMap = { '1/2': 'half', '1/4': 'quarter', '1/8': 'eighth', '1/16': '16th', '3/8': 'quarter' };
        beatUnit = unitMap[frac] || 'quarter';
    } else if (mNumOnly) {
        bpm = parseInt(mNumOnly[1], 10);
        var lFrac = meta.unitNum + '/' + meta.unitDen;
        var lMap = { '1/2': 'half', '1/4': 'quarter', '1/8': 'eighth', '1/16': '16th' };
        beatUnit = lMap[lFrac] || 'quarter';
    } else if (!textPart && s) {
        textPart = s;
    }

    var out = '      <direction placement="above">';
    if (textPart) {
        out += '<direction-type><words font-weight="bold">' + escapeXml(textPart) + '</words></direction-type>';
    }
    if (bpm) {
        out += '<direction-type><metronome><beat-unit>' + beatUnit + '</beat-unit><per-minute>' + bpm + '</per-minute></metronome></direction-type>';
        out += '<sound tempo="' + bpm + '"/>';
    }
    out += '</direction>';
    return out;
}

function parseScoreDirective(expr) {
    var groups = [];
    var staffByVoice = {};
    var s = expr.replace(/^%%score\s+/, '').trim();
    var re = /\{([^}]+)\}|\(([^)]+)\)|([^\s{}()|]+)/g;
    var m;
    while ((m = re.exec(s)) !== null) {
        var chunk = (m[1] || m[2] || m[3] || '').trim();
        if (!chunk) continue;

        if (m[1] && chunk.indexOf('|') !== -1) {
            var staves = chunk.split('|');
            var groupIds = [];
            for (var si = 0; si < staves.length; si++) {
                var staffNum = si + 1;
                var sIds = staves[si].replace(/[()]/g, ' ').trim().split(/\s+/).filter(Boolean);
                for (var sj = 0; sj < sIds.length; sj++) {
                    groupIds.push(sIds[sj]);
                    staffByVoice[sIds[sj]] = staffNum;
                }
            }
            if (groupIds.length > 0) groups.push(groupIds);
        } else {
            var ids = chunk.replace(/[()|]/g, ' ').trim().split(/\s+/).filter(Boolean);
            if (ids.length > 0) groups.push(ids);
        }
    }
    return { groups: groups, staffByVoice: staffByVoice };
}

function createConversionState(meta, userMacros) {
    var state = {
        meta: meta,
        userMacros: userMacros,
        voiceOrder: [],
        voiceDefs: {},
        voiceRawMeasures: {},
        primaryVoiceSeen: null,
        systemStartMeasure: 0,
        initialScoreGroups: null,
        initialStaffByVoice: {},
        currentVoice: '1',
        headerVoice: null,
        inBody: false,
        pendingPart: '',
        lastMusicVoice: '1',
        lastMusicStartMeasure: 0,
        lastMusicVerseCount: 0
    };

    state.ensureVoice = function (vId) {
        if (!state.voiceRawMeasures[vId]) {
            state.voiceRawMeasures[vId] = [];
            state.voiceOrder.push(vId);
        }
        if (!state.voiceDefs[vId]) {
            state.voiceDefs[vId] = { clef: 'treble', stem: '', staff: 1, name: '', partIndex: 0 };
        }
    };

    state.attachLyrics = function (lyricText) {
        state.ensureVoice(state.lastMusicVoice);
        state.lastMusicVerseCount++;
        attachLyricsToMeasures(
            state.voiceRawMeasures[state.lastMusicVoice],
            state.lastMusicStartMeasure,
            lyricText,
            state.lastMusicVerseCount,
            state.userMacros
        );
    };

    state.syncSecondaryVoiceToSystem = function (vId) {
        state.ensureVoice(vId);
        if (!state.primaryVoiceSeen) state.primaryVoiceSeen = vId;
        if (vId === state.primaryVoiceSeen) {
            state.systemStartMeasure = state.voiceRawMeasures[state.primaryVoiceSeen].length;
        } else {
            var sList = state.voiceRawMeasures[vId];
            while (sList.length < state.systemStartMeasure) {
                sList.push({ text: '', barLeft: null, barRight: null, newSystem: false, ending: null, scoreVisible: null });
            }
        }
    };

    state.appendMusicToVoice = function (vId, text, startsNewSystem) {
        state.ensureVoice(vId);
        var trimmed = text.trim();
        if (!trimmed) return;

        var list = state.voiceRawMeasures[vId];
        if (list.length === 0) {
            list.push({ text: '', barLeft: null, barRight: null, newSystem: false, ending: null, scoreVisible: null });
        }

        if (startsNewSystem) {
            var targetM = list[list.length - 1];
            var targetMusic = targetM.text
                .replace(/@@[^@]+@@/g, '')
                .replace(/\+[^+]+\+/g, '')
                .replace(/![^!]+!/g, '')
                .trim();
            if (targetMusic === '') {
                targetM.newSystem = true;
            }
        }

        trimmed = trimmed.replace(/\\+\s*$/, '').replace(/\by\d*\b/g, ' ');

        var barRegex = /(\|:\s*|\[\|\]|\|\||\|\]|:\|2|:\||\|1|\|)/g;
        var parts = trimmed.split(barRegex);

        for (var i = 0; i < parts.length; i++) {
            var p = parts[i].trim();
            if (!p) continue;

            if (/^(\|:|\[\|\]|\|\||\|\]|:\|2|:\||\|1|\|)$/.test(p)) {
                var curM = list[list.length - 1];
                var musicalContent = curM.text
                    .replace(/@@[^@]+@@/g, '')
                    .replace(/\+[^+]+\+/g, '')
                    .replace(/![^!]+!/g, '')
                    .trim();

                if (p === '|:') {
                    if (musicalContent !== '') {
                        list.push({ text: '', barLeft: '|:', barRight: null, newSystem: false, ending: null, scoreVisible: null });
                    } else {
                        curM.barLeft = '|:';
                    }
                } else if (p === '|1') {
                    if (musicalContent !== '') {
                        list.push({ text: '', barLeft: null, barRight: null, newSystem: false, ending: 1, scoreVisible: null });
                    } else {
                        curM.ending = 1;
                    }
                } else if (p === ':|2') {
                    curM.barRight = ':|';
                    list.push({ text: '', barLeft: null, barRight: null, newSystem: false, ending: 2, scoreVisible: null });
                } else {
                    if (musicalContent === '') continue;
                    curM.barRight = p;
                    list.push({ text: '', barLeft: null, barRight: null, newSystem: false, ending: null, scoreVisible: null });
                }
            } else {
                if (list[list.length - 1].text.length > 0) {
                    list[list.length - 1].text += ' ';
                }
                list[list.length - 1].text += p;
            }
        }
    };

    return state;
}

function parseAbcLines(lines, state) {
    var inBeginText = false;
    var beginTextLines = [];
    var pendingDir = '';
    var pendingNewSystem = false;
    var pendingTexts = [];
    var pendingScoreVisible = null;

    function buildPrefixes() {
        var pre = '';
        if (state.pendingPart) { pre += '@@P:' + state.pendingPart + '@@ '; state.pendingPart = ''; }
        if (pendingDir) { pre += '@@D:' + pendingDir + '@@ '; pendingDir = ''; }
        while (pendingTexts.length > 0) {
            var txt = pendingTexts.shift().replace(/@@/g, '');
            pre += '@@TXT:' + txt + '@@ ';
        }
        return pre;
    }

    function applyScoreVisible(vId) {
        if (!pendingScoreVisible) return;
        var list = state.voiceRawMeasures[vId];
        if (list && list.length > 0) {
            list[list.length - 1].scoreVisible = pendingScoreVisible;
        }
        pendingScoreVisible = null;
    }

    function appendSegment(segment) {
        if (!segment.trim()) return;
        var pre = buildPrefixes();
        var isPrimary = (state.currentVoice === state.primaryVoiceSeen);
        state.ensureVoice(state.currentVoice);
        state.lastMusicVoice = state.currentVoice;
        state.lastMusicStartMeasure = Math.max(0, state.voiceRawMeasures[state.currentVoice].length - 1);
        state.lastMusicVerseCount = 0;
        state.appendMusicToVoice(state.currentVoice, pre + segment, isPrimary && pendingNewSystem);
        applyScoreVisible(state.currentVoice);
        if (isPrimary) pendingNewSystem = false;
    }

    for (var li = 0; li < lines.length; li++) {
        var line = lines[li].trim();
        if (!line) continue;

        if (line.indexOf('%%begintext') === 0) {
            inBeginText = true;
            beginTextLines = [];
            continue;
        }
        if (inBeginText) {
            if (line.indexOf('%%endtext') === 0) {
                inBeginText = false;
                if (beginTextLines.length > 0) pendingTexts.push(beginTextLines.join('\n'));
                beginTextLines = [];
            } else {
                beginTextLines.push(line.replace(/^%%\s?/, ''));
            }
            continue;
        }

        if (line.indexOf('%%') === 0) {
            if (line.indexOf('%%score') === 0) {
                var parsedScore = parseScoreDirective(line);
                var groups = parsedScore.groups;
                if ((!state.inBody || !state.primaryVoiceSeen) && groups.length > 0 && !state.initialScoreGroups) {
                    state.initialScoreGroups = groups;
                    state.initialStaffByVoice = parsedScore.staffByVoice;
                } else if (state.inBody && state.primaryVoiceSeen && state.voiceRawMeasures[state.primaryVoiceSeen]) {
                    state.systemStartMeasure = state.voiceRawMeasures[state.primaryVoiceSeen].length;
                    var vis = {};
                    for (var gi = 0; gi < groups.length; gi++) {
                        for (var gj = 0; gj < groups[gi].length; gj++) vis[groups[gi][gj]] = true;
                    }
                    pendingScoreVisible = vis;
                }
            }
            continue;
        }
        if (line.charAt(0) === '%') continue;
        line = line.replace(/(?!^)%.*$/, '').trim();

        var hdrMatch = /^([A-Za-z]):\s*(.*)$/.exec(line);
        if (hdrMatch) {
            parseHeaderField(hdrMatch[1], hdrMatch[2].trim(), state);
            continue;
        }

        if (!state.inBody) continue;

        var keepOnSameSystem = /\\+\s*$/.test(line);
        line = line
            .replace(/\[M:\s*([^\]]+)\]/g, '@@M:$1@@')
            .replace(/\[K:\s*([^\]]+)\]/g, '@@K:$1@@')
            .replace(/\[L:\s*([^\]]+)\]/g, '@@L:$1@@')
            .replace(/\[Q:\s*([^\]]+)\]/g, '@@Q:$1@@');

        var inlineVoiceRegex = /\[V:\s*([^\s\]]+)(?:\s+([^\]]*))?\]/g;
        var cursorIdx = 0;
        var ivMatch;
        while ((ivMatch = inlineVoiceRegex.exec(line)) !== null) {
            appendSegment(line.substring(cursorIdx, ivMatch.index));
            state.currentVoice = ivMatch[1];
            state.ensureVoice(state.currentVoice);
            state.syncSecondaryVoiceToSystem(state.currentVoice);
            var icm = /clef=([a-z]+)/i.exec(ivMatch[2] || '');
            if (icm) {
                var newClef = icm[1].toLowerCase();
                state.voiceDefs[state.currentVoice].clef = newClef;
                state.appendMusicToVoice(state.currentVoice, '@@CLEF:' + newClef + '@@', false);
            }
            cursorIdx = ivMatch.index + ivMatch[0].length;
        }
        appendSegment(line.substring(cursorIdx));

        if (!keepOnSameSystem && state.currentVoice === state.primaryVoiceSeen) {
            pendingNewSystem = true;
        }
    }
}

function buildPartGroups(initialScoreGroups, voiceOrder, voiceRawMeasures) {
    for (var vi = 0; vi < voiceOrder.length; vi++) {
        var vList = voiceRawMeasures[voiceOrder[vi]];
        while (
            vList.length > 1 &&
            vList[vList.length - 1].text.trim() === '' &&
            !vList[vList.length - 1].barLeft &&
            !vList[vList.length - 1].barRight
        ) {
            vList.pop();
        }
    }

    var partGroups = [];
    if (initialScoreGroups && initialScoreGroups.length > 0) {
        var assigned = {};
        for (var pgi = 0; pgi < initialScoreGroups.length; pgi++) {
            var grp = initialScoreGroups[pgi].filter(function (id) {
                return Boolean(voiceRawMeasures[id]);
            });
            if (grp.length > 0) {
                partGroups.push(grp);
                for (var gj = 0; gj < grp.length; gj++) assigned[grp[gj]] = true;
            }
        }
        for (var uvi = 0; uvi < voiceOrder.length; uvi++) {
            if (!assigned[voiceOrder[uvi]]) {
                if (partGroups.length === 0) partGroups.push([]);
                partGroups[0].push(voiceOrder[uvi]);
            }
        }
    } else {
        partGroups.push(voiceOrder.slice());
    }
    return partGroups;
}

function measureDurationDivs(measureText, meta, userMacros) {
    var mainLayer = splitOverlaysOutsideQuotes(measureText)[0] || '';
    var patterns = buildMeasureTokenPatterns(userMacros);
    var total = 0;
    var tupletLeft = 0, tupletNum = 3, tupletDen = 2;
    var match;

    while ((match = patterns.tokRegex.exec(mainLayer)) !== null) {
        var tok = match[1];
        if (tok.indexOf('@@') === 0 || tok.charAt(0) === '"' ||
            tok.charAt(0) === '+' || tok.charAt(0) === '!' ||
            tok.charAt(0) === '{' || tok === '(' || tok === ')' ||
            /^[<>]+$/.test(tok) ||
            (tok.length === 1 && SHORT_DECORATION_MAP.hasOwnProperty(tok))) {
            continue;
        }
        if (/^\([2-9]$/.test(tok)) {
            tupletNum = parseInt(tok.charAt(1), 10);
            tupletDen = (tupletNum === 3) ? 2 : (tupletNum === 2 ? 3 : tupletNum - 1);
            tupletLeft = tupletNum;
            continue;
        }
        var durStr = '';
        if (tok.charAt(0) === '[') {
            var chMatch = /^\[([^\]]+)\](\d+\/\d+|\d+|\/\d*|\/+)?(-)?$/.exec(tok);
            if (!chMatch) continue;
            durStr = chMatch[2] || '';
        } else {
            var nMatch = patterns.noteRegex.exec(tok);
            if (!nMatch) continue;
            if (nMatch[3] === 'x' && nMatch[6] === '0') continue;
            durStr = nMatch[6] || '';
        }

        var multNum = 1, multDen = 1;
        if (durStr) {
            if (durStr.indexOf('/') !== -1) {
                var dp = durStr.split('/');
                multNum = dp[0] === '' ? 1 : parseInt(dp[0], 10);
                multDen = dp[1] === '' ? 2 : parseInt(dp[1], 10);
            } else {
                multNum = parseInt(durStr, 10);
            }
        }
        var rawDivs = Math.round(((meta.unitNum * multNum) / (meta.unitDen * multDen)) * 4 * DIVISIONS);
        if (tupletLeft > 0) {
            rawDivs = Math.round(rawDivs * tupletDen / tupletNum);
            tupletLeft--;
        }
        total += rawDivs;
    }
    return total;
}

function renderPartMeasureXml(mIdx, ptIdx, groupVoices, primaryVoice, partCtx, state) {
    var xml = [];
    var meta = state.meta;
    var pMeas = state.voiceRawMeasures[primaryVoice][mIdx];

    var isPickup = (mIdx === 0 && partCtx.hasPickup);
    var displayNum = partCtx.hasPickup ? mIdx : (mIdx + 1);
    xml.push(isPickup
        ? '    <measure number="0" implicit="yes">'
        : '    <measure number="' + displayNum + '">'
    );

    if (mIdx > 0 && pMeas && pMeas.newSystem) {
        xml.push('      <print new-system="yes"/>');
    }

    if (pMeas) {
        var mChg = /@@M:([^@]+)@@/.exec(pMeas.text);
        if (mChg) {
            var nm = parseMeter(mChg[1].trim());
            meta.meterNum = nm.num;
            meta.meterDen = nm.den;
            partCtx.measureDivs = Math.round(DIVISIONS * 4 * (meta.meterNum / meta.meterDen));
            xml.push('      <attributes><time><beats>' + meta.meterNum + '</beats><beat-type>' + meta.meterDen + '</beat-type></time></attributes>');
        }
        var kChg = /@@K:([^@]+)@@/.exec(pMeas.text);
        if (kChg) {
            var nk = kChg[1].trim();
            meta.keyStr = nk;
            meta.fifths = keyToFifths(nk);
            meta.keyAcc = fifthsToAccidentals(meta.fifths);
            xml.push('      <attributes><key><fifths>' + meta.fifths + '</fifths></key></attributes>');
        }
        var qChg = /@@Q:([^@]+)@@/.exec(pMeas.text);
        if (qChg && ptIdx === 0) {
            xml.push(buildTempoXml(qChg[1].trim(), meta));
        }
    }

    if (mIdx === 0) {
        xml.push('      <attributes>');
        xml.push('        <divisions>' + DIVISIONS + '</divisions>');
        xml.push('        <key><fifths>' + meta.fifths + '</fifths></key>');
        xml.push('        <time><beats>' + meta.meterNum + '</beats><beat-type>' + meta.meterDen + '</beat-type></time>');
        if (partCtx.numStaves === 2) {
            xml.push('        <staves>2</staves>');
            xml.push('        <clef number="1"><sign>G</sign><line>2</line></clef>');
            xml.push('        <clef number="2"><sign>F</sign><line>4</line></clef>');
        } else {
            var pClefSign = (state.voiceDefs[primaryVoice].clef === 'bass') ? 'F' : 'G';
            var pClefLine = (state.voiceDefs[primaryVoice].clef === 'bass') ? '4' : '2';
            xml.push('        <clef><sign>' + pClefSign + '</sign><line>' + pClefLine + '</line></clef>');
        }
        xml.push('      </attributes>');
        if (ptIdx === 0 && meta.tempoText) {
            xml.push(buildTempoXml(meta.tempoText, meta));
        }
        if (ptIdx === 0 && meta.subtitle) {
            xml.push('      <direction placement="above"><direction-type><words font-style="italic">' + escapeXml(meta.subtitle) + '</words></direction-type></direction>');
        }
    }

    if (partCtx.numStaves === 2 && pMeas && pMeas.scoreVisible) {
        var wantStaff2 = false;
        for (var bId in partCtx.bassVoiceIds) {
            if (pMeas.scoreVisible[bId]) { wantStaff2 = true; break; }
        }
        if (wantStaff2 !== partCtx.staff2Visible) {
            xml.push('      <attributes><staff-details number="2" print-object="' + (wantStaff2 ? 'yes' : 'no') + '"/></attributes>');
            partCtx.staff2Visible = wantStaff2;
        }
    }

    var nextSlashMode = pMeas ? getSlashMeasureMode(pMeas.text, state.userMacros) : null;
    if (nextSlashMode !== partCtx.slashMode) {
        if (partCtx.slashMode !== null) {
            xml.push('      <attributes><measure-style><slash type="stop"/></measure-style></attributes>');
        }
        if (nextSlashMode === 'beat') {
            xml.push('      <attributes><measure-style><slash type="start" use-stems="no"/></measure-style></attributes>');
        } else if (nextSlashMode === 'rhythmic') {
            xml.push('      <attributes><measure-style><slash type="start" use-stems="yes" use-dots="yes"/></measure-style></attributes>');
        }
        partCtx.slashMode = nextSlashMode;
    }

    if (pMeas && (pMeas.barLeft === '|:' || pMeas.ending)) {
        xml.push('      <barline location="left">');
        if (pMeas.barLeft === '|:') {
            xml.push('        <bar-style>heavy-light</bar-style><repeat direction="forward"/>');
        }
        if (pMeas.ending) {
            xml.push('        <ending number="' + pMeas.ending + '" type="start"/>');
        }
        xml.push('      </barline>');
    }

    var staffVoiceMap = {};
    var nextStaffVoice = { 1: 1, 2: 5 };
    if (primaryVoice) {
        var pStaff = (partCtx.numStaves === 2) ? (state.voiceDefs[primaryVoice].staff || 1) : 1;
        staffVoiceMap[primaryVoice] = nextStaffVoice[pStaff]++;
    }
    for (var svIdx = 0; svIdx < groupVoices.length; svIdx++) {
        var svId = groupVoices[svIdx];
        if (staffVoiceMap.hasOwnProperty(svId)) continue;
        var svStaff = (partCtx.numStaves === 2) ? (state.voiceDefs[svId].staff || 1) : 1;
        staffVoiceMap[svId] = nextStaffVoice[svStaff]++;
    }

    var usedVoicesInMeasure = {};
    for (var uv = 0; uv < groupVoices.length; uv++) {
        var uId = groupVoices[uv];
        var uM = state.voiceRawMeasures[uId][mIdx];
        if (!uM || uM.text.trim() === '') continue;
        var uStaff = (partCtx.numStaves === 2) ? (state.voiceDefs[uId].staff || 1) : 1;
        var uXmlV = getXmlVoiceNumber(uId, primaryVoice, state.voiceDefs, staffVoiceMap);
        if (!usedVoicesInMeasure[uStaff]) usedVoicesInMeasure[uStaff] = {};
        usedVoicesInMeasure[uStaff][uXmlV] = true;
    }

    var writtenVoices = 0;
    for (var ov = 0; ov < groupVoices.length; ov++) {
        var curVId = groupVoices[ov];
        var rawM = state.voiceRawMeasures[curVId][mIdx];
        if (!rawM || rawM.text.trim() === '') continue;
        if (writtenVoices > 0 && /^x\d*$/.test(rawM.text.trim())) continue;

        if (writtenVoices > 0) {
            xml.push('      <backup><duration>' + partCtx.measureDivs + '</duration></backup>');
        }

        var xmlVoiceNum = getXmlVoiceNumber(curVId, primaryVoice, state.voiceDefs, staffVoiceMap);
        var staffNum = (partCtx.numStaves === 2) ? (state.voiceDefs[curVId].staff || 1) : 1;
        var vDef = state.voiceDefs[curVId];
        var voiceMeta = {
            meterNum: meta.meterNum,
            meterDen: meta.meterDen,
            unitNum: vDef.unitNum || meta.unitNum,
            unitDen: vDef.unitDen || meta.unitDen,
            keyStr: meta.keyStr,
            fifths: meta.fifths,
            keyAcc: meta.keyAcc
        };

        var notesXml = renderMeasureTokens(
            rawM.text, voiceMeta, state.userMacros, xmlVoiceNum, staffNum, partCtx.numStaves,
            vDef, partCtx.measureDivs, usedVoicesInMeasure[staffNum], rawM.lyrics,
            partCtx.openTies, partCtx.openSlurs
        );

        // Persist any mid-measure L: change for this voice into future measures
        vDef.unitNum = voiceMeta.unitNum;
        vDef.unitDen = voiceMeta.unitDen;

        for (var ni = 0; ni < notesXml.length; ni++) xml.push(notesXml[ni]);
        writtenVoices++;
    }

    if (pMeas && (pMeas.barRight || pMeas.ending)) {
        var br = pMeas.barRight;
        if (br === ':|' || br === '||' || br === '|]' || pMeas.ending) {
            xml.push('      <barline location="right">');
            if (br === ':|') xml.push('        <bar-style>light-heavy</bar-style><repeat direction="backward"/>');
            else if (br === '||') xml.push('        <bar-style>light-light</bar-style>');
            else if (br === '|]') xml.push('        <bar-style>light-heavy</bar-style>');
            if (pMeas.ending) xml.push('        <ending number="' + pMeas.ending + '" type="stop"/>');
            xml.push('      </barline>');
        }
    }

    xml.push('    </measure>');
    return xml;
}

function convert(abcText) {
    var lines = String(abcText || '').split(/\r?\n/);
    var state = createConversionState(createMeta(), {});

    parseAbcLines(lines, state);

    var partGroups = buildPartGroups(state.initialScoreGroups, state.voiceOrder, state.voiceRawMeasures);
    var maxMeasures = 0;
    for (var wi = 0; wi < state.voiceOrder.length; wi++) {
        var len = state.voiceRawMeasures[state.voiceOrder[wi]].length;
        if (len > maxMeasures) maxMeasures = len;
    }

    var xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
        '<score-partwise version="4.0">'
    ];

    var idLines = buildIdentificationXml(state.meta);
    for (var idi = 0; idi < idLines.length; idi++) xml.push(idLines[idi]);

    xml.push('  <part-list>');
    for (var pIdx = 0; pIdx < partGroups.length; pIdx++) {
        var pVoices = partGroups[pIdx];
        var pName = '';
        for (var pni = 0; pni < pVoices.length; pni++) {
            var vd = state.voiceDefs[pVoices[pni]];
            if (vd && vd.name) { pName = vd.name; break; }
        }
        xml.push('    <score-part id="P' + (pIdx + 1) + '"><part-name>' + escapeXml(pName) + '</part-name></score-part>');
    }
    xml.push('  </part-list>');

    var initialMeasureDivs = Math.round(DIVISIONS * 4 * (state.meta.meterNum / state.meta.meterDen));

    for (var ptIdx = 0; ptIdx < partGroups.length; ptIdx++) {
        var groupVoices = partGroups[ptIdx];
        var primaryVoice = groupVoices[0];
        var bestLen = -1;
        for (var pv = 0; pv < groupVoices.length; pv++) {
            var vLen = state.voiceRawMeasures[groupVoices[pv]].length;
            if (vLen > bestLen) { bestLen = vLen; primaryVoice = groupVoices[pv]; }
        }

        var hasBassStaff = false;
        var bassVoiceIds = {};
        for (var sv = 0; sv < groupVoices.length; sv++) {
            var svId = groupVoices[sv];
            var explicitStaff = state.initialStaffByVoice[svId];
            var isStaff2 = (explicitStaff === 2) ||
                (!explicitStaff && (svId === 'L' || (groupVoices.length > 1 && state.voiceDefs[svId].clef === 'bass')));
            if (isStaff2) {
                var hasNotes = state.voiceRawMeasures[svId].some(function (m) {
                    return m.text.replace(/@@[^@]+@@/g, '').trim() !== '';
                });
                if (hasNotes) {
                    state.voiceDefs[svId].staff = 2;
                    bassVoiceIds[svId] = true;
                    hasBassStaff = true;
                }
            }
        }

        var hasPickup = false;
        if (maxMeasures > 1 && state.voiceRawMeasures[primaryVoice][0]) {
            var firstBarDivs = measureDurationDivs(
                state.voiceRawMeasures[primaryVoice][0].text,
                state.meta,
                state.userMacros
            );
            if (firstBarDivs > 0 && firstBarDivs < initialMeasureDivs) {
                hasPickup = true;
            }
        }

        var partCtx = {
            numStaves: hasBassStaff ? 2 : 1,
            bassVoiceIds: bassVoiceIds,
            slashMode: null,
            staff2Visible: true,
            measureDivs: initialMeasureDivs,
            hasPickup: hasPickup,
            openTies: {},
            openSlurs: {}
        };

        xml.push('  <part id="P' + (ptIdx + 1) + '">');
        for (var mIdx = 0; mIdx < maxMeasures; mIdx++) {
            var mLines = renderPartMeasureXml(mIdx, ptIdx, groupVoices, primaryVoice, partCtx, state);
            for (var mi = 0; mi < mLines.length; mi++) xml.push(mLines[mi]);
        }
        xml.push('  </part>');
    }

    xml.push('</score-partwise>');
    return xml.join('\n');
}

function splitOverlaysOutsideQuotes(str) {
    var parts = [];
    var cur = '';
    var inQuotes = false;
    for (var i = 0; i < str.length; i++) {
        var ch = str.charAt(i);
        if (ch === '"') inQuotes = !inQuotes;
        if (ch === '&' && !inQuotes) {
            parts.push(cur);
            cur = '';
        } else {
            cur += ch;
        }
    }
    parts.push(cur);
    return parts;
}

function getSlashMeasureMode(text, userMacros) {
    var cleaned = text
        .replace(/@@[^@]+@@/g, ' ')
        .replace(/"[^"]*"/g, ' ')
        .replace(/\+[^+]+\+/g, ' ')
        .replace(/![^!]+!/g, ' ')
        .trim();
    if (!cleaned) return null;

    var tokens = cleaned.split(/\s+/);
    var sawSlash = false;
    var sawStemmedSlash = false;
    var sawNormalNote = false;

    for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        if (/^[zx](?:\d+\/\d+|\d+|\/\d*|\/+)?$/.test(t)) continue;

        var m = /^([A-Za-z~])?[\^=_]*[A-Ga-g][,']*(0)?(?:\d+\/\d+|\d+|\/\d*|\/+)?-?$/.exec(t);
        if (!m) return null;

        var macroChar = m[1] || '';
        var isStemless = m[2] === '0';
        var macro = macroChar ? userMacros[macroChar] : null;
        var isSlash = macro && macro.toLowerCase().indexOf('slash') !== -1;

        if (isSlash) {
            sawSlash = true;
            if (!isStemless) sawStemmedSlash = true;
        } else {
            sawNormalNote = true;
        }
    }

    if (!sawSlash || sawNormalNote) return null;
    return sawStemmedSlash ? 'rhythmic' : 'beat';
}

function getXmlVoiceNumber(vId, primaryVoice, voiceDefs, staffVoiceMap) {
    if (staffVoiceMap && staffVoiceMap.hasOwnProperty(vId)) {
        return staffVoiceMap[vId];
    }
    if (vId === primaryVoice) return 1;
    if (voiceDefs[vId] && voiceDefs[vId].staff === 2) return 5;
    var stem = (voiceDefs[vId] && voiceDefs[vId].stem) ? voiceDefs[vId].stem.toLowerCase() : '';
    if (stem === 'up') return 3;
    if (stem === 'down') return 4;
    return 2;
}

function buildMeasureTokenPatterns(userMacros) {
    var macroKeys = Object.keys(userMacros);
    var macroPattern = '';
    if (macroKeys.length > 0) {
        var escapedKeys = macroKeys.map(function (k) {
            return k.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
        }).join('');
        macroPattern = '[' + escapedKeys + ']?';
    }

    var shortChars = Object.keys(SHORT_DECORATION_MAP).map(function (c) {
        return c.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
    }).join('');

    var tokRegex = new RegExp(
        '(@@P:[^@]+@@|@@TXT:[^@]+@@|@@CLEF:[^@]+@@|@@[MKLQ]:[^@]+@@|"[^"]*"|\\+[^+]+\\+|![^!]+!|\\{[^}]+\\}|\\([2-9](?::\\d*){0,2}|' +
        '\\(|\\)|>+|<+|' +
        '[' + shortChars + ']|' +
        '\\[[^\\]]+\\](?:\\d+\\/\\d+|\\d+|\\/\\d*|\\/+)?-?|' +
        macroPattern + '[\\^=_]*[A-Ga-gzx][,\']*0?(?:\\d+\\/\\d+|\\d+|\\/\\d*|\\/+)?-?)',
        'g'
    );
    var noteRegex = new RegExp(
        '^(' + macroPattern + ')([\\^=_]*)([A-Ga-gzx])([,\']*)(0)?(\\d+\\/\\d+|\\d+|\\/\\d*|\\/+)?(-)?$'
    );

    return {
        macroPattern: macroPattern,
        tokRegex: tokRegex,
        noteRegex: noteRegex
    };
}

function emitSingleNote(rawNote, ctx, opts) {
    var nMatch = ctx.noteRegex.exec(rawNote);
    if (!nMatch) return;

    var isChordMember = opts.isChordMember || false;
    var graceInfo = opts.graceInfo || null;
    var deco = opts.deco || null;

    var macroChar = nMatch[1] || '';
    var accStr = nMatch[2] || '';
    var letter = nMatch[3];
    var octStr = nMatch[4] || '';
    var stemless = nMatch[5] === '0';
    var durStr = (opts.overrideDurStr !== undefined) ? opts.overrideDurStr : (nMatch[6] || '');
    var hasTie = (opts.overrideTie !== undefined) ? opts.overrideTie : (nMatch[7] === '-');

    if (letter === 'x' && durStr === '0') return;

    var notehead = ctx.pendingHead;
    if (macroChar && ctx.userMacros[macroChar]) {
        var expanded = ctx.userMacros[macroChar].toLowerCase();
        if (expanded.indexOf('slash') !== -1) notehead = 'slash';
        else if (expanded.indexOf('head-x') !== -1) notehead = 'x';
        else if (expanded.indexOf('open') !== -1) notehead = 'normal';
    }

    var multNum = 1, multDen = 1;
    if (durStr) {
        if (durStr.indexOf('/') !== -1) {
            var dp = durStr.split('/');
            multNum = dp[0] === '' ? 1 : parseInt(dp[0], 10);
            multDen = dp[1] === '' ? 2 : parseInt(dp[1], 10);
        } else {
            multNum = parseInt(durStr, 10);
        }
    }

    var scaleNum = (opts.brokenNum !== undefined) ? opts.brokenNum : 1;
    var scaleDen = (opts.brokenDen !== undefined) ? opts.brokenDen : 1;

    var wholeFrac = (ctx.meta.unitNum * multNum * scaleNum) / (ctx.meta.unitDen * multDen * scaleDen);
    var rawDivs = Math.round(wholeFrac * 4 * DIVISIONS);
    var xmlDivs = rawDivs;
    var inTuplet = !graceInfo && !isChordMember && ctx.tuplet.left > 0;
    if (inTuplet) {
        xmlDivs = Math.round(rawDivs * ctx.tuplet.den / ctx.tuplet.num);
        ctx.tuplet.left--;
    }

    var typeInfo = graceInfo ? { type: 'eighth', dots: 0 } : divisionsToNoteType(rawDivs);
    var isRest = (letter === 'z' || letter === 'x');
    var isInvisible = (letter === 'x');

    var stepUpper = '';
    var alter = 0;
    var octave = 4;
    var tieKey = null;
    var tieStop = false;
    var tieStart = hasTie && !isRest && !graceInfo;

    if (!isRest) {
        stepUpper = letter.toUpperCase();
        octave = (letter === letter.toLowerCase()) ? 5 : 4;
        for (var oi = 0; oi < octStr.length; oi++) {
            if (octStr.charAt(oi) === "'") octave++;
            if (octStr.charAt(oi) === ',') octave--;
        }

        var pitchKey = letter + octStr;
        if (accStr !== '') {
            if (accStr === '^') alter = 1;
            else if (accStr === '^^') alter = 2;
            else if (accStr === '_') alter = -1;
            else if (accStr === '__') alter = -2;
            else if (accStr === '=') alter = 0;
            ctx.measureAcc[pitchKey] = alter;
        } else if (ctx.measureAcc.hasOwnProperty(pitchKey)) {
            alter = ctx.measureAcc[pitchKey];
        } else if (ctx.meta.keyAcc.hasOwnProperty(stepUpper)) {
            alter = ctx.meta.keyAcc[stepUpper];
        }

        if (!graceInfo) {
            tieKey = ctx.voiceNum + ':' + stepUpper + ':' + alter + ':' + octave;
            if (ctx.openTies && ctx.openTies[tieKey]) {
                tieStop = true;
                delete ctx.openTies[tieKey];
            }
            if (tieStart && ctx.openTies) {
                ctx.openTies[tieKey] = true;
            }
        }
    }

    if (!isChordMember && deco && deco.directions.length > 0) {
        for (var di = 0; di < deco.directions.length; di++) {
            ctx.out.push(deco.directions[di]);
        }
    }

    ctx.out.push('      <note' + (isInvisible ? ' print-object="no"' : '') + '>');
    if (graceInfo) {
        ctx.out.push(graceInfo.slashed ? '        <grace slash="yes"/>' : '        <grace/>');
    }
    if (isChordMember) ctx.out.push('        <chord/>');

    if (isRest) {
        ctx.out.push('        <rest/>');
    } else {
        ctx.out.push('        <pitch>');
        ctx.out.push('          <step>' + stepUpper + '</step>');
        if (alter !== 0) ctx.out.push('          <alter>' + alter + '</alter>');
        ctx.out.push('          <octave>' + octave + '</octave>');
        ctx.out.push('        </pitch>');
    }

    if (!graceInfo) {
        ctx.out.push('        <duration>' + xmlDivs + '</duration>');
    }
    if (tieStop) ctx.out.push('        <tie type="stop"/>');
    if (tieStart) ctx.out.push('        <tie type="start"/>');
    ctx.out.push('        <voice>' + ctx.voiceNum + '</voice>');
    ctx.out.push('        <type>' + typeInfo.type + '</type>');
    for (var d = 0; d < typeInfo.dots; d++) ctx.out.push('        <dot/>');

    if (inTuplet) {
        ctx.out.push('        <time-modification><actual-notes>' + ctx.tuplet.num + '</actual-notes><normal-notes>' + ctx.tuplet.den + '</normal-notes></time-modification>');
    }

    if (stemless) {
        ctx.out.push('        <stem>none</stem>');
    } else if (ctx.vDef && ctx.vDef.stem) {
        ctx.out.push('        <stem>' + ctx.vDef.stem + '</stem>');
    }

    if (ctx.numStaves === 2) {
        ctx.out.push('        <staff>' + ctx.staffNum + '</staff>');
    }

    if (opts.beamState && !isChordMember && !isRest && !graceInfo) {
        ctx.out.push('        <beam number="1">' + opts.beamState + '</beam>');
    }

    if (notehead && !isRest) {
        ctx.out.push('        <notehead>' + notehead + '</notehead>');
    }

    var decoNotations = (!isChordMember && deco) ? buildDecorationNotationsXml(deco) : [];
    var slurStarts = (!isChordMember && opts.slurStarts) ? opts.slurStarts : [];
    var slurStops = (!isChordMember && opts.slurStops) ? opts.slurStops : [];
    if (tieStop || tieStart || decoNotations.length > 0 || slurStarts.length > 0 || slurStops.length > 0) {
        ctx.out.push('        <notations>');
        if (tieStop) ctx.out.push('          <tied type="stop"/>');
        if (tieStart) ctx.out.push('          <tied type="start"/>');
        for (var si = 0; si < slurStarts.length; si++) {
            ctx.out.push('          <slur type="start" number="' + slurStarts[si] + '"/>');
        }
        for (var ei = 0; ei < slurStops.length; ei++) {
            ctx.out.push('          <slur type="stop" number="' + slurStops[ei] + '"/>');
        }
        for (var dni = 0; dni < decoNotations.length; dni++) {
            ctx.out.push(decoNotations[dni]);
        }
        ctx.out.push('        </notations>');
    }

    if (!isRest && !graceInfo && !isChordMember && ctx.lyrics) {
        var lyricLines = buildLyricXml(ctx.lyrics, ctx.lyricNoteIdx);
        for (var lri = 0; lri < lyricLines.length; lri++) {
            ctx.out.push(lyricLines[lri]);
        }
        ctx.lyricNoteIdx++;
    }

    ctx.out.push('      </note>');
}

function isBeamableNoteToken(tok, meta, noteRegex) {
    var durStr = '';
    if (tok.charAt(0) === '[') {
        var chMatch = /^\[([^\]]+)\](\d+\/\d+|\d+|\/\d*|\/+)?(-)?$/.exec(tok);
        if (!chMatch) return false;
        durStr = chMatch[2] || '';
    } else {
        var nMatch = noteRegex.exec(tok);
        if (!nMatch) return false;
        if (nMatch[3] === 'z' || nMatch[3] === 'x') return false;
        durStr = nMatch[6] || '';
    }

    var multNum = 1, multDen = 1;
    if (durStr) {
        if (durStr.indexOf('/') !== -1) {
            var dp = durStr.split('/');
            multNum = dp[0] === '' ? 1 : parseInt(dp[0], 10);
            multDen = dp[1] === '' ? 2 : parseInt(dp[1], 10);
        } else {
            multNum = parseInt(durStr, 10);
        }
    }
    var wholeFrac = (meta.unitNum * multNum) / (meta.unitDen * multDen);
    return wholeFrac <= (1 / 8);
}

function computeBeamStates(rawTokens, text, meta, patterns) {
    // Track character positions of each token so whitespace breaks beam groups
    var beamStates = new Array(rawTokens.length);
    var group = [];
    var re = new RegExp(patterns.tokRegex.source, 'g');
    var positions = [];
    var m;
    while ((m = re.exec(text)) !== null) {
        positions.push({ start: m.index, end: m.index + m[1].length });
    }

    function flushGroup() {
        if (group.length >= 2) {
            for (var g = 0; g < group.length; g++) {
                if (g === 0) beamStates[group[g]] = 'begin';
                else if (g === group.length - 1) beamStates[group[g]] = 'end';
                else beamStates[group[g]] = 'continue';
            }
        }
        group = [];
    }

    for (var i = 0; i < rawTokens.length; i++) {
        var tok = rawTokens[i];
        var hasSpaceBefore = (i > 0 && positions[i] && positions[i - 1])
            ? /\s/.test(text.substring(positions[i - 1].end, positions[i].start))
            : false;

        if (hasSpaceBefore) flushGroup();

        if (tok.charAt(0) === '[' || patterns.noteRegex.test(tok)) {
            if (isBeamableNoteToken(tok, meta, patterns.noteRegex)) {
                group.push(i);
            } else {
                flushGroup();
            }
        }
    }
    flushGroup();
    return beamStates;
}

function renderMeasureTokens(text, meta, userMacros, voiceNum, staffNum, numStaves, vDef, measureDivs, usedVoices, measureLyrics, openTies, openSlursMap) {
    if (text.indexOf('&') !== -1) {
        var layers = splitOverlaysOutsideQuotes(text);
        if (layers.length > 1) {
            var combined = [];
            var used = {};
            if (usedVoices) {
                for (var k in usedVoices) {
                    if (usedVoices.hasOwnProperty(k)) used[k] = usedVoices[k];
                }
            }
            used[voiceNum] = true;

            var baseVoice = (staffNum === 2) ? 5 : 1;
            var maxVoice = (staffNum === 2) ? 8 : 4;

            for (var li = 0; li < layers.length; li++) {
                var layerText = layers[li].trim();
                if (!layerText) continue;
                if (li > 0 && measureDivs > 0) {
                    combined.push('      <backup><duration>' + measureDivs + '</duration></backup>');
                }
                var layerVoice = voiceNum;
                if (li > 0) {
                    for (var cand = baseVoice; cand <= maxVoice; cand++) {
                        if (!used[cand]) {
                            layerVoice = cand;
                            used[cand] = true;
                            break;
                        }
                    }
                }
                var layerOut = renderMeasureTokens(layerText, meta, userMacros, layerVoice, staffNum, numStaves, vDef, 0, used, li === 0 ? measureLyrics : null, openTies, openSlursMap);
                for (var lo = 0; lo < layerOut.length; lo++) {
                    combined.push(layerOut[lo]);
                }
            }
            return combined;
        }
    }

    var patterns = buildMeasureTokenPatterns(userMacros);
    var rawTokens = [];
    var match;
    while ((match = patterns.tokRegex.exec(text)) !== null) {
        rawTokens.push(match[1]);
    }
    var beamStates = computeBeamStates(rawTokens, text, meta, patterns);

    var pendingDecorations = [];
    var slurState = null;
    if (openSlursMap) {
        if (!openSlursMap[voiceNum]) {
            openSlursMap[voiceNum] = { stack: [], nextNum: 1 };
        }
        slurState = openSlursMap[voiceNum];
    } else {
        slurState = { stack: [], nextNum: 1 };
    }
    var pendingSlurStarts = [];
    var pendingSlurStops = [];
    var brokenNext = null;

    var ctx = {
        out: [],
        meta: meta,
        userMacros: userMacros,
        voiceNum: voiceNum,
        staffNum: staffNum,
        numStaves: numStaves,
        vDef: vDef,
        noteRegex: patterns.noteRegex,
        measureAcc: {},
        tuplet: { left: 0, num: 3, den: 2 },
        pendingHead: null,
        lyrics: measureLyrics || null,
        lyricNoteIdx: 0,
        openTies: openTies || {}
    };

    function consumeDecorations() {
        var deco = classifyDecorations(pendingDecorations);
        pendingDecorations = [];
        return deco;
    }

    function attachSlurStopToLastNote(slurNum) {
        var stopTag = '          <slur type="stop" number="' + slurNum + '"/>';
        // Walk backwards in ctx.out to find the closing </note> of the last emitted note
        for (var i = ctx.out.length - 1; i >= 0; i--) {
            if (ctx.out[i] === '      </note>') {
                // Check if this note already has a <notations>...</notations> block
                for (var j = i - 1; j >= 0; j--) {
                    if (ctx.out[j] === '        </notations>') {
                        ctx.out.splice(j, 0, stopTag);
                        return;
                    }
                    if (ctx.out[j].indexOf('      <note') === 0) {
                        // No <notations> block yet — insert one right before </note>
                        ctx.out.splice(i, 0,
                            '        <notations>',
                            stopTag,
                            '        </notations>'
                        );
                        return;
                    }
                }
            }
        }
    }

    function lookaheadBrokenRhythm(idx) {
        for (var j = idx + 1; j < rawTokens.length; j++) {
            var nextTok = rawTokens[j];
            if (/^[<>]+$/.test(nextTok)) {
                var n = nextTok.length;
                var denom = Math.pow(2, n);
                if (nextTok.charAt(0) === '>') {
                    return { curNum: 2 * denom - 1, curDen: denom, nextNum: 1, nextDen: denom };
                } else {
                    return { curNum: 1, curDen: denom, nextNum: 2 * denom - 1, nextDen: denom };
                }
            }
            if (nextTok.charAt(0) === '[' || patterns.noteRegex.test(nextTok)) {
                return null;
            }
        }
        return null;
    }

    for (var ti = 0; ti < rawTokens.length; ti++) {
        var tok = rawTokens[ti];

        if (tok.indexOf('@@P:') === 0) {
            ctx.out.push('      <direction placement="above"><direction-type><rehearsal>' + escapeXml(tok.slice(4, -2)) + '</rehearsal></direction-type></direction>');
            continue;
        }

        if (tok.indexOf('@@TXT:') === 0) {
            ctx.out.push('      <direction placement="above"><direction-type><words>' + escapeXml(tok.slice(6, -2)) + '</words></direction-type></direction>');
            continue;
        }

        if (tok.indexOf('@@CLEF:') === 0) {
            var cName = tok.slice(7, -2).toLowerCase();
            var cSign = (cName === 'bass') ? 'F' : 'G';
            var cLine = (cName === 'bass') ? '4' : '2';
            if (numStaves === 2) {
                ctx.out.push('      <attributes><clef number="' + staffNum + '"><sign>' + cSign + '</sign><line>' + cLine + '</line></clef></attributes>');
            } else {
                ctx.out.push('      <attributes><clef><sign>' + cSign + '</sign><line>' + cLine + '</line></clef></attributes>');
            }
            continue;
        }

        if (tok.indexOf('@@L:') === 0) {
            var lp = tok.slice(4, -2).trim().split('/');
            if (lp.length === 2) {
                ctx.meta.unitNum = parseInt(lp[0], 10) || 1;
                ctx.meta.unitDen = parseInt(lp[1], 10) || 8;
            }
            continue;
        }

        if (/^@@[MKQ]:/.test(tok)) {
            continue;
        }

        if (tok.charAt(0) === '"') {
            var inner = tok.slice(1, -1).trim();
            if (inner.charAt(0) === '^' || inner.charAt(0) === '_') {
                var placement = inner.charAt(0) === '_' ? 'below' : 'above';
                ctx.out.push('      <direction placement="' + placement + '"><direction-type><words>' + escapeXml(inner.slice(1)) + '</words></direction-type></direction>');
            } else {
                ctx.out.push(buildHarmonyXml(inner));
            }
            continue;
        }

        if ((tok.charAt(0) === '+' && tok.charAt(tok.length - 1) === '+') ||
            (tok.charAt(0) === '!' && tok.charAt(tok.length - 1) === '!')) {
            var decoRaw = tok.slice(1, -1).trim();
            var decoKey = decoRaw.toLowerCase();
            if (decoKey === 'segno') {
                ctx.out.push('      <direction placement="above"><direction-type><segno/></direction-type><sound segno="segno"/></direction>');
            } else if (decoKey === 'coda') {
                ctx.out.push('      <direction placement="above"><direction-type><coda/></direction-type><sound coda="coda"/></direction>');
            } else if (decoKey === 'startcoda') {
                ctx.out.push('      <direction placement="above"><direction-type><coda/></direction-type><direction-type><words font-weight="bold"> Coda</words></direction-type><sound tocoda="coda"/></direction>');
            } else if (decoKey === '>') {
                pendingDecorations.push('accent');
            } else {
                pendingDecorations.push(decoRaw);
            }
            continue;
        }

        if (tok === '(') {
            var sNum = slurState.nextNum++;
            slurState.stack.push(sNum);
            pendingSlurStarts.push(sNum);
            continue;
        }

        if (tok === ')') {
            if (slurState.stack.length > 0) {
                attachSlurStopToLastNote(slurState.stack.pop());
            }
            continue;
        }

        if (/^[<>]+$/.test(tok)) {
            continue;
        }

        if (tok.length === 1 && SHORT_DECORATION_MAP.hasOwnProperty(tok)) {
            pendingDecorations.push(SHORT_DECORATION_MAP[tok]);
            continue;
        }

        if (tok.charAt(0) === '{') {
            var gBody = tok.slice(1, -1).trim();
            var isSlashed = false;
            if (gBody.charAt(0) === '/') {
                isSlashed = true;
                gBody = gBody.slice(1);
            }
            var gNoteRegex = new RegExp('([\\^=_]*[A-Ga-g][,\']*(?:\\d+\\/\\d+|\\d+|\\/\\d*|\\/+)?)', 'g');
            var gm;
            while ((gm = gNoteRegex.exec(gBody)) !== null) {
                emitSingleNote(gm[1], ctx, {
                    overrideTie: false,
                    graceInfo: { slashed: isSlashed }
                });
            }
            continue;
        }

        if (/^\([2-9](?::\d*){0,2}$/.test(tok)) {
            var tParts = tok.slice(1).split(':');
            ctx.tuplet.num = parseInt(tParts[0], 10);
            ctx.tuplet.den = (tParts.length >= 2 && tParts[1] !== '')
                ? parseInt(tParts[1], 10)
                : (ctx.tuplet.num === 3 ? 2 : (ctx.tuplet.num === 2 ? 3 : ctx.tuplet.num - 1));
            ctx.tuplet.left = (tParts.length >= 3 && tParts[2] !== '')
                ? parseInt(tParts[2], 10)
                : ctx.tuplet.num;
            continue;
        }

        var bScale = { num: 1, den: 1 };
        if (brokenNext) {
            bScale = brokenNext;
            brokenNext = null;
        } else {
            var la = lookaheadBrokenRhythm(ti);
            if (la) {
                bScale = { num: la.curNum, den: la.curDen };
                brokenNext = { num: la.nextNum, den: la.nextDen };
            }
        }

        var curSlurStarts = pendingSlurStarts;
        var curSlurStops = pendingSlurStops;
        pendingSlurStarts = [];
        pendingSlurStops = [];

        if (tok.charAt(0) === '[') {
            var chMatch = /^\[([^\]]+)\](\d+\/\d+|\d+|\/\d*|\/+)?(-)?$/.exec(tok);
            if (chMatch) {
                var innerNoteRegex = new RegExp('(' + patterns.macroPattern + '[\\^=_]*[A-Ga-g][,\']*0?(?:\\d+\\/\\d+|\\d+|\\/\\d*|\\/+)?-?)', 'g');
                var innerNotes = [];
                var im;
                while ((im = innerNoteRegex.exec(chMatch[1])) !== null) {
                    innerNotes.push(im[1]);
                }
                var chordDeco = consumeDecorations();
                for (var idx = 0; idx < innerNotes.length; idx++) {
                    var noteOpts = {
                        isChordMember: idx > 0,
                        deco: idx === 0 ? chordDeco : null,
                        brokenNum: bScale.num,
                        brokenDen: bScale.den,
                        slurStarts: idx === 0 ? curSlurStarts : [],
                        slurStops: idx === 0 ? curSlurStops : [],
                        beamState: idx === 0 ? beamStates[ti] : null
                    };
                    if (chMatch[2]) noteOpts.overrideDurStr = chMatch[2];
                    if (chMatch[3]) noteOpts.overrideTie = (chMatch[3] === '-');
                    emitSingleNote(innerNotes[idx], ctx, noteOpts);
                }
                ctx.pendingHead = null;
            }
            continue;
        }

        emitSingleNote(tok, ctx, {
            deco: consumeDecorations(),
            brokenNum: bScale.num,
            brokenDen: bScale.den,
            slurStarts: curSlurStarts,
            slurStops: curSlurStops,
            beamState: beamStates[ti]
        });
        ctx.pendingHead = null;
    }

    if (pendingDecorations.length > 0) {
        var tailDeco = consumeDecorations();
        for (var tdi = 0; tdi < tailDeco.directions.length; tdi++) {
            ctx.out.push(tailDeco.directions[tdi]);
        }
    }

    return ctx.out;
}

function buildHarmonyXml(chordStr) {
    var parts = chordStr.split('/');
    var main = parts[0];
    var bass = parts[1] || '';

    var rm = /^([A-G])([#b]?)(.*)$/.exec(main);
    if (!rm) {
        return '      <direction placement="above"><direction-type><words>' + escapeXml(chordStr) + '</words></direction-type></direction>';
    }

    var rootStep = rm[1];
    var rootAlter = rm[2] === '#' ? 1 : (rm[2] === 'b' ? -1 : 0);
    var suffix = rm[3];

    var kind = 'major';
    if (/^ma7|^maj7/i.test(suffix)) kind = 'major-seventh';
    else if (/^mi7b5|^m7b5/i.test(suffix)) kind = 'half-diminished';
    else if (/^mi6|^m6/i.test(suffix)) kind = 'minor-sixth';
    else if (/^mi7|^m7/i.test(suffix)) kind = 'minor-seventh';
    else if (/^mi|^m/i.test(suffix)) kind = 'minor';
    else if (/^7sus/i.test(suffix)) kind = 'suspended-fourth';
    else if (/^dim7/i.test(suffix)) kind = 'diminished-seventh';
    else if (/^7/.test(suffix)) kind = 'dominant';

    var h = '      <harmony>';
    h += '<root><root-step>' + rootStep + '</root-step>';
    if (rootAlter !== 0) h += '<root-alter>' + rootAlter + '</root-alter>';
    h += '</root>';
    h += '<kind text="' + escapeXml(suffix) + '">' + kind + '</kind>';

    if (bass) {
        var bm = /^([A-G])([#b]?)$/.exec(bass);
        if (bm) {
            var bAlter = bm[2] === '#' ? 1 : (bm[2] === 'b' ? -1 : 0);
            h += '<bass><bass-step>' + bm[1] + '</bass-step>';
            if (bAlter !== 0) h += '<bass-alter>' + bAlter + '</bass-alter>';
            h += '</bass>';
        }
    }

    var degrees = [];
    if (/#5|\+5/.test(suffix)) degrees.push('<degree><degree-value>5</degree-value><degree-alter>1</degree-alter><degree-type>alter</degree-type></degree>');
    if (/b5|-5/.test(suffix)) degrees.push('<degree><degree-value>5</degree-value><degree-alter>-1</degree-alter><degree-type>alter</degree-type></degree>');
    if (/#9|\+9/.test(suffix)) degrees.push('<degree><degree-value>9</degree-value><degree-alter>1</degree-alter><degree-type>alter</degree-type></degree>');
    if (/b9|-9/.test(suffix)) degrees.push('<degree><degree-value>9</degree-value><degree-alter>-1</degree-alter><degree-type>alter</degree-type></degree>');
    if (/#11|\+11/.test(suffix)) degrees.push('<degree><degree-value>11</degree-value><degree-alter>1</degree-alter><degree-type>alter</degree-type></degree>');
    if (/b13|-13/.test(suffix)) degrees.push('<degree><degree-value>13</degree-value><degree-alter>-1</degree-alter><degree-type>alter</degree-type></degree>');
    if (degrees.length > 0) {
        h += degrees.join('');
    }

    h += '</harmony>';
    return h;
}

var DIVISIONS = 48; // Handles 64th notes, double-dotted 32nds, and triplets cleanly

function divisionsToNoteType(divs) {
    var table = [
        { d: DIVISIONS * 8,                 type: 'breve',   dots: 0 },
        { d: Math.round(DIVISIONS * 7),     type: 'whole',   dots: 2 },
        { d: DIVISIONS * 6,                 type: 'whole',   dots: 1 },
        { d: DIVISIONS * 4,                 type: 'whole',   dots: 0 },
        { d: Math.round(DIVISIONS * 3.5),   type: 'half',    dots: 2 },
        { d: DIVISIONS * 3,                 type: 'half',    dots: 1 },
        { d: DIVISIONS * 2,                 type: 'half',    dots: 0 },
        { d: Math.round(DIVISIONS * 1.75),  type: 'quarter', dots: 2 },
        { d: Math.round(DIVISIONS * 1.5),   type: 'quarter', dots: 1 },
        { d: DIVISIONS,                     type: 'quarter', dots: 0 },
        { d: Math.round(DIVISIONS * 0.875), type: 'eighth',  dots: 2 },
        { d: Math.round(DIVISIONS * 0.75),  type: 'eighth',  dots: 1 },
        { d: Math.round(DIVISIONS / 2),     type: 'eighth',  dots: 0 },
        { d: Math.round(DIVISIONS * 0.4375),type: '16th',    dots: 2 },
        { d: Math.round(DIVISIONS * 0.375), type: '16th',    dots: 1 },
        { d: Math.round(DIVISIONS / 4),     type: '16th',    dots: 0 },
        { d: Math.round(DIVISIONS * 0.21875),type: '32nd',   dots: 2 },
        { d: Math.round(DIVISIONS * 0.1875),type: '32nd',    dots: 1 },
        { d: Math.round(DIVISIONS / 8),     type: '32nd',    dots: 0 },
        { d: Math.round(DIVISIONS / 16),    type: '64th',    dots: 0 }
    ];
    for (var i = 0; i < table.length; i++) {
        if (divs >= table[i].d) return table[i];
    }
    return { type: '64th', dots: 0 };
}

function parseMeter(str) {
    if (str === 'C') return { num: 4, den: 4 };
    if (str === 'C|') return { num: 2, den: 2 };
    var p = str.split('/');
    if (p.length === 2) return { num: parseInt(p[0], 10) || 4, den: parseInt(p[1], 10) || 4 };
    return { num: 4, den: 4 };
}

function keyToFifths(keyStr) {
    var clean = String(keyStr || 'C').replace(/\s+/g, '');
    var modeOffsets = { '': 0, 'maj': 0, 'ion': 0, 'mix': -1, 'dor': -2, 'm': -3, 'min': -3, 'aeo': -3, 'phr': -4, 'lyd': 1, 'loc': -5 };
    var tonicFifths = { 'C': 0, 'G': 1, 'D': 2, 'A': 3, 'E': 4, 'B': 5, 'F#': 6, 'C#': 7, 'F': -1, 'Bb': -2, 'Eb': -3, 'Ab': -4, 'Db': -5, 'Gb': -6, 'Cb': -7 };
    var m = /^([A-G][#b]?)(.*)$/i.exec(clean);
    if (!m) return 0;
    var tonic = m[1].charAt(0).toUpperCase() + m[1].slice(1);
    var mode = m[2].toLowerCase() === 'm' ? 'm' : m[2].toLowerCase().substring(0, 3);
    var base = tonicFifths.hasOwnProperty(tonic) ? tonicFifths[tonic] : 0;
    var offset = modeOffsets.hasOwnProperty(mode) ? modeOffsets[mode] : 0;
    return Math.max(-7, Math.min(7, base + offset));
}

function fifthsToAccidentals(fifths) {
    var sharps = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
    var flats = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
    var map = {};
    if (fifths > 0) {
        for (var i = 0; i < fifths; i++) map[sharps[i]] = 1;
    } else if (fifths < 0) {
        for (var j = 0; j < Math.abs(fifths); j++) map[flats[j]] = -1;
    }
    return map;
}

function escapeXml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

