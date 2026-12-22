import UIKit
import WebKit

/// Caméra à gauche, coup à jouer à droite. Tout se passe sur l'iPhone, sans internet.
final class EcranCoach: UIViewController, WKURLSchemeHandler, WKScriptMessageHandler {
    private let camera = Camera()
    private let vueCamera = VueCamera()
    private var page: WKWebView!
    private var dernierTexte = ""
    private var dernierEnvoi = Date.distantPast

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        vueCamera.apercu.session = camera.session
        vueCamera.apercu.videoGravity = .resizeAspect // toute l'image reste visible
        vueCamera.addGestureRecognizer(UIPinchGestureRecognizer(target: camera, action: #selector(Camera.pincer(_:))))
        view.addSubview(vueCamera)

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(self, forURLScheme: "poker")
        config.userContentController.add(self, name: "sauver")
        if let json = Sauvegarde.lire() {
            config.userContentController.addUserScript(
                WKUserScript(source: "window.__sauvegarde = \(json);", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        page = WKWebView(frame: .zero, configuration: config)
        page.isOpaque = false
        page.backgroundColor = .black
        page.scrollView.contentInsetAdjustmentBehavior = .never
        page.scrollView.isScrollEnabled = false
        view.addSubview(page)
        page.load(URLRequest(url: URL(string: "poker://appli/index.html")!))

        camera.surCode = { [weak self] texte in self?.envoyer(texte) }
        camera.surRefus = { [weak self] in self?.page.evaluateJavaScript("window.cameraRefusee && window.cameraRefusee()", completionHandler: nil) }
        let centre = NotificationCenter.default
        centre.addObserver(self, selector: #selector(reprendre), name: UIApplication.didBecomeActiveNotification, object: nil)
        centre.addObserver(self, selector: #selector(pause), name: UIApplication.didEnterBackgroundNotification, object: nil)
        camera.demarrer()
    }

    @objc private func reprendre() { camera.demarrer() }
    @objc private func pause() { camera.arreter() }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let marge = view.safeAreaInsets.left, moitie = (view.bounds.width / 2).rounded()
        vueCamera.frame = CGRect(x: marge, y: 0, width: moitie - marge, height: view.bounds.height)
        page.frame = CGRect(x: moitie, y: 0, width: view.bounds.width - moitie, height: view.bounds.height)
        vueCamera.orienter()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        vueCamera.orienter()
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.vueCamera.orienter() }
    }

    /// Un nouveau code part tout de suite ; le même code est rappelé deux fois par seconde (« table toujours visible »).
    private func envoyer(_ texte: String) {
        guard texte != dernierTexte || Date().timeIntervalSince(dernierEnvoi) > 0.5 else { return }
        dernierTexte = texte
        dernierEnvoi = Date()
        vueCamera.orienter()
        page.callAsyncJavaScript("return window.recevoir ? window.recevoir(texte) : false", arguments: ["texte": texte], in: nil, in: .page, completionHandler: nil)
    }

    // Sert la page depuis l'appli
    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        let adresse = Bundle.main.url(forResource: "index", withExtension: "html")
            ?? Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web")
        guard let demande = urlSchemeTask.request.url, demande.path == "/index.html",
              let fichier = adresse, let data = try? Data(contentsOf: fichier) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        urlSchemeTask.didReceive(URLResponse(url: demande, mimeType: "text/html", expectedContentLength: data.count, textEncodingName: "utf-8"))
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    // Reçoit la sauvegarde envoyée par la page
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let corps = message.body as? [String: Any], let json = corps["json"] as? String else { return }
        Sauvegarde.ecrire(json)
        guard corps["partager"] as? Bool == true else { return }
        let partage = UIActivityViewController(activityItems: [Sauvegarde.fichier], applicationActivities: nil)
        partage.popoverPresentationController?.sourceView = page
        present(partage, animated: true)
    }
}

/// Copie des profils dans un fichier, visible dans l'app Fichiers.
enum Sauvegarde {
    static var fichier: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("poker-sauvegarde.json")
    }

    static func lire() -> String? {
        guard let data = try? Data(contentsOf: fichier),
              (try? JSONSerialization.jsonObject(with: data)) != nil else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func ecrire(_ json: String) {
        try? json.data(using: .utf8)?.write(to: fichier, options: .atomic)
    }
}
