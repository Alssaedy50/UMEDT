plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystorePath: String? = System.getenv("ANDROID_KEYSTORE_PATH")
val keystorePasswordValue: String? = System.getenv("ANDROID_KEYSTORE_PASSWORD")
val keyAliasName: String? = System.getenv("ANDROID_KEY_ALIAS")
val keyPasswordValue: String? = System.getenv("ANDROID_KEY_PASSWORD")
val hasReleaseSigning: Boolean =
    !keystorePath.isNullOrBlank() &&
        !keystorePasswordValue.isNullOrBlank() &&
        !keyAliasName.isNullOrBlank() &&
        !keyPasswordValue.isNullOrBlank() &&
        file(keystorePath).exists()

val kotlinVersionProp: String = rootProject.extra["kotlinVersion"].toString()
val minSdkProp: Int = (rootProject.extra["minSdkVersion"] as Number).toInt()
val compileSdkProp: Int = (rootProject.extra["compileSdkVersion"] as Number).toInt()
val targetSdkProp: Int = (rootProject.extra["targetSdkVersion"] as Number).toInt()
val androidxCoreVersionProp: String = rootProject.extra["androidxCoreVersion"].toString()
val androidxAppCompatVersionProp: String = rootProject.extra["androidxAppCompatVersion"].toString()
val androidxCoordinatorLayoutVersionProp: String = rootProject.extra["androidxCoordinatorLayoutVersion"].toString()
val coreSplashScreenVersionProp: String = rootProject.extra["coreSplashScreenVersion"].toString()
val junitVersionProp: String = rootProject.extra["junitVersion"].toString()
val androidxJunitVersionProp: String = rootProject.extra["androidxJunitVersion"].toString()
val androidxEspressoCoreVersionProp: String = rootProject.extra["androidxEspressoCoreVersion"].toString()

android {
    namespace = "org.umed2.dictengine"
    compileSdk = compileSdkProp

    defaultConfig {
        applicationId = "org.umed2.dictengine"
        minSdk = minSdkProp
        targetSdk = targetSdkProp
        versionCode = 30515
        versionName = "3.5.15"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        ndk {
            abiFilters += listOf("arm64-v8a")
        }
        androidResources {
            ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~"
            noCompress += "tflite"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    kotlinOptions {
        jvmTarget = "21"
    }

    signingConfigs {
        create("release") {
            if (hasReleaseSigning) {
                storeFile = file(keystorePath!!)
                storePassword = keystorePasswordValue
                keyAlias = keyAliasName
                keyPassword = keyPasswordValue
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        getByName("debug") {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = if (hasReleaseSigning) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android.txt"),
                "proguard-rules.pro"
            )
        }
    }

    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
}

repositories {
    flatDir {
        dirs("../capacitor-cordova-android-plugins/src/main/libs", "libs")
    }
}

dependencies {
    implementation(fileTree(mapOf("include" to listOf("*.jar"), "dir" to "libs")))
    implementation("org.jetbrains.kotlin:kotlin-stdlib:$kotlinVersionProp")
    implementation("androidx.core:core-ktx:$androidxCoreVersionProp")
    implementation("androidx.appcompat:appcompat:$androidxAppCompatVersionProp")
    implementation("androidx.coordinatorlayout:coordinatorlayout:$androidxCoordinatorLayoutVersionProp")
    implementation("androidx.core:core-splashscreen:$coreSplashScreenVersionProp")
    implementation("org.opencv:opencv:4.10.0")
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("org.tensorflow:tensorflow-lite:2.16.1")
    implementation(project(":capacitor-android"))
    implementation(project(":capacitor-cordova-android-plugins"))
    testImplementation("junit:junit:$junitVersionProp")
    testImplementation("org.json:json:20240303")
    androidTestImplementation("androidx.test.ext:junit:$androidxJunitVersionProp")
    androidTestImplementation("androidx.test.espresso:espresso-core:$androidxEspressoCoreVersionProp")
}

apply(from = "capacitor.build.gradle")

try {
    val servicesJSON = file("google-services.json")
    if (servicesJSON.exists() && servicesJSON.readText().isNotBlank()) {
        apply(plugin = "com.google.gms.google-services")
    }
} catch (_: Exception) {
    logger.info("google-services.json not found, google-services plugin not applied. Push Notifications won't work")
}
