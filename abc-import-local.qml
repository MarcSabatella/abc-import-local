import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Dialogs as QtDialogs
import MuseScore 3.0
import FileIO 3.0
import "abc2xml.js" as Abc2Xml

MuseScore {
    id: root
    title: "ABC Import (Local)"
    description: "Convert and import ABC notation directly into MuseScore using the local abc2xml.js converter."
    pluginType: "dialog"
    thumbnailName: "abc-import-local.png"
    requiresScore: false
    version: "1.0"
    width: 720
    height: 560

    property string currentAbcPath: ""
    property string pendingXmlText: ""
    property string defaultMusicXmlName: "Untitled.musicxml"
    property string lastXmlPath: ""          // "" = no previously generated MusicXML associated
    property string lastDir: ""              // optional: preserve last used folder if you already have one
    property bool importAfterLoad: false
    property bool overwriteExisting: true

    FileIO {
        id: abcFileIo
        onError: function(msg) {
            statusText.text = "ABC file error: " + msg;
        }
    }

    FileIO {
        id: xmlFileIo
        onError: function(msg) {
            statusText.text = "MusicXML file error: " + msg;
        }
    }

    function pathToFileUrl(filePath) {
        var normalized = String(filePath || "").replace(/\\/g, "/");
        if (!normalized) return "";
        if (normalized.charAt(0) === "/") {
            return "file://" + normalized;      // Linux / macOS: file:///path/...
        }
        return "file:///" + normalized;         // Windows: file:///C:/path/...
    }

    function resetToNew() {
        abcEditor.text = ""
        currentAbcPath = ""
        lastXmlPath = ""
        // Reset save dialog default filename
        xmlSaveDialog.currentFile = pathToFileUrl(
            lastDir ? (lastDir + "/" + defaultMusicXmlName) : ("/" + defaultMusicXmlName)
        );
        statusText.text = "New — " + defaultMusicXmlName
    }

    function urlToPath(fileUrl) {
        var path = String(fileUrl || "");
        if (path.indexOf("file:///") === 0) {
            // Keep leading '/' on Unix; strip it on Windows drive paths like /C:/...
            path = path.substring(7);
            if (/^\/[A-Za-z]:\//.test(path)) {
                path = path.substring(1);
            }
        } else if (path.indexOf("file://") === 0) {
            path = path.substring(7);
        }
        return decodeURIComponent(path);
    }

    function deriveXmlPath(abcPath) {
        if (!abcPath) return "";
        if (/\.[^\/\\]+$/.test(abcPath)) {
            return abcPath.replace(/\.[^\/\\]+$/, ".musicxml");
        }
        return abcPath + ".musicxml";
    }

    function makeUniqueXmlPath(basePath) {
        var dirAndStem = basePath.replace(/\.musicxml$/i, "");
        var candidate = basePath;
        var counter = 1;
        xmlFileIo.source = candidate;
        while (xmlFileIo.exists()) {
            candidate = dirAndStem + "-" + counter + ".musicxml";
            xmlFileIo.source = candidate;
            counter++;
        }
        return candidate;
    }

    function writeAndOpenMusicXml(targetPath, xmlText) {
        xmlFileIo.source = targetPath;
        if (xmlFileIo.exists()) {
            xmlFileIo.remove();
        }
        var ok = xmlFileIo.write(xmlText);
        if (!ok) {
            statusText.text = "Failed to write MusicXML: " + targetPath;
            return false;
        }
        statusText.text = "Imported: " + targetPath;
        readScore(targetPath);
        return true;
    }

    function importAbcContent(abcText, abcPath) {
        if (!abcText || !abcText.trim()) {
            statusText.text = "Nothing to import — file or editor appears empty.";
            return;
        }

        var xml = "";
        try {
            xml = Abc2Xml.convert(abcText);
        } catch (err) {
            statusText.text = "Conversion error: " + err;
            return;
        }

        pendingXmlText = xml;

        if (abcPath) {
            var targetPath = deriveXmlPath(abcPath);
            if (!overwriteExisting) {
                targetPath = makeUniqueXmlPath(targetPath);
            }
            writeAndOpenMusicXml(targetPath, xml);
        } else {
            if (!lastXmlPath) {
                xmlSaveDialog.currentFile = pathToFileUrl(
                    lastDir ? (lastDir + "/" + defaultMusicXmlName) : ("/" + defaultMusicXmlName)
                );
            }
            xmlSaveDialog.open();
        }
    }

    function runImport() {
        importAbcContent(abcEditor.text, currentAbcPath);
    }

    function writeAbcFile(targetPath) {
        abcFileIo.source = targetPath;
        if (abcFileIo.exists()) {
            abcFileIo.remove();
        }
        var ok = abcFileIo.write(abcEditor.text);
        if (!ok) {
            statusText.text = "Failed to save ABC: " + targetPath;
            return false;
        }
        currentAbcPath = targetPath;
        statusText.text = "Saved: " + targetPath;
        return true;
    }

    function saveAbc() {
        if (currentAbcPath) {
            writeAbcFile(currentAbcPath);
        } else {
            abcSaveDialog.currentFile = pathToFileUrl(
                lastDir ? (lastDir + "/Untitled.abc") : "/Untitled.abc"
            );
            abcSaveDialog.open();
        }
    }

    QtDialogs.FileDialog {
        id: abcOpenDialog
        title: "Open ABC File"
        fileMode: QtDialogs.FileDialog.OpenFile
        nameFilters: ["ABC files (*.abc *.txt)", "All files (*)"]
        onAccepted: {
            var path = urlToPath(selectedFile);
            var slashIdx = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
            if (slashIdx > 0) {
                lastDir = path.substring(0, slashIdx);
            }
            abcFileIo.source = path;
            var content = abcFileIo.read();
            if (content === undefined || content === null) {
                statusText.text = "Failed to read: " + path;
                importAfterLoad = false;
                return;
            }

            if (importAfterLoad) {
                importAfterLoad = false;
                importAbcContent(content, path);
            } else {
                currentAbcPath = path;
                abcEditor.text = content;
                statusText.text = "Loaded: " + path;
            }
        }
        onRejected: {
            importAfterLoad = false;
        }
    }

    QtDialogs.FileDialog {
        id: xmlSaveDialog
        title: "Save MusicXML As"
        fileMode: QtDialogs.FileDialog.SaveFile
        nameFilters: ["MusicXML files (*.musicxml *.xml)", "All files (*)"]
        defaultSuffix: "musicxml"
        onAccepted: {
            var path = urlToPath(selectedFile);
            if (!/\.(musicxml|xml)$/i.test(path)) {
                path += ".musicxml";
            }
            var slashIdx = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
            if (slashIdx > 0) {
                lastDir = path.substring(0, slashIdx);
            }
            lastXmlPath = path
            writeAndOpenMusicXml(path, pendingXmlText);
        }
    }

    QtDialogs.FileDialog {
        id: abcSaveDialog
        title: "Save ABC File As"
        fileMode: QtDialogs.FileDialog.SaveFile
        nameFilters: ["ABC files (*.abc *.txt)", "All files (*)"]
        defaultSuffix: "abc"
        onAccepted: {
            var path = urlToPath(selectedFile);
            if (!/\.(abc|txt)$/i.test(path)) {
                path += ".abc";
            }
            var slashIdx = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
            if (slashIdx > 0) {
                lastDir = path.substring(0, slashIdx);
            }
            writeAbcFile(path);
        }
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 12
        spacing: 10

        // Overview & global option
        ColumnLayout {
            Layout.fillWidth: true
            spacing: 4

            Label {
                Layout.fillWidth: true
                text: "Select an ABC file to convert and import automatically, or edit below first.\n" +
                      "Note: ABC is converted to MusicXML in the same folder before opening."
                wrapMode: Text.WordWrap
                opacity: 0.85
            }

            CheckBox {
                id: overwriteCheckBox
                text: "Overwrite existing MusicXML file"
                checked: root.overwriteExisting
                onToggled: root.overwriteExisting = checked
            }
        }

        Rectangle {
            Layout.fillWidth: true
            height: 1
            color: "#cccccc"
        }

        // Quick-import section (bypasses editor)
        RowLayout {
            Layout.fillWidth: true
            spacing: 8

            Button {
                text: "Convert and Import ABC File..."
                highlighted: true
                onClicked: {
                    importAfterLoad = true;
                    abcOpenDialog.open();
                }
            }

            Item { Layout.fillWidth: true }
        }

        Rectangle {
            Layout.fillWidth: true
            height: 1
            color: "#cccccc"
        }

        // Editor section
        RowLayout {
            Layout.fillWidth: true
            spacing: 8

            Label {
                text: "ABC Editor"
                font.bold: true
            }

            Button {
                text: "New"
                onClicked: resetToNew()
            }

            Button {
                text: "Load…"
                onClicked: {
                    importAfterLoad = false;
                    abcOpenDialog.open();
                }
            }

            Button {
                text: "Save"
                onClicked: saveAbc()
            }

            Button {
                text: "Convert and Import"
                onClicked: runImport()
            }

            Item { Layout.fillWidth: true }
        }

        Label {
            id: abcFileLabel
            Layout.fillWidth: true
            elide: Text.ElideMiddle
            opacity: currentAbcPath ? 0.85 : 0.6
            text: currentAbcPath ? currentAbcPath.replace(/^.*[\\\/]/, "") : "Untitled (unsaved)"
        }

        ScrollView {
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true

            TextArea {
                id: abcEditor
                font.family: "monospace"
                placeholderText: "Load an .abc file or paste ABC notation here…"
                selectByMouse: true
                wrapMode: TextEdit.NoWrap
            }
        }

        RowLayout {
            Layout.fillWidth: true
            spacing: 8

            Label {
                id: statusText
                Layout.fillWidth: true
                elide: Text.ElideMiddle
                text: "Ready (abc2xml.js v" + Abc2Xml.VERSION + ")"
            }

            Button {
                text: "Close"
                onClicked: {
                    quit()
                }
            }
        }
    }
}
