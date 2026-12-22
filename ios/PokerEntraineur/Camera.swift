import AVFoundation
import UIKit

/// Filme en continu et lit le code affiché par la table. Aucune image n'est enregistrée.
final class Camera: NSObject, AVCaptureMetadataOutputObjectsDelegate {
    let session = AVCaptureSession()
    var surCode: ((String) -> Void)?
    var surRefus: (() -> Void)?

    private let file = DispatchQueue(label: "camera")
    private var appareil: AVCaptureDevice?
    private var zoomDepart: CGFloat = 1
    private var configuree = false

    func demarrer() {
        AVCaptureDevice.requestAccess(for: .video) { [weak self] accord in
            guard let self = self else { return }
            guard accord else {
                DispatchQueue.main.async { self.surRefus?() }
                return
            }
            self.file.async {
                if !self.configuree { self.configurer() }
                if self.configuree && !self.session.isRunning { self.session.startRunning() }
            }
        }
    }

    func arreter() {
        file.async { if self.session.isRunning { self.session.stopRunning() } }
    }

    private func configurer() {
        guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
              let entree = try? AVCaptureDeviceInput(device: camera) else { return }
        let sortie = AVCaptureMetadataOutput()
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        if session.canSetSessionPreset(.hd1920x1080) { session.sessionPreset = .hd1920x1080 }
        guard session.canAddInput(entree), session.canAddOutput(sortie) else { return }
        session.addInput(entree)
        session.addOutput(sortie)
        guard sortie.availableMetadataObjectTypes.contains(.qr) else { return }
        sortie.setMetadataObjectsDelegate(self, queue: .main)
        sortie.metadataObjectTypes = [.qr]
        if (try? camera.lockForConfiguration()) != nil {
            if camera.isFocusModeSupported(.continuousAutoFocus) { camera.focusMode = .continuousAutoFocus }
            if camera.isExposureModeSupported(.continuousAutoExposure) { camera.exposureMode = .continuousAutoExposure }
            camera.unlockForConfiguration()
        }
        appareil = camera
        configuree = true
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
        for objet in metadataObjects {
            if let code = objet as? AVMetadataMachineReadableCodeObject, let texte = code.stringValue { surCode?(texte) }
        }
    }

    /// Pincer l'image pour zoomer.
    @MainActor @objc func pincer(_ geste: UIPinchGestureRecognizer) {
        guard let camera = appareil else { return }
        if geste.state == .began { zoomDepart = camera.videoZoomFactor }
        let zoom = max(1, min(zoomDepart * geste.scale, min(4, camera.activeFormat.videoMaxZoomFactor)))
        if (try? camera.lockForConfiguration()) != nil {
            camera.videoZoomFactor = zoom
            camera.unlockForConfiguration()
        }
    }
}

/// L'image de la caméra, à gauche.
final class VueCamera: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var apercu: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }

    func orienter() {
        let sens = window?.windowScene?.interfaceOrientation
        let angle: CGFloat = sens == .landscapeLeft ? 180 : 0
        if let lien = apercu.connection, lien.isVideoRotationAngleSupported(angle) { lien.videoRotationAngle = angle }
    }
}
