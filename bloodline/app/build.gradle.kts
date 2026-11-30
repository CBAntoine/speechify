import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

// Release signing, in this order:
// 1. BLOODLINE_KEYSTORE + BLOODLINE_KEYSTORE_PASSWORD environment variables (the CI workflow sets these),
// 2. bloodline/keystore.properties with storeFile, storePassword, keyAlias and keyPassword (never commit it),
// 3. otherwise the local debug key, so a release build can still be sideloaded.
val keystoreProperties = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
val envKeystore: String? = System.getenv("BLOODLINE_KEYSTORE")?.takeIf { it.isNotBlank() }

android {
    namespace = "com.cbantoine.bloodline"
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        applicationId = "com.cbantoine.bloodline"
        minSdk = 26
        targetSdk = 37
        versionCode = System.getenv("BLOODLINE_VERSION_CODE")?.toIntOrNull() ?: 1
        versionName = System.getenv("BLOODLINE_VERSION_NAME") ?: "1.0.0"
    }

    signingConfigs {
        if (envKeystore != null) {
            create("release") {
                storeFile = file(envKeystore)
                storePassword = System.getenv("BLOODLINE_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("BLOODLINE_KEY_ALIAS") ?: "bloodline"
                keyPassword = System.getenv("BLOODLINE_KEYSTORE_PASSWORD")
            }
        } else if (keystoreProperties.isNotEmpty()) {
            create("release") {
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            // Not minified: kotlinx.serialization and BouncyCastle keep working without R8 rules, and
            // a trading bot is better off a few megabytes bigger than one rule away from a crash.
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
        // The release build plus a test hook (src/e2e) that only adb can reach. The CI workflow runs
        // it in an Android emulator against live Solana data.
        create("e2e") {
            initWith(getByName("release"))
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += listOf("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += setOf(
                "META-INF/DEPENDENCIES",
                "META-INF/LICENSE*",
                "META-INF/NOTICE*",
                "META-INF/INDEX.LIST",
                "META-INF/*.kotlin_module",
                "META-INF/versions/9/OSGI-INF/MANIFEST.MF",
            )
        }
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    implementation(project(":engine"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    debugImplementation(libs.androidx.compose.ui.tooling)

    implementation(libs.kotlinx.coroutines.android)

    testImplementation(libs.junit)
    testImplementation(libs.truth)
}
