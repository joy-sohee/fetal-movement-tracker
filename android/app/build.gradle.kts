plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.joylee.fetalmovementtracker"
    compileSdk = 34

    defaultConfig {
        val ciRunNumber = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull()
        applicationId = "com.joylee.fetalmovementtracker"
        minSdk = 26
        targetSdk = 34
        versionCode = if (ciRunNumber != null) 100 + ciRunNumber else 100
        versionName = if (ciRunNumber != null) "1.0.$ciRunNumber" else "1.0.0-local"
    }

    signingConfigs {
        getByName("debug") {
            val fixedDebugKeystore = file("debug.keystore")
            if (fixedDebugKeystore.exists()) {
                storeFile = fixedDebugKeystore
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
        create("release") {
            val releaseKeystorePath = System.getenv("RELEASE_KEYSTORE_PATH")
            val releaseKeystorePassword = System.getenv("RELEASE_KEYSTORE_PASSWORD")
            val releaseKeyAlias = System.getenv("RELEASE_KEY_ALIAS")
            val releaseKeyPassword = System.getenv("RELEASE_KEY_PASSWORD")

            if (!releaseKeystorePath.isNullOrBlank()) {
                val keystoreFile = file(releaseKeystorePath)
                if (keystoreFile.exists()) {
                    storeFile = keystoreFile
                    storePassword = releaseKeystorePassword
                    keyAlias = releaseKeyAlias
                    keyPassword = releaseKeyPassword
                }
            }
        }
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("debug")
        }
        getByName("release") {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}

val syncWebAssets by tasks.registering(Sync::class) {
    from(rootDir.parentFile) {
        include(
            "index.html",
            "privacy.html",
            "terms.html",
            "styles.css",
            "app.js",
            "icon-192.png",
            "icon-512.png",
            "icon.svg"
        )
    }
    into(layout.projectDirectory.dir("src/main/assets/www"))
}

tasks.matching {
    it.name == "preBuild" ||
        ((it.name.startsWith("merge") || it.name.startsWith("generate")) && it.name.endsWith("Assets")) ||
        it.name.startsWith("lint")
}.configureEach {
    dependsOn(syncWebAssets)
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.1")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("com.google.android.gms:play-services-ads:23.6.0")
}
