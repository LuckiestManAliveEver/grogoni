import groovy.json.JsonSlurper
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val grogoniApiOrigin = providers.gradleProperty("GROGONI_API_ORIGIN")
    .orElse("https://grogoni.com/api")

// One APK per ABI for the direct website download (scripts/build-direct-android-release.py sets
// this). Play uses the App Bundle, which splits by ABI on its own.
val abiSplits = providers.gradleProperty("GROGONI_ABI_SPLITS").orElse("false").get() == "true"
val releaseAbis = listOf("arm64-v8a", "armeabi-v7a", "x86_64", "x86")

// Signed live web updates (docs/android/live-web-updates.md).
@Suppress("UNCHECKED_CAST")
val webUpdate = JsonSlurper().parse(rootProject.file("../../config/android-web-update.json")) as Map<String, Any>

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = if (keystorePropertiesFile.exists()) {
    Properties().apply { keystorePropertiesFile.inputStream().use { load(it) } }
} else {
    Properties()
}

val releaseStoreFile = System.getenv("GROGONI_RELEASE_STORE_FILE")
    ?: keystoreProperties.getProperty("storeFile")
    ?: ""
val releaseStorePassword = System.getenv("GROGONI_RELEASE_STORE_PASSWORD")
    ?: keystoreProperties.getProperty("storePassword")
    ?: ""
val releaseKeyAlias = System.getenv("GROGONI_RELEASE_KEY_ALIAS")
    ?: keystoreProperties.getProperty("keyAlias")
    ?: ""
val releaseKeyPassword = System.getenv("GROGONI_RELEASE_KEY_PASSWORD")
    ?: keystoreProperties.getProperty("keyPassword")
    ?: ""

android {
    namespace = "market.grogoni.app"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "market.grogoni.app"
        minSdk = 23
        targetSdk = 36
        versionCode = 6
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "GROGONI_API_ORIGIN", "\"${grogoniApiOrigin.get()}\"")
        buildConfigField("boolean", "ALLOW_SCREEN_CAPTURE", "false")
        // Off except in release: a debug build must run the web code it was built with.
        buildConfigField("String", "WEB_UPDATE_URL", "\"\"")
        buildConfigField("String", "WEB_UPDATE_PUBLIC_KEY", "\"${webUpdate["publicKey"]}\"")
    }

    signingConfigs {
        create("release") {
            if (releaseStoreFile.isNotBlank()) {
                storeFile = file(releaseStoreFile)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        debug {
            // For store screenshots and the Play demo video only. Release can never enable it.
            buildConfigField("boolean", "ALLOW_SCREEN_CAPTURE", providers.gradleProperty("GROGONI_ALLOW_CAPTURE").orElse("false").get())
        }
        release {
            isMinifyEnabled = false
            buildConfigField("String", "WEB_UPDATE_URL", "\"https://grogoni.com/android/web-update\"")
            if (releaseStoreFile.isNotBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    buildFeatures {
        buildConfig = true
    }

    // Pin Java and Kotlin to the same bytecode target. Without this, javac defaults to 1.8 while
    // Kotlin follows the JDK running Gradle, and Kotlin 2.x fails the build on the mismatch.
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    splits {
        abi {
            isEnable = abiSplits
            reset()
            include(*releaseAbis.toTypedArray())
            isUniversalApk = false
        }
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.credentials:credentials:1.5.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.5.0")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.work:work-runtime-ktx:2.10.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    androidTestImplementation("androidx.test:core-ktx:1.6.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit-ktx:1.2.1")
}

// Do not produce an unsigned APK that can be mistaken for a distributable release.
val validateReleaseSigning by tasks.registering {
    doLast {
        require(releaseStoreFile.isNotBlank() && releaseStorePassword.isNotBlank() &&
            releaseKeyAlias.isNotBlank() && releaseKeyPassword.isNotBlank()) {
            "Configure the release keystore, alias and passwords before building a release APK or bundle."
        }
        require(file(releaseStoreFile).isFile) { "The configured release keystore does not exist." }
    }
}
tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    dependsOn(validateReleaseSigning)
}

val verifySharedWebBundle by tasks.registering {
    doLast {
        require(file("src/main/assets/web/index.html").isFile && file("src/main/assets/web-bundle.json").isFile) {
            "Run pnpm android:web:bundle before building Android. Android hosts the shared web application."
        }
    }
}
tasks.matching { it.name == "preBuild" }.configureEach { dependsOn(verifySharedWebBundle) }
