import org.gradle.api.file.FileSystemOperations
import javax.inject.Inject

plugins {
    id("com.android.application")
}

android {
    namespace = "io.github.braincamp.philosophicaltwin"
    compileSdk = 37

    defaultConfig {
        // The app's permanent name in the Play Store. It can never change once the first version is uploaded.
        applicationId = "io.github.braincamp.philosophicaltwin"
        minSdk = 29
        targetSdk = 36
        // Both come from tools/android.py, which raises versionCode for each upload.
        versionCode = 1
        versionName = "1.0.0"
    }

    // Filled in by tools/android.py. Without them the release build is simply left unsigned.
    val store = System.getenv("TWIN_KEYSTORE")
    if (store != null) signingConfigs.create("upload") {
        storeFile = file(store)
        storePassword = System.getenv("TWIN_KEYSTORE_PASSWORD")
        keyAlias = "upload"
        keyPassword = System.getenv("TWIN_KEYSTORE_PASSWORD")
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            // ./gradlew installDebug -Pshrink: a test build squeezed the way the released one is
            if (providers.gradleProperty("shrink").isPresent) {
                isMinifyEnabled = true
                isShrinkResources = true
                proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            }
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("upload")
        }
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.activity:activity:1.13.1")
    implementation("androidx.core:core:1.20.0")
}

/** Packs the website, docs/, into the app. The large link-preview pictures stay behind: only social sites use them. */
abstract class PackSite @Inject constructor(private val files: FileSystemOperations) : DefaultTask() {
    @get:InputDirectory @get:PathSensitive(PathSensitivity.RELATIVE) abstract val site: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty

    @TaskAction fun pack() {
        files.sync {
            from(site) { into("site"); exclude("twin/*.jpg", "share.png") }
            into(out)
        }
    }
}
val packSite = tasks.register<PackSite>("packSite") { site = rootDir.resolve("../docs") }
androidComponents.onVariants { it.sources.assets?.addGeneratedSourceDirectory(packSite, PackSite::out) }
