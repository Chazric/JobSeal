import AVFoundation
import Capacitor
import Photos
import UIKit
import UniformTypeIdentifiers

/// Records job video in HD. The web view's own camera input always records at 480x360.
@objc(JobSealVideoPlugin)
public class JobSealVideoPlugin: CAPPlugin, CAPBridgedPlugin, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    public let identifier = "JobSealVideoPlugin"
    public let jsName = "JobSealVideo"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "record", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shrink", returnType: CAPPluginReturnPromise)
    ]

    private static let maxSeconds: TimeInterval = 300
    /// 1080p is kept as recorded up to the first size; longer clips are reduced so the phone can fingerprint and back them up.
    private static let reductions: [(over: Int, preset: String)] = [
        (60 * 1024 * 1024, AVAssetExportPreset1280x720),
        (190 * 1024 * 1024, AVAssetExportPreset960x540)
    ]

    private var pending: CAPPluginCall?
    private var clip: URL?

    @objc func record(_ call: CAPPluginCall) {
        guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
            call.reject("No camera on this device", "camera_unavailable")
            return
        }
        AVCaptureDevice.requestAccess(for: .video) { granted in
            guard granted else {
                call.reject("Camera permission denied", "camera_denied")
                return
            }
            AVCaptureDevice.requestAccess(for: .audio) { _ in
                DispatchQueue.main.async { self.present(call) }
            }
        }
    }

    private func present(_ call: CAPPluginCall) {
        guard pending == nil, let host = bridge?.viewController else {
            call.reject("Camera is already open", "camera_busy")
            return
        }
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.mediaTypes = [UTType.movie.identifier]
        picker.cameraCaptureMode = .video
        picker.videoQuality = .typeHigh
        picker.videoMaximumDuration = JobSealVideoPlugin.maxSeconds
        picker.modalPresentationStyle = .fullScreen
        picker.delegate = self
        pending = call
        host.present(picker, animated: true)
    }

    public func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
        pending?.resolve(["cancelled": true])
        pending = nil
    }

    public func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        guard let call = pending else { return }
        pending = nil
        guard let recorded = info[.mediaURL] as? URL else {
            call.reject("The camera returned no video")
            return
        }
        let kept = JobSealVideoPlugin.tempFile(recorded.pathExtension.isEmpty ? "mov" : recorded.pathExtension)
        do {
            try FileManager.default.moveItem(at: recorded, to: kept)
        } catch {
            call.reject("Could not keep the recording: \(error.localizedDescription)")
            return
        }
        clip = kept
        reduce(kept, step: 0) { url in
            self.clip = url
            guard let webPath = self.bridge?.portablePath(fromLocalURL: url)?.absoluteString else {
                call.reject("Could not open the recording")
                return
            }
            call.resolve(["webPath": webPath, "format": url.pathExtension.lowercased()])
        }
    }

    /// Clears the temporary clip. With `keepInPhotos`, a recording JobSeal could not save goes to Photos first.
    @objc func finish(_ call: CAPPluginCall) {
        guard let url = clip else {
            call.resolve(["kept": false])
            return
        }
        guard call.getBool("keepInPhotos", false) else {
            try? FileManager.default.removeItem(at: url)
            clip = nil
            call.resolve(["kept": false])
            return
        }
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                call.resolve(["kept": false])
                return
            }
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url)
            }, completionHandler: { ok, _ in
                if ok {
                    try? FileManager.default.removeItem(at: url)
                    DispatchQueue.main.async { self.clip = nil }
                }
                call.resolve(["kept": ok])
            })
        }
    }

    /// Makes a copy no bigger than `maxBytes` under the same name, for email. Resolves without a `uri` when none fits.
    @objc func shrink(_ call: CAPPluginCall) {
        guard let uri = call.getString("uri"), let source = URL(string: uri), let maxBytes = call.getInt("maxBytes") else {
            call.reject("uri and maxBytes are required")
            return
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("jobseal_send", isDirectory: true)
        try? FileManager.default.removeItem(at: folder)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        } catch {
            call.reject(error.localizedDescription)
            return
        }
        let out = folder.appendingPathComponent(source.deletingPathExtension().lastPathComponent).appendingPathExtension("mp4")
        fit(source, into: out, maxBytes: maxBytes, presets: [AVAssetExportPreset1280x720, AVAssetExportPreset960x540, AVAssetExportPreset640x480]) { ok in
            call.resolve(ok ? ["uri": out.absoluteString] : [:])
        }
    }

    private func fit(_ source: URL, into out: URL, maxBytes: Int, presets: [String], done: @escaping (Bool) -> Void) {
        guard let preset = presets.first else {
            done(false)
            return
        }
        let next = { self.fit(source, into: out, maxBytes: maxBytes, presets: Array(presets.dropFirst()), done: done) }
        guard let export = AVAssetExportSession(asset: AVURLAsset(url: source), presetName: preset) else {
            next()
            return
        }
        export.outputURL = out
        export.outputFileType = .mp4
        export.shouldOptimizeForNetworkUse = true
        export.exportAsynchronously {
            if export.status == .completed && JobSealVideoPlugin.size(out) <= maxBytes {
                done(true)
                return
            }
            try? FileManager.default.removeItem(at: out)
            next()
        }
    }

    private static func tempFile(_ ext: String) -> URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("jobseal_\(UUID().uuidString)").appendingPathExtension(ext)
    }

    private static func size(_ url: URL) -> Int {
        (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
    }

    private func reduce(_ source: URL, step: Int, current: URL? = nil, done: @escaping (URL) -> Void) {
        let best = current ?? source
        let steps = JobSealVideoPlugin.reductions
        guard step < steps.count, JobSealVideoPlugin.size(best) > steps[step].over,
              let export = AVAssetExportSession(asset: AVURLAsset(url: source), presetName: steps[step].preset) else {
            if best != source { try? FileManager.default.removeItem(at: source) }
            DispatchQueue.main.async { done(best) }
            return
        }
        let out = JobSealVideoPlugin.tempFile("mp4")
        export.outputURL = out
        export.outputFileType = .mp4
        export.exportAsynchronously {
            let smaller = export.status == .completed && JobSealVideoPlugin.size(out) < JobSealVideoPlugin.size(best)
            let next = smaller ? out : best
            for stale in [out, best] where stale != next && stale != source {
                try? FileManager.default.removeItem(at: stale)
            }
            self.reduce(source, step: step + 1, current: next, done: done)
        }
    }
}
