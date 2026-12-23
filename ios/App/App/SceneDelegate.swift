import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = NomarionViewController()
        window?.makeKeyAndVisible()

        if let url = connectionOptions.urlContexts.first?.url {
            NomarionNativeEvents.receive(url: url)
        } else if let url = connectionOptions.userActivities.first?.webpageURL {
            NomarionNativeEvents.receive(url: url)
        }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for context in URLContexts { NomarionNativeEvents.receive(url: context.url) }
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        if let url = userActivity.webpageURL { NomarionNativeEvents.receive(url: url) }
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

// Keep UIKit's safe areas and keyboard in the same theme as the web content.
class NomarionViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NomarionThemePlugin())
        bridge?.registerPluginInstance(NomarionVoiceInputPlugin())
        bridge?.registerPluginInstance(NomarionSecureStoragePlugin())
        bridge?.registerPluginInstance(NomarionNativeRuntimePlugin())
        let saved = UserDefaults.standard.string(forKey: "nomarion-native-theme")
        applyTheme(saved ?? (traitCollection.userInterfaceStyle == .dark ? "dark" : "light"))
    }

    func applyTheme(_ theme: String) {
        let dark = theme == "dark"
        let background = dark
            ? UIColor(red: 21 / 255.0, green: 23 / 255.0, blue: 27 / 255.0, alpha: 1)
            : UIColor(red: 247 / 255.0, green: 248 / 255.0, blue: 250 / 255.0, alpha: 1)
        overrideUserInterfaceStyle = dark ? .dark : .light
        bridge?.statusBarStyle = dark ? .lightContent : .darkContent
        webView?.backgroundColor = background
        webView?.scrollView.backgroundColor = background
        webView?.underPageBackgroundColor = background
        view.window?.backgroundColor = background
    }
}

@objc(NomarionThemePlugin)
class NomarionThemePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NomarionThemePlugin"
    let jsName = "NomarionTheme"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setTheme", returnType: CAPPluginReturnPromise)
    ]

    @objc func setTheme(_ call: CAPPluginCall) {
        guard let theme = call.getString("theme"), theme == "light" || theme == "dark" else {
            call.reject("Expected a light or dark theme")
            return
        }
        DispatchQueue.main.async {
            guard let controller = self.bridge?.viewController as? NomarionViewController else {
                call.reject("Theme controller is unavailable")
                return
            }
            UserDefaults.standard.set(theme, forKey: "nomarion-native-theme")
            controller.applyTheme(theme)
            call.resolve()
        }
    }
}
