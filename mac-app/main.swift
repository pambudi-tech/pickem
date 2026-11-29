// PickEm Helper — puts real files (GIFs, videos) on the macOS clipboard for the PickEm extension.
//
// Chrome starts this program when PickEm asks for it (native messaging) and stops it when done.
// It never opens a window, never listens on the network, and only PickEm's extension ID may use it
// (see the allowed_origins in the host manifest that install.sh writes).
//
// Protocol: each message is a 4-byte little-endian length followed by that many bytes of JSON.
//   {cmd:"ping"}                                  -> {ok:true, version}
//   {cmd:"begin", name:"clip.mp4"}                -> starts a new file
//   {cmd:"chunk", b64:"..."}  (repeated)          -> appends base64 data
//   {cmd:"end"}                                   -> {done:true, path}; file is now on the clipboard
import AppKit
import Foundation

let version = "1.1.0"
let input = FileHandle.standardInput
let output = FileHandle.standardOutput

func readMessage() -> [String: Any]? {
    let header = input.readData(ofLength: 4)
    guard header.count == 4 else { return nil }
    let length = header.withUnsafeBytes { UInt32(littleEndian: $0.loadUnaligned(as: UInt32.self)) }
    var body = Data()
    while body.count < Int(length) {
        let part = input.readData(ofLength: Int(length) - body.count)
        if part.isEmpty { return nil }
        body.append(part)
    }
    return (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
}

func send(_ object: [String: Any]) {
    guard let body = try? JSONSerialization.data(withJSONObject: object) else { return }
    var length = UInt32(body.count).littleEndian
    output.write(Data(bytes: &length, count: 4))
    output.write(body)
}

// Copies land in ~/Library/Caches/PickEm/<random>/<name>; anything older than 2 days is removed.
let cacheRoot = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("PickEm", isDirectory: true)

func cleanOldCopies() {
    let fm = FileManager.default
    guard let dirs = try? fm.contentsOfDirectory(at: cacheRoot, includingPropertiesForKeys: [.contentModificationDateKey]) else { return }
    let cutoff = Date().addingTimeInterval(-2 * 24 * 3600)
    for dir in dirs {
        let date = (try? dir.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast
        if date < cutoff { try? fm.removeItem(at: dir) }
    }
}

func safeName(_ raw: String) -> String {
    var name = (raw as NSString).lastPathComponent
    name = name.replacingOccurrences(of: ":", with: "-").trimmingCharacters(in: .whitespacesAndNewlines)
    if name.isEmpty || name.hasPrefix(".") { name = "PickEm-" + name }
    // Shorten long names without cutting off the extension (".jpg" must survive)
    if name.count <= 120 { return name }
    let ext = (name as NSString).pathExtension
    let base = (name as NSString).deletingPathExtension
    return ext.isEmpty || ext.count > 5 ? String(name.prefix(120)) : String(base.prefix(119 - ext.count)) + "." + ext
}

func putOnClipboard(_ file: URL) {
    if ProcessInfo.processInfo.environment["PICKEM_DRYRUN"] != nil { return } // for testing
    let item = NSPasteboardItem()
    item.setString(file.absoluteString, forType: .fileURL)           // paste as a file (Finder, Slack, Messages…)
    item.setString(file.path, forType: .string)
    let ext = file.pathExtension.lowercased()
    if ext == "gif", let data = try? Data(contentsOf: file) {       // apps that take GIF data directly
        item.setData(data, forType: NSPasteboard.PasteboardType("com.compuserve.gif"))
    } else if ["png", "jpg", "jpeg", "webp", "heic", "tif", "tiff", "bmp", "avif"].contains(ext),
              let image = NSImage(contentsOf: file), let tiff = image.tiffRepresentation {
        // still images: also as picture data, so design apps (Figma, Photoshop…) paste the image itself
        item.setData(tiff, forType: .tiff)
        if let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) { item.setData(png, forType: .png) }
    }
    let board = NSPasteboard.general
    board.clearContents()
    board.writeObjects([item])
}

var current: (handle: FileHandle, url: URL)? = nil

func fail(_ message: String) {
    if let c = current { try? c.handle.close(); try? FileManager.default.removeItem(at: c.url.deletingLastPathComponent()) }
    current = nil
    send(["error": message])
}

while let message = readMessage() {
    switch message["cmd"] as? String ?? "" {
    case "ping":
        send(["ok": true, "version": version])

    case "begin":
        cleanOldCopies()
        let dir = cacheRoot.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = dir.appendingPathComponent(safeName(message["name"] as? String ?? "file"))
            FileManager.default.createFile(atPath: url.path, contents: nil)
            current = (try FileHandle(forWritingTo: url), url)
            send(["ready": true])
        } catch { fail("Couldn’t create the file: \(error.localizedDescription)") }

    case "chunk":
        guard let c = current else { fail("No file started"); break }
        guard let b64 = message["b64"] as? String, let data = Data(base64Encoded: b64) else { fail("Bad data"); break }
        c.handle.write(data)

    case "end":
        guard let c = current else { fail("No file started"); break }
        try? c.handle.close()
        current = nil
        putOnClipboard(c.url)
        send(["done": true, "path": c.url.path])

    default:
        send(["error": "Unknown command"])
    }
}
