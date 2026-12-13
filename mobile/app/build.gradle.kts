import java.net.URI
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.compose.compiler)
}

val localDebugUrl = providers.fileContents(rootProject.layout.projectDirectory.file("local.properties"))
    .asText.map { contents ->
        Properties().apply { contents.reader().use { load(it) } }
            .getProperty("giveAidDebugUrl", "").trim()
    }.orElse("").filter { it.isNotEmpty() }

android {
    namespace = "com.example.giveaid"
    buildFeatures {
        compose = true
        buildConfig = true
    }
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "com.example.giveaid"
        minSdk = 24
        targetSdk = 37
        versionCode = 1
        versionName = "1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        debug {
            manifestPlaceholders["cleartext"] = "true"
            val url = providers.gradleProperty("giveAidDebugUrl")
                .orElse(localDebugUrl).orElse("http://10.0.2.2:8080").get()
            require(URI(url).let { it.host != null && it.scheme in listOf("http", "https") && it.rawUserInfo == null && it.rawQuery == null && it.rawFragment == null && it.path in listOf("", "/") })
            buildConfigField("String", "API_ROOT", "\"$url\"")
        }
        release {
            manifestPlaceholders["cleartext"] = "false"
            val url = providers.gradleProperty("giveAidReleaseUrl").orElse("https://giveaid.invalid").get()
            require(URI(url).let { it.host != null && it.scheme == "https" && it.rawUserInfo == null && it.rawQuery == null && it.rawFragment == null && it.path in listOf("", "/") })
            buildConfigField("String", "API_ROOT", "\"$url\"")
            optimization {
                enable = true
                packageScope = setOf("androidx.**", "kotlin.**", "kotlinx.**")
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
}

dependencies {
    implementation("com.google.mlkit:translate:17.0.3")
    implementation(libs.zxing)
    implementation(libs.zxing.scanner)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.material3)
    implementation(libs.activity.compose)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.lifecycle.viewmodel.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.core.ktx)
    implementation(libs.material)
    testImplementation(libs.junit)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
}
