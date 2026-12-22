import SwiftUI
import UIKit
import WebKit

@main
struct PokerEntraineurApp: App {
    var body: some Scene {
        WindowGroup {
            PageJeu()
                .ignoresSafeArea()
                .background(Color.black.ignoresSafeArea())
                .statusBarHidden(true)
                .persistentSystemOverlays(.hidden)
                .onAppear { UIApplication.shared.isIdleTimerDisabled = true } // l'écran reste allumé
        }
    }
}

/// Affiche la page embarquée dans l'appli. Aucun accès à internet.
struct PageJeu: UIViewRepresentable {
    func makeCoordinator() -> Relais { Relais() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(context.coordinator, forURLScheme: "poker")
        config.userContentController.add(context.coordinator, name: "sauver")
        if let json = Sauvegarde.lire() {
            config.userContentController.addUserScript(
                WKUserScript(source: "window.__sauvegarde = \(json);", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let vue = WKWebView(frame: .zero, configuration: config)
        vue.isOpaque = false
        vue.backgroundColor = .black
        vue.scrollView.contentInsetAdjustmentBehavior = .never
        vue.scrollView.bounces = false
        context.coordinator.vue = vue
        vue.load(URLRequest(url: URL(string: "poker://appli/index.html")!))
        return vue
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

/// Copie des profils et du bilan dans un fichier, visible dans l'app Fichiers.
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

final class Relais: NSObject, WKURLSchemeHandler, WKScriptMessageHandler {
    weak var vue: WKWebView?

    // Sert la page depuis l'appli
    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        let page = Bundle.main.url(forResource: "index", withExtension: "html")
            ?? Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web")
        guard let demande = urlSchemeTask.request.url, demande.path == "/index.html",
              let page = page, let data = try? Data(contentsOf: page) else {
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
        guard corps["partager"] as? Bool == true, let vue = vue,
              let ecran = vue.window?.rootViewController else { return }
        let partage = UIActivityViewController(activityItems: [Sauvegarde.fichier], applicationActivities: nil)
        partage.popoverPresentationController?.sourceView = vue
        partage.popoverPresentationController?.sourceRect = CGRect(x: vue.bounds.midX, y: vue.bounds.midY, width: 1, height: 1)
        ecran.present(partage, animated: true)
    }
}
