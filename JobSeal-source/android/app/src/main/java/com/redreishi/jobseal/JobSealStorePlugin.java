package com.redreishi.jobseal;

import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClient.ProductType;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONException;

/**
 * Google Play Billing bridge for JobSeal Pro subscriptions. Same JS interface as the iOS StoreKit plugin.
 * Entitlements come from the Play Store app on the device; purchases are acknowledged here so Google does not refund them.
 * All billing state is touched on the main thread.
 */
@CapacitorPlugin(name = "JobSealStore")
public class JobSealStorePlugin extends Plugin implements PurchasesUpdatedListener {

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, ProductDetails> details = new HashMap<>();
    private final List<Runnable> onReady = new ArrayList<>();
    private final List<PluginCall> waiting = new ArrayList<>();
    private BillingClient client;
    private boolean connecting;
    private PluginCall pendingPurchase;

    @Override
    public void load() {
        client = BillingClient.newBuilder(getContext())
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build();
    }

    @Override
    protected void handleOnDestroy() {
        if (client != null) client.endConnection();
    }

    private void whenReady(PluginCall call, Runnable task) {
        main.post(() -> {
            if (client.isReady()) {
                task.run();
                return;
            }
            onReady.add(task);
            waiting.add(call);
            if (connecting) return;
            connecting = true;
            client.startConnection(new BillingClientStateListener() {
                @Override
                public void onBillingSetupFinished(BillingResult result) {
                    main.post(() -> {
                        connecting = false;
                        List<Runnable> tasks = new ArrayList<>(onReady);
                        List<PluginCall> calls = new ArrayList<>(waiting);
                        onReady.clear();
                        waiting.clear();
                        if (result.getResponseCode() == BillingResponseCode.OK) {
                            for (Runnable r : tasks) r.run();
                        } else {
                            for (PluginCall c : calls) c.reject(message(result), "billing_unavailable");
                        }
                    });
                }

                @Override
                public void onBillingServiceDisconnected() {
                    main.post(() -> connecting = false);
                }
            });
        });
    }

    private static String message(BillingResult r) {
        String m = r.getDebugMessage();
        return "Google Play billing error " + r.getResponseCode() + (m == null || m.isEmpty() ? "" : ": " + m);
    }

    private static Object period(String iso) {
        if (iso == null) return JSObject.NULL;
        if (iso.endsWith("Y")) return "year";
        if (iso.endsWith("M")) return "month";
        if (iso.endsWith("W")) return "week";
        if (iso.endsWith("D")) return "day";
        return JSObject.NULL;
    }

    private static ProductDetails.SubscriptionOfferDetails basePlan(ProductDetails pd) {
        List<ProductDetails.SubscriptionOfferDetails> offers = pd.getSubscriptionOfferDetails();
        if (offers == null || offers.isEmpty()) return null;
        for (ProductDetails.SubscriptionOfferDetails o : offers) if (o.getOfferId() == null) return o;
        return offers.get(0);
    }

    /** An eligible developer offer (e.g. a free trial) if Play returns one, otherwise the base plan. */
    private static ProductDetails.SubscriptionOfferDetails bestOffer(ProductDetails pd) {
        List<ProductDetails.SubscriptionOfferDetails> offers = pd.getSubscriptionOfferDetails();
        if (offers == null || offers.isEmpty()) return null;
        for (ProductDetails.SubscriptionOfferDetails o : offers) if (o.getOfferId() != null) return o;
        return offers.get(0);
    }

    private interface DetailsCallback {
        void done(BillingResult result, List<ProductDetails> list);
    }

    private void queryDetails(List<String> ids, DetailsCallback cb) {
        List<QueryProductDetailsParams.Product> products = new ArrayList<>();
        for (String id : ids) {
            products.add(QueryProductDetailsParams.Product.newBuilder().setProductId(id).setProductType(ProductType.SUBS).build());
        }
        client.queryProductDetailsAsync(
            QueryProductDetailsParams.newBuilder().setProductList(products).build(),
            (result, res) -> main.post(() -> {
                List<ProductDetails> list = res == null ? Collections.emptyList() : res.getProductDetailsList();
                for (ProductDetails pd : list) details.put(pd.getProductId(), pd);
                cb.done(result, list);
            })
        );
    }

    @PluginMethod
    public void getProducts(PluginCall call) {
        List<String> ids;
        try {
            JSArray arr = call.getArray("ids", new JSArray());
            ids = arr.toList();
        } catch (JSONException e) {
            call.reject("Bad product ids", "bad_request");
            return;
        }
        if (ids.isEmpty()) {
            call.resolve(new JSObject().put("products", new JSArray()));
            return;
        }
        final List<String> wanted = ids;
        whenReady(call, () -> queryDetails(wanted, (result, list) -> {
            if (result.getResponseCode() != BillingResponseCode.OK) {
                call.reject(message(result), "products_failed");
                return;
            }
            JSArray out = new JSArray();
            for (ProductDetails pd : list) {
                ProductDetails.SubscriptionOfferDetails base = basePlan(pd);
                if (base == null) continue;
                List<ProductDetails.PricingPhase> phases = base.getPricingPhases().getPricingPhaseList();
                ProductDetails.PricingPhase recurring = phases.get(phases.size() - 1);
                JSObject p = new JSObject();
                p.put("id", pd.getProductId());
                p.put("displayName", pd.getName());
                p.put("displayPrice", recurring.getFormattedPrice());
                p.put("period", period(recurring.getBillingPeriod()));
                out.put(p);
            }
            call.resolve(new JSObject().put("products", out));
        }));
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        String id = call.getString("id");
        if (id == null || id.isEmpty()) {
            call.reject("Missing product id", "bad_request");
            return;
        }
        whenReady(call, () -> {
            ProductDetails cached = details.get(id);
            if (cached != null) {
                launch(call, cached);
                return;
            }
            queryDetails(Collections.singletonList(id), (result, list) -> {
                ProductDetails pd = details.get(id);
                if (pd == null) call.reject("Product not found", "not_found");
                else launch(call, pd);
            });
        });
    }

    private void launch(PluginCall call, ProductDetails pd) {
        ProductDetails.SubscriptionOfferDetails offer = bestOffer(pd);
        if (offer == null || getActivity() == null) {
            call.reject("Product not available", "not_found");
            return;
        }
        if (pendingPurchase != null) {
            call.reject("A purchase is already in progress", "busy");
            return;
        }
        BillingFlowParams params = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(Collections.singletonList(
                BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(pd).setOfferToken(offer.getOfferToken()).build()))
            .build();
        pendingPurchase = call;
        BillingResult result = client.launchBillingFlow(getActivity(), params);
        if (result.getResponseCode() != BillingResponseCode.OK) {
            pendingPurchase = null;
            if (result.getResponseCode() == BillingResponseCode.ITEM_ALREADY_OWNED) call.resolve(status("purchased"));
            else call.reject(message(result), "purchase_failed");
        }
    }

    private static JSObject status(String s) {
        return new JSObject().put("status", s);
    }

    @Override
    public void onPurchasesUpdated(BillingResult result, List<Purchase> purchases) {
        main.post(() -> {
            PluginCall call = pendingPurchase;
            pendingPurchase = null;
            int code = result.getResponseCode();
            boolean purchased = false;
            boolean pending = false;
            if (code == BillingResponseCode.OK && purchases != null) {
                for (Purchase p : purchases) {
                    if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                        purchased = true;
                        acknowledge(p);
                    } else if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) {
                        pending = true;
                    }
                }
            }
            if (purchased) notifyListeners("entitlementsChanged", new JSObject());
            if (call == null) return;
            if (purchased || code == BillingResponseCode.ITEM_ALREADY_OWNED) call.resolve(status("purchased"));
            else if (pending) call.resolve(status("pending"));
            else if (code == BillingResponseCode.USER_CANCELED || code == BillingResponseCode.OK) call.resolve(status("cancelled"));
            else call.reject(message(result), "purchase_failed");
        });
    }

    private void acknowledge(Purchase p) {
        if (p.isAcknowledged()) return;
        client.acknowledgePurchase(
            AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(),
            r -> { }
        );
    }

    private void queryActive(PluginCall call, java.util.function.Consumer<List<Purchase>> done) {
        client.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(ProductType.SUBS).build(),
            (result, list) -> main.post(() -> {
                if (result.getResponseCode() != BillingResponseCode.OK) {
                    call.reject(message(result), "entitlements_failed");
                    return;
                }
                List<Purchase> active = new ArrayList<>();
                for (Purchase p : list) {
                    if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED || p.isSuspended()) continue;
                    acknowledge(p);
                    active.add(p);
                }
                done.accept(active);
            })
        );
    }

    @PluginMethod
    public void getEntitlements(PluginCall call) {
        whenReady(call, () -> queryActive(call, active -> {
            JSArray out = new JSArray();
            for (Purchase p : active) {
                for (String productId : p.getProducts()) {
                    JSObject e = new JSObject();
                    e.put("productId", productId);
                    e.put("originalTransactionId", p.getOrderId() != null ? p.getOrderId() : p.getPurchaseToken());
                    e.put("expirationDate", JSObject.NULL);
                    e.put("willAutoRenew", p.isAutoRenewing());
                    out.put(e);
                }
            }
            call.resolve(new JSObject().put("entitlements", out));
        }));
    }

    @PluginMethod
    public void restore(PluginCall call) {
        whenReady(call, () -> queryActive(call, active -> call.resolve()));
    }

    @PluginMethod
    public void manageSubscriptions(PluginCall call) {
        String id = call.getString("productId");
        String url = "https://play.google.com/store/account/subscriptions";
        if (id != null && !id.isEmpty()) {
            url += "?sku=" + Uri.encode(id) + "&package=" + Uri.encode(getContext().getPackageName());
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open Google Play", "manage_failed");
        }
    }
}
