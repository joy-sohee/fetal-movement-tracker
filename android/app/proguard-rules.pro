# Preserve annotations and JavascriptInterface attribute for WebView <-> Kotlin bridge
-keepattributes *Annotation*
-keepattributes JavascriptInterface

# Keep AndroidWebBridge class and @JavascriptInterface methods intact under R8 minification
-keep class com.joylee.fetalmovementtracker.MainActivity$AndroidWebBridge {
    *;
}
-keepclassmembers class com.joylee.fetalmovementtracker.MainActivity$AndroidWebBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class com.joylee.fetalmovementtracker.** {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep WebView client and chrome client callbacks
-keepclassmembers class * extends android.webkit.WebViewClient {
    public *;
}
-keepclassmembers class * extends android.webkit.WebChromeClient {
    public *;
}

# Keep Google Mobile Ads (AdMob) classes and listeners
-keep class com.google.android.gms.ads.** { *; }
-dontwarn com.google.android.gms.ads.**
# Android 15 (API 35) runtime-checked class referenced by play-services-ads 23.6.0 under compileSdk 34
-dontwarn android.media.LoudnessCodecController
-dontwarn android.media.LoudnessCodecController$*
