# UMEDT Release R8 / ProGuard Rules
# Preserve Capacitor bridge, Android WebView @JavascriptInterface methods, and Kotlin reflection metadata.

-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,SourceFile,LineNumberTable

# Preserve all @JavascriptInterface methods on MainActivity and inner bridge classes
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class org.umed2.dictengine.MainActivity { *; }
-keep class org.umed2.dictengine.MainActivity$* { *; }

# Preserve Capacitor & Cordova reflection-loaded plugins and bridge classes
-keep class com.getcapacitor.** { *; }
-keep class org.apache.cordova.** { *; }
-keep class * extends com.getcapacitor.Plugin { *; }
-keep class * extends com.getcapacitor.BridgeActivity { *; }

# Preserve UMEDT native Kotlin models, engines, and storage classes
-keep class org.umed2.dictengine.engine.** { *; }
-keep class org.umed2.dictengine.storage.** { *; }
-keep class org.umed2.dictengine.nativebridge.** { *; }

# Keep Kotlin Metadata & Coroutines
-keep class kotlin.Metadata { *; }
-dontwarn kotlinx.coroutines.**
-dontwarn com.getcapacitor.**
-dontwarn org.apache.cordova.**

# Preserve Native C++ OpenCV 4.10.0 JNI bindings
-keep class org.opencv.** { *; }
-dontwarn org.opencv.**

# Preserve Google ML Kit Text Recognition (Offline OCR)
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.tasks.** { *; }
-dontwarn com.google.mlkit.**
-dontwarn com.google.android.gms.**

# Preserve TensorFlow Lite (LiteRT) offline 1D-ResNet JNI bindings
-keep class org.tensorflow.lite.** { *; }
-dontwarn org.tensorflow.lite.**
