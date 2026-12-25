import Foundation
import Capacitor
import StoreKit

/// StoreKit 2 bridge for JobSeal Pro auto-renewable subscriptions.
/// Transactions are verified on-device by StoreKit (Apple-signed JWS); unverified ones are ignored.
@objc(JobSealStorePlugin)
public class JobSealStorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "JobSealStorePlugin"
    public let jsName = "JobSealStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getEntitlements", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "manageSubscriptions", returnType: CAPPluginReturnPromise)
    ]

    private var updatesTask: Task<Void, Never>?

    override public func load() {
        // Renewals, refunds, Ask to Buy approvals and purchases made on other devices arrive here.
        updatesTask = Task.detached { [weak self] in
            for await result in Transaction.updates {
                if case .verified(let transaction) = result {
                    await transaction.finish()
                }
                self?.notifyListeners("entitlementsChanged", data: [:])
            }
        }
    }

    deinit {
        updatesTask?.cancel()
    }

    private static func periodName(_ product: Product) -> Any {
        guard let period = product.subscription?.subscriptionPeriod else { return NSNull() }
        switch period.unit {
        case .year: return "year"
        case .month: return "month"
        case .week: return "week"
        case .day: return "day"
        @unknown default: return NSNull()
        }
    }

    @objc func getProducts(_ call: CAPPluginCall) {
        let ids = call.getArray("ids", String.self) ?? []
        Task {
            do {
                let products = try await Product.products(for: ids)
                call.resolve(["products": products.map { product -> [String: Any] in
                    [
                        "id": product.id,
                        "displayName": product.displayName,
                        "displayPrice": product.displayPrice,
                        "period": JobSealStorePlugin.periodName(product)
                    ]
                }])
            } catch {
                call.reject(error.localizedDescription, "products_failed")
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), !id.isEmpty else {
            call.reject("Missing product id", "bad_request")
            return
        }
        Task {
            do {
                guard let product = try await Product.products(for: [id]).first else {
                    call.reject("Product not found", "not_found")
                    return
                }
                switch try await product.purchase() {
                case .success(.verified(let transaction)):
                    await transaction.finish()
                    call.resolve(["status": "purchased"])
                case .success(.unverified):
                    call.reject("Purchase could not be verified", "unverified")
                case .pending:
                    call.resolve(["status": "pending"])
                case .userCancelled:
                    call.resolve(["status": "cancelled"])
                @unknown default:
                    call.reject("Unknown purchase result", "unknown")
                }
            } catch {
                call.reject(error.localizedDescription, "purchase_failed")
            }
        }
    }

    @objc func getEntitlements(_ call: CAPPluginCall) {
        Task {
            var list: [[String: Any]] = []
            for await result in Transaction.currentEntitlements {
                guard case .verified(let transaction) = result,
                      transaction.productType == .autoRenewable,
                      transaction.revocationDate == nil else { continue }
                var item: [String: Any] = [
                    "productId": transaction.productID,
                    "originalTransactionId": String(transaction.originalID),
                    "expirationDate": transaction.expirationDate.map { $0.timeIntervalSince1970 * 1000 } ?? NSNull(),
                    "willAutoRenew": NSNull()
                ]
                if let product = try? await Product.products(for: [transaction.productID]).first,
                   let statuses = try? await product.subscription?.status {
                    for status in statuses {
                        if case .verified(let renewal) = status.renewalInfo,
                           renewal.originalTransactionID == transaction.originalID {
                            item["willAutoRenew"] = renewal.willAutoRenew
                        }
                    }
                }
                list.append(item)
            }
            call.resolve(["entitlements": list])
        }
    }

    @objc func restore(_ call: CAPPluginCall) {
        Task {
            do {
                try await AppStore.sync()
                call.resolve()
            } catch {
                call.reject(error.localizedDescription, "restore_failed")
            }
        }
    }

    @objc func manageSubscriptions(_ call: CAPPluginCall) {
        Task { @MainActor in
            if let scene = self.bridge?.viewController?.view.window?.windowScene {
                do {
                    try await AppStore.showManageSubscriptions(in: scene)
                    call.resolve()
                    return
                } catch {
                    // Fall through to the App Store account page.
                }
            }
            if let url = URL(string: "https://apps.apple.com/account/subscriptions") {
                await UIApplication.shared.open(url)
            }
            call.resolve()
        }
    }
}
