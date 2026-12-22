import SwiftUI
import UIKit

@main
struct PokerEntraineurApp: App {
    var body: some Scene {
        WindowGroup {
            Ecran()
                .ignoresSafeArea()
                .statusBarHidden(true)
                .persistentSystemOverlays(.hidden)
                .onAppear { UIApplication.shared.isIdleTimerDisabled = true } // l'écran reste allumé
        }
    }
}

struct Ecran: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> EcranCoach { EcranCoach() }
    func updateUIViewController(_ controleur: EcranCoach, context: Context) {}
}
