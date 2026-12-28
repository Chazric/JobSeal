import UIKit
import Capacitor

class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(JobSealStorePlugin())
        bridge?.registerPluginInstance(JobSealVideoPlugin())
        bridge?.registerPluginInstance(JobSealPdfPlugin())
    }
}
