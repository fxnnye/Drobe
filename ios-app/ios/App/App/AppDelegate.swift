import UIKit
import WebKit
import UserNotifications
import Vision
import CoreImage
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        JawnzPush.shared.attach()
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        JawnzPush.shared.gotToken(deviceToken.map { String(format: "%02x", $0) }.joined())
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        JawnzPush.shared.send("onError", error.localizedDescription)
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

/// Brücke für Push-Mitteilungen: die Web-App fragt über window.webkit.messageHandlers.jawnzPush, die App antwortet über window.JawnzPush.
final class JawnzPush: NSObject, WKScriptMessageHandler, UNUserNotificationCenterDelegate {
    static let shared = JawnzPush()
    private var attached = false
    private var token: String?
    private var pendingLink: String?
    private var holdPage = false // Schreibfeld im Chat hat den Fokus
    private var offsetWatch: NSKeyValueObservation?
    #if DEBUG
    private let env = "sandbox"
    #else
    private let env = "production"
    #endif

    private func bridgeWebView() -> WKWebView? {
        for scene in UIApplication.shared.connectedScenes {
            guard let ws = scene as? UIWindowScene else { continue }
            for w in ws.windows {
                if let vc = w.rootViewController as? CAPBridgeViewController, let wv = vc.webView { return wv }
            }
        }
        return nil
    }

    func attach() {
        guard !attached, let wv = bridgeWebView() else { return }
        wv.configuration.userContentController.add(self, name: "jawnzPush")
        wv.configuration.userContentController.addScriptMessageHandler(JawnzCut.shared, contentWorld: .page, name: "jawnzCut")
        NSLog("JAWNZ Bruecke verbunden")
        UNUserNotificationCenter.current().delegate = self
        // Tastatur: der Browser in der App meldet die Höhe nicht, deshalb meldet sie iOS selbst an die Seite
        NotificationCenter.default.addObserver(forName: UIResponder.keyboardWillChangeFrameNotification, object: nil, queue: .main) { [weak self] n in
            guard let f = n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
            let screenH = UIScreen.main.bounds.height
            let h = f.minY >= screenH ? 0 : Int(screenH - f.minY)
            self?.js("window.JawnzKB && window.JawnzKB(\(h))")
        }
        NotificationCenter.default.addObserver(forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main) { [weak self] _ in
            self?.js("window.JawnzKB && window.JawnzKB(0)")
        }
        // Im Chat setzt die Seite die Schreibleiste selbst über die Tastatur. iOS schiebt sonst zusätzlich die ganze Seite hoch.
        offsetWatch = wv.scrollView.observe(\.contentOffset) { [weak self] scroll, _ in
            if self?.holdPage == true && scroll.contentOffset != .zero { scroll.contentOffset = .zero }
        }
        attached = true
        // Hat die Seite ihr Erscheinungsbild schon gesetzt, bevor die Brücke stand, wird es hier nachgeholt
        wv.evaluateJavaScript("document.documentElement.dataset.theme || ''") { [weak self] mode, _ in
            if let m = mode as? String { self?.applyAppearance(m) }
        }
    }

    // Statusleiste (Uhrzeit, Akku) passend zur in der App gewählten Ansicht; ohne Wahl gilt die Einstellung des iPhones
    private func applyAppearance(_ mode: String) {
        DispatchQueue.main.async {
            let style: UIUserInterfaceStyle = mode == "light" ? .light : mode == "dark" ? .dark : .unspecified
            self.bridgeWebView()?.window?.overrideUserInterfaceStyle = style
        }
    }

    private func js(_ code: String) {
        DispatchQueue.main.async { self.bridgeWebView()?.evaluateJavaScript(code, completionHandler: nil) }
    }

    func send(_ fn: String, _ args: String...) {
        let list = args.map { "\"" + $0.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\"" }.joined(separator: ",")
        js("window.JawnzPush && window.JawnzPush.\(fn) && window.JawnzPush.\(fn)(\(list))")
    }

    func gotToken(_ t: String) {
        token = t
        send("onToken", t, env)
    }

    private func reportStatus() {
        UNUserNotificationCenter.current().getNotificationSettings { s in
            let v: String
            switch s.authorizationStatus {
            case .authorized, .provisional, .ephemeral: v = "authorized"
            case .denied: v = "denied"
            default: v = "notDetermined"
            }
            self.send("onStatus", v)
            if v == "authorized" { DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() } }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        switch cmd {
        case "theme":
            applyAppearance((body["mode"] as? String) ?? "")
        case "chatInput":
            holdPage = (body["on"] as? Bool) ?? false
            bridgeWebView()?.scrollView.contentOffset = .zero
        case "status", "register":
            if let t = token { send("onToken", t, env) }
            reportStatus()
        case "enable":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in self.reportStatus() }
        case "ready":
            if let l = pendingLink { pendingLink = nil; send("onOpen", l) }
        case "haptic":
            let kind = (body["kind"] as? String) ?? "light"
            DispatchQueue.main.async {
                switch kind {
                case "select": UISelectionFeedbackGenerator().selectionChanged()
                case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
                case "error": UINotificationFeedbackGenerator().notificationOccurred(.error)
                case "medium": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
                }
            }
        case "badge":
            let n = (body["count"] as? Int) ?? 0
            DispatchQueue.main.async { UIApplication.shared.applicationIconBadgeNumber = n }
        default: break
        }
    }

    // Mitteilung kommt an, während die App offen ist: trotzdem kurz einblenden
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }

    // Antippen einer Mitteilung: die Web-App öffnet die passende Ansicht
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let link = (response.notification.request.content.userInfo["link"] as? String) ?? "messages"
        pendingLink = link
        send("onOpen", link)
        completionHandler()
    }
}

/// Freistellen mit Apples eigener Bilderkennung (ab iOS 17): läuft auf dem Gerät, ohne Download und in etwa einer Sekunde.
/// Die Web-App schickt das Foto als Base64 an window.webkit.messageHandlers.jawnzCut und bekommt das freigestellte PNG zurück.
final class JawnzCut: NSObject, WKScriptMessageHandlerWithReply {
    static let shared = JawnzCut()

    private struct CutError: LocalizedError {
        let errorDescription: String?
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let text = message.body as? String, let data = Data(base64Encoded: text), let image = UIImage(data: data)?.cgImage else {
            return replyHandler(nil, "Foto nicht lesbar")
        }
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result { try JawnzCut.cut(image) }
            DispatchQueue.main.async {
                switch result {
                case .success(let png): replyHandler(png, nil)
                case .failure(let error): replyHandler(nil, error.localizedDescription)
                }
            }
        }
    }

    private static func cut(_ image: CGImage) throws -> String {
        guard #available(iOS 17.0, *) else { throw CutError(errorDescription: "iOS zu alt") }
        let request = VNGenerateForegroundInstanceMaskRequest()
        let handler = VNImageRequestHandler(cgImage: image)
        try handler.perform([request])
        guard let found = request.results?.first, !found.allInstances.isEmpty else { throw CutError(errorDescription: "nichts erkannt") }
        let buffer = try found.generateMaskedImage(ofInstances: found.allInstances, from: handler, croppedToInstancesExtent: false)
        let output = CIImage(cvPixelBuffer: buffer)
        guard let cg = CIContext().createCGImage(output, from: output.extent), let png = UIImage(cgImage: cg).pngData() else {
            throw CutError(errorDescription: "Ergebnis nicht lesbar")
        }
        return png.base64EncodedString()
    }
}
