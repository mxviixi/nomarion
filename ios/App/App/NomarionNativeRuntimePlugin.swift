import Capacitor
import Foundation
import Security
import UIKit

private let authService = "com.nomarion.app.prerelease.auth"
private let installMarker = "nomarion-prerelease-keychain-initialized"
private let appUrlNotification = Notification.Name("NomarionAppUrlOpen")

enum NomarionNativeEvents {
    private static var pendingUrl: String?

    static func receive(url: URL) {
        pendingUrl = url.absoluteString
        NotificationCenter.default.post(
            name: appUrlNotification,
            object: nil,
            userInfo: ["url": url.absoluteString]
        )
    }

    static func takePendingUrl() -> String? {
        defer { pendingUrl = nil }
        return pendingUrl
    }
}

@objc(NomarionSecureStoragePlugin)
class NomarionSecureStoragePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NomarionSecureStoragePlugin"
    let jsName = "NomarionSecureStorage"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise)
    ]

    override func load() {
        super.load()
        // Keychain items can outlive an uninstall. UserDefaults does not, so a
        // missing marker identifies a fresh installation and clears old auth.
        if !UserDefaults.standard.bool(forKey: installMarker) {
            SecItemDelete([
                kSecClass: kSecClassGenericPassword,
                kSecAttrService: authService
            ] as CFDictionary)
            UserDefaults.standard.set(true, forKey: installMarker)
        }
    }

    private func key(_ call: CAPPluginCall) -> String? {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("A storage key is required")
            return nil
        }
        return key
    }

    @objc func get(_ call: CAPPluginCall) {
        guard let key = key(call) else { return }
        var query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: authService,
            kSecAttrAccount: key,
            kSecReturnData: true,
            kSecMatchLimit: kSecMatchLimitOne
        ]
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound {
            call.resolve(["value": NSNull()])
            return
        }
        guard status == errSecSuccess,
              let data = result as? Data,
              let value = String(data: data, encoding: .utf8) else {
            call.reject("Secure storage is unavailable")
            return
        }
        query.removeAll()
        call.resolve(["value": value])
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let key = key(call), let value = call.getString("value") else {
            if call.getString("value") == nil { call.reject("A storage value is required") }
            return
        }
        let data = Data(value.utf8)
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: authService,
            kSecAttrAccount: key
        ]
        let attributes: [CFString: Any] = [kSecValueData: data]
        let updated = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if updated == errSecItemNotFound {
            var item = query
            item[kSecValueData] = data
            item[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else {
                call.reject("Secure storage is unavailable")
                return
            }
        } else if updated != errSecSuccess {
            call.reject("Secure storage is unavailable")
            return
        }
        call.resolve()
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let key = key(call) else { return }
        let status = SecItemDelete([
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: authService,
            kSecAttrAccount: key
        ] as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            call.reject("Secure storage is unavailable")
            return
        }
        call.resolve()
    }
}

@objc(NomarionNativeRuntimePlugin)
class NomarionNativeRuntimePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NomarionNativeRuntimePlugin"
    let jsName = "NomarionNativeRuntime"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getLaunchUrl", returnType: CAPPluginReturnPromise)
    ]
    private var observers: [NSObjectProtocol] = []

    override func load() {
        super.load()
        let center = NotificationCenter.default
        observers = [
            center.addObserver(
                forName: UIApplication.didBecomeActiveNotification,
                object: nil,
                queue: .main
            ) { [weak self] _ in
                self?.notifyListeners("appStateChange", data: ["isActive": true])
            },
            center.addObserver(
                forName: UIApplication.willResignActiveNotification,
                object: nil,
                queue: .main
            ) { [weak self] _ in
                self?.notifyListeners("appStateChange", data: ["isActive": false])
            },
            center.addObserver(
                forName: appUrlNotification,
                object: nil,
                queue: .main
            ) { [weak self] notification in
                guard let url = notification.userInfo?["url"] as? String else { return }
                self?.notifyListeners("appUrlOpen", data: ["url": url])
            }
        ]
    }

    deinit {
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
    }

    @objc func getLaunchUrl(_ call: CAPPluginCall) {
        if let url = NomarionNativeEvents.takePendingUrl() {
            call.resolve(["url": url])
        } else {
            call.resolve(["url": NSNull()])
        }
    }
}
