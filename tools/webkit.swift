// The same page in WebKit, the engine of Safari: swift tools/webkit.swift (macOS). Silent: the sound goes through a gain of 0.
import AppKit
import WebKit
let port = Int.random(in: 20000...45000), root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("docs").path
let server = Process(); server.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
server.arguments = ["-m", "http.server", "\(port)", "--bind", "127.0.0.1", "--directory", root]; server.standardError = FileHandle.nullDevice; server.standardOutput = FileHandle.nullDevice
try! server.run()
let conf = WKWebViewConfiguration(); conf.websiteDataStore = .nonPersistent(); conf.mediaTypesRequiringUserActionForPlayback = []
conf.userContentController.addUserScript(WKUserScript(source: """
  window.errs = []; addEventListener('error', e => errs.push(e.message)); addEventListener('unhandledrejection', e => errs.push(String(e.reason)));
  const join = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function(to, ...more){ if (to !== this.context.destination) return join.call(this, to, ...more); window.an = this; const g = this.context.createGain(); g.gain.value = 0; join.call(this, g); return join.call(g, to); };
  window.loud = () => { const d = new Float32Array(1024); an.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); };
  window.key = (type, key, code) => dispatchEvent(new KeyboardEvent(type, { key, code, cancelable: true }));
  """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 860), configuration: conf)
// A page without a window counts as hidden, and WebKit gives those no sound. This one is see-through and takes no clicks.
let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860), styleMask: .borderless, backing: .buffered, defer: false)
win.contentView = web; win.alphaValue = 0.01; win.ignoresMouseEvents = true
var bad = 0
func ok(_ c: Bool, _ t: String) { print((c ? "ok   " : "FAIL ") + t); if !c { bad += 1 } }
@MainActor func js(_ s: String) async -> String { do { return "\(try await web.callAsyncJavaScript(s, contentWorld: .page) ?? "nil")" } catch { return "error: \(error)" } }
func nap(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }
Task { @MainActor in
  await nap(0.8); web.load(URLRequest(url: URL(string: "http://127.0.0.1:\(port)/#4")!)); await nap(1.8)
  ok(await js("const c = document.getElementById('screen'), d = c.getContext('2d').getImageData(0, 0, 640, 400).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200) n++; return n > 2000 ? 'drawn' : String(n)") == "drawn", "the screen draws")
  _ = try? await web.evaluateJavaScript("key('keydown', 'a', 'KeyA'); 1"); await nap(1.5)
  let a = await js("return loud()"); ok((Double(a) ?? 0) > 0.03, "a key plays: " + a)
  _ = await js("key('keyup', 'a', 'KeyA')"); await nap(2); let b = await js("return loud()"); ok((Double(b) ?? 1) < 0.002, "and stops: " + b)
  _ = await js("key('keydown', ' ', 'Space')"); let c = await js("let m = 0; for (let i = 0; i < 12; i++) { await new Promise(r => setTimeout(r, 150)); m = Math.max(m, loud()); } return m"); ok((Double(c) ?? 0) > 0.1, "the song plays: " + c)
  let e = await js("return errs.join(' | ')"); ok(e.isEmpty, "no errors " + e)
  server.terminate(); exit(bad == 0 ? 0 : 1)
}
DispatchQueue.main.asyncAfter(deadline: .now() + 40) { print("FAIL took too long"); server.terminate(); exit(1) }
let app = NSApplication.shared; app.setActivationPolicy(.accessory); win.orderFrontRegardless(); app.run()
