package com.joylee.fetalmovementtracker

import android.Manifest
import android.annotation.SuppressLint
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.google.android.gms.ads.AdListener
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.MobileAds
import com.joylee.fetalmovementtracker.data.FetalMovementRepository
import com.joylee.fetalmovementtracker.notification.MorningReminderScheduler
import com.joylee.fetalmovementtracker.notification.NotificationHelper
import com.joylee.fetalmovementtracker.widget.FetalMovementWidgetProvider
import com.joylee.fetalmovementtracker.worker.FetalMovementWorkScheduler
import java.io.File
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var rootLayout: LinearLayout
    private lateinit var dividerView: View
    private lateinit var adBannerContainer: LinearLayout
    private lateinit var adView: AdView
    private lateinit var repository: FetalMovementRepository
    private var isWebPageLoaded = false
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val repoChangeListener: () -> Unit = {
        runOnUiThread {
            notifyWebNativeDataUpdated()
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        runOnUiThread {
            if (isWebPageLoaded) {
                webView.evaluateJavascript(
                    "window.__androidBridge && window.__androidBridge.onNotificationPermissionChanged && window.__androidBridge.onNotificationPermissionChanged($granted);",
                    null
                )
            }
            FetalMovementWorkScheduler.rescheduleThresholdCheck(this)
            MorningReminderScheduler.syncSchedule(this)
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback != null) {
            val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            callback.onReceiveValue(uris)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            @Suppress("DEPRECATION")
            window.statusBarColor = 0xFFFFF9F5.toInt()
            @Suppress("DEPRECATION")
            window.navigationBarColor = 0xFFFFF9F5.toInt()
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }

        repository = FetalMovementRepository.getInstance(this)
        repository.markWatchStartedToday()
        NotificationHelper.ensureChannel(this)
        FetalMovementWorkScheduler.ensurePeriodicWork(this)
        FetalMovementWorkScheduler.rescheduleThresholdCheck(this)
        MorningReminderScheduler.syncSchedule(this)
        FetalMovementWidgetProvider.updateAllWidgets(this)

        webView = WebView(this).apply {
            setBackgroundColor(0xFFFFF9F5.toInt())
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = true
                allowContentAccess = true
                @Suppress("DEPRECATION")
                allowFileAccessFromFileURLs = true
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                textZoom = 100
            }

            addJavascriptInterface(AndroidWebBridge(), "AndroidBridge")

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    if (uri.scheme == "file") {
                        return false
                    }
                    try {
                        val action = if (uri.scheme == "tel") Intent.ACTION_DIAL else Intent.ACTION_VIEW
                        startActivity(Intent(action, uri))
                    } catch (_: Exception) {
                    }
                    return true
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    isWebPageLoaded = true
                    notifyWebNativeDataUpdated()
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = filePathCallback
                    return try {
                        val intent = fileChooserParams?.createIntent()
                            ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                type = "application/json"
                            }
                        fileChooserLauncher.launch(intent)
                        true
                    } catch (_: Exception) {
                        this@MainActivity.filePathCallback?.onReceiveValue(null)
                        this@MainActivity.filePathCallback = null
                        false
                    }
                }
            }
        }

        rootLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xFFFFF9F5.toInt())
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        rootLayout.addView(
            webView,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        )

        dividerView = View(this).apply {
            setBackgroundColor(0xFFF2E4DC.toInt())
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(1).coerceAtLeast(1)
            )
        }

        adView = AdView(this).apply {
            setAdSize(AdSize.BANNER)
            setAdUnitId(
                if (BuildConfig.DEBUG) {
                    "ca-app-pub-3940256099942544/6300978111"
                } else {
                    getString(R.string.admob_banner_unit_id)
                }
            )
            adListener = object : AdListener() {
                override fun onAdLoaded() {
                    if (!isFinishing && !isDestroyed) {
                        adBannerContainer.visibility = View.VISIBLE
                    }
                }

                override fun onAdFailedToLoad(adError: LoadAdError) {
                    if (!isFinishing && !isDestroyed) {
                        adBannerContainer.visibility = View.GONE
                    }
                }
            }
        }

        adBannerContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(0xFFFFF9F5.toInt())
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            addView(dividerView)
            addView(
                adView,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply {
                    gravity = Gravity.CENTER_HORIZONTAL
                    topMargin = dp(6)
                    bottomMargin = dp(4)
                }
            )
        }

        rootLayout.addView(adBannerContainer)

        ViewCompat.setOnApplyWindowInsetsListener(rootLayout) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            WindowInsetsCompat.CONSUMED
        }

        setContentView(rootLayout)
        ViewCompat.requestApplyInsets(rootLayout)
        applyNativeThemeChrome(repository.getTheme())
        repository.addChangeListener(repoChangeListener)

        MobileAds.initialize(this) {
            if (!isFinishing && !isDestroyed) {
                val adRequest = AdRequest.Builder()
                    .addKeyword("pregnancy")
                    .addKeyword("maternity")
                    .addKeyword("fetal movement")
                    .addKeyword("baby")
                    .addKeyword("parenting")
                    .addKeyword("임신")
                    .addKeyword("태교")
                    .addKeyword("출산")
                    .addKeyword("육아")
                    .build()
                adView.loadAd(adRequest)
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (!isWebPageLoaded) {
                    finish()
                    return
                }
                webView.evaluateJavascript(
                    "window.__androidBridge && window.__androidBridge.handleBackPress ? window.__androidBridge.handleBackPress() : false;"
                ) { result ->
                    if (result != "true" && !isFinishing && !isDestroyed) {
                        finish()
                    }
                }
            }
        })

        webView.loadUrl("file:///android_asset/www/index.html")
        requestInitialNotificationPermissionIfNeeded()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        notifyWebNativeDataUpdated()
    }

    override fun onResume() {
        super.onResume()
        adView.resume()
        repository.markWatchStartedToday()
        MorningReminderScheduler.syncSchedule(this)
        FetalMovementWidgetProvider.updateAllWidgets(this)
        notifyWebNativeDataUpdated()
        if (isWebPageLoaded) {
            val permitted = NotificationHelper.areNotificationsPermitted(this)
            webView.evaluateJavascript(
                "window.__androidBridge && window.__androidBridge.onNotificationPermissionChanged && window.__androidBridge.onNotificationPermissionChanged($permitted);",
                null
            )
        }
    }

    override fun onPause() {
        adView.pause()
        super.onPause()
    }

    override fun onDestroy() {
        repository.removeChangeListener(repoChangeListener)
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        adView.destroy()
        webView.destroy()
        super.onDestroy()
    }

    private fun dp(value: Int): Int {
        return (value * resources.displayMetrics.density).roundToInt()
    }

    private fun applyNativeThemeChrome(theme: String) {
        val (bgColor, borderColor) = when (FetalMovementRepository.normalizeTheme(theme)) {
            "lavender" -> 0xFFFAF8FF.toInt() to 0xFFE6DDF3.toInt()
            "sage" -> 0xFFF5FBF8.toInt() to 0xFFD9EAE3.toInt()
            "sky" -> 0xFFF5FAFF.toInt() to 0xFFDCE7F4.toInt()
            else -> 0xFFFFF9F5.toInt() to 0xFFF2E4DC.toInt()
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            @Suppress("DEPRECATION")
            window.statusBarColor = bgColor
            @Suppress("DEPRECATION")
            window.navigationBarColor = bgColor
        }
        if (::rootLayout.isInitialized) rootLayout.setBackgroundColor(bgColor)
        if (::webView.isInitialized) webView.setBackgroundColor(bgColor)
        if (::adBannerContainer.isInitialized) adBannerContainer.setBackgroundColor(bgColor)
        if (::dividerView.isInitialized) dividerView.setBackgroundColor(borderColor)
    }

    private fun notifyWebNativeDataUpdated() {
        if (!isWebPageLoaded) return
        webView.evaluateJavascript(
            "window.__androidBridge && window.__androidBridge.onNativeDataUpdated && window.__androidBridge.onNativeDataUpdated();",
            null
        )
    }

    private fun requestInitialNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted && !repository.hasAskedNotificationPermission()) {
            repository.setAskedNotificationPermission(true)
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun requestOrOpenNotificationSettings() {
        if (NotificationHelper.areNotificationsPermitted(this)) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                if (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) ||
                    !repository.hasAskedNotificationPermission()
                ) {
                    repository.setAskedNotificationPermission(true)
                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    return
                }
            }
        }

        try {
            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
            }
            startActivity(intent)
        } catch (_: Exception) {
        }
    }

    inner class AndroidWebBridge {

        @JavascriptInterface
        fun getNativeStateJson(): String {
            val permitted = NotificationHelper.areNotificationsPermitted(applicationContext)
            val versionName = try {
                packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0.0"
            } catch (_: Exception) {
                "1.0.0"
            }
            return repository.getNativeStateJsonForWeb(permitted, versionName)
        }

        @JavascriptInterface
        fun syncDataFromWeb(jsonStr: String, mode: String) {
            repository.syncDataFromWeb(jsonStr, mode)
            NotificationHelper.cancelInactivityNotification(applicationContext)
            if (repository.hasValidKickToday()) {
                NotificationHelper.cancelMorningReminderNotification(applicationContext)
            }
            FetalMovementWidgetProvider.updateAllWidgets(applicationContext)
            FetalMovementWorkScheduler.ensurePeriodicWork(applicationContext)
            FetalMovementWorkScheduler.rescheduleThresholdCheck(applicationContext)
        }

        @JavascriptInterface
        fun syncPrefsFromWeb(prefsJson: String) {
            repository.syncPrefsFromWeb(prefsJson)
            val updatedTheme = repository.getTheme()
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    applyNativeThemeChrome(updatedTheme)
                }
            }
            FetalMovementWidgetProvider.updateAllWidgets(applicationContext)
            FetalMovementWorkScheduler.ensurePeriodicWork(applicationContext)
            FetalMovementWorkScheduler.rescheduleThresholdCheck(applicationContext)
            MorningReminderScheduler.syncSchedule(applicationContext)
        }

        @JavascriptInterface
        fun scheduleMorningReminder(
            hour: Int,
            minute: Int,
            enabled: Boolean,
            babyName: String,
            lastKickTimestampMs: Long
        ) {
            repository.updateMorningReminderSettings(
                hour = hour,
                minute = minute,
                enabled = enabled,
                babyName = babyName,
                lastKickTimestampMs = lastKickTimestampMs
            )
            MorningReminderScheduler.syncSchedule(applicationContext)
        }

        @JavascriptInterface
        fun sendMorningTestNotification(babyName: String): Boolean {
            val safeName = babyName.trim().ifBlank {
                repository.getPrefs().babyNickname.trim().ifBlank { "우리 아기" }
            }
            return NotificationHelper.showMorningReminderNotification(
                applicationContext,
                safeName,
                isTest = true
            )
        }

        @JavascriptInterface
        fun areNotificationsEnabled(): Boolean {
            return NotificationHelper.areNotificationsPermitted(applicationContext)
        }

        @JavascriptInterface
        fun requestNotificationPermission() {
            runOnUiThread {
                requestOrOpenNotificationSettings()
            }
        }

        @JavascriptInterface
        fun sendTestNotification(): Boolean {
            return NotificationHelper.showTestNotification(applicationContext)
        }

        @JavascriptInterface
        fun requestPinHomeWidget(): Boolean {
            val appWidgetManager = AppWidgetManager.getInstance(applicationContext)
            if (!appWidgetManager.isRequestPinAppWidgetSupported) {
                return false
            }
            val provider = ComponentName(applicationContext, FetalMovementWidgetProvider::class.java)
            runOnUiThread {
                try {
                    appWidgetManager.requestPinAppWidget(provider, null, null)
                } catch (_: Exception) {
                }
            }
            return true
        }

        @JavascriptInterface
        fun setKeepScreenOn(keepOn: Boolean) {
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (keepOn) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
        }

        @JavascriptInterface
        fun exportJson(jsonStr: String, filename: String): Boolean {
            return try {
                val safeName = filename.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                    .ifBlank { "fetal-movement-backup.json" }
                val exportDir = File(cacheDir, "exports").apply { mkdirs() }
                val file = File(exportDir, safeName)
                file.writeText(jsonStr, Charsets.UTF_8)

                val uri = FileProvider.getUriForFile(
                    this@MainActivity,
                    "$packageName.fileprovider",
                    file
                )
                runOnUiThread {
                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "application/json"
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_SUBJECT, safeName)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(Intent.createChooser(shareIntent, "태동 백업 JSON 내보내기"))
                }
                true
            } catch (_: Exception) {
                false
            }
        }
    }
}
