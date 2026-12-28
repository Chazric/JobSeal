import Capacitor
import QuickLook
import UIKit

/// Shows a saved PDF full screen, with the system's print and share buttons. The web view cannot open one itself.
@objc(JobSealPdfPlugin)
public class JobSealPdfPlugin: CAPPlugin, CAPBridgedPlugin, QLPreviewControllerDataSource {
    public let identifier = "JobSealPdfPlugin"
    public let jsName = "JobSealPdf"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]

    private var file: URL?

    @objc func open(_ call: CAPPluginCall) {
        guard let uri = call.getString("uri"), let url = URL(string: uri), FileManager.default.fileExists(atPath: url.path) else {
            call.reject("PDF not found")
            return
        }
        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController, host.presentedViewController == nil else {
                call.reject("Another screen is already open")
                return
            }
            self.file = url
            let viewer = QLPreviewController()
            viewer.dataSource = self
            viewer.modalPresentationStyle = .fullScreen
            host.present(viewer, animated: true) { call.resolve() }
        }
    }

    public func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
        file == nil ? 0 : 1
    }

    public func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        (file ?? URL(fileURLWithPath: "/")) as NSURL
    }
}
