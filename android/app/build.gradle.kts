/*
 * The app. scripts/android.mjs builds it: it puts the SimonSays package and
 * Node for Android in simonsays-inputs/, and passes the version and, for a
 * release, the signing key's place and passwords through the environment.
 */
plugins {
    id("com.android.application")
}

// "3.4.0" → 30400: each part under 100, so a newer SimonSays is always a higher versionCode.
val ssVersion = (findProperty("simonsaysVersion") as String?) ?: "0.0.0"
val ssCode = ssVersion.split(".").map { it.toInt() }.let { (a, b, c) -> a * 10000 + b * 100 + c }.coerceAtLeast(1)
val keystore = System.getenv("SIMONSAYS_ANDROID_KEYSTORE")

android {
    namespace = "xyz.simondoeseverything.simonsays"
    compileSdk = 36

    defaultConfig {
        applicationId = "xyz.simondoeseverything.simonsays"
        minSdk = 26
        targetSdk = 36
        versionCode = ssCode
        versionName = ssVersion
        // Node is built for 64-bit ARM only.
        ndk { abiFilters += "arm64-v8a" }
    }

    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = file(keystore)
                storePassword = System.getenv("SIMONSAYS_ANDROID_STORE_PASSWORD")
                keyAlias = System.getenv("SIMONSAYS_ANDROID_KEY_ALIAS") ?: "simonsays"
                keyPassword = System.getenv("SIMONSAYS_ANDROID_KEY_PASSWORD") ?: System.getenv("SIMONSAYS_ANDROID_STORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystore != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // Unpacked onto the phone as files: Android 10+ runs a program from the app's own library folder only.
    packaging {
        jniLibs { useLegacyPackaging = true }
    }

    sourceSets {
        getByName("main") {
            assets.directories.add("simonsays-inputs/assets")
            jniLibs.directories.add("simonsays-inputs/jniLibs")
        }
    }

    // The app package is a zip already: stored as it is, not squeezed again.
    androidResources {
        noCompress += "zip"
    }
}
