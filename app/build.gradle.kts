plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

if (file("google-services.json").isFile) apply(plugin = "com.google.gms.google-services")

fun setting(name: String): String = providers.environmentVariable(name).orNull.orEmpty()
fun quoted(value: String) = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

val appPackage = "ua.xldf.tryvoga"
val packagePath = appPackage.replace('.', '/')

android {
    namespace = appPackage
    compileSdk = 35

    sourceSets {
        named("main") { java.setSrcDirs(listOf("src/main/java/$packagePath")) }
        named("test") { java.setSrcDirs(listOf("src/test/java/$packagePath")) }
    }

    defaultConfig {
        applicationId = if (setting("TRYVOGA_LOCAL_APK") == "1") "$appPackage.local" else appPackage
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "1.0.2"
        buildConfigField("String", "WORKER_URL", quoted(setting("TRYVOGA_WORKER_URL").trimEnd('/')))
        buildConfigField("String", "UPDATES_URL", quoted(setting("TRYVOGA_UPDATES_URL").trimEnd('/')))
    }

    val signingFile = setting("TRYVOGA_KEYSTORE")
    if (signingFile.isNotBlank()) {
        signingConfigs.create("permanent") {
            storeFile = rootProject.file(signingFile)
            storePassword = setting("TRYVOGA_STORE_PASSWORD")
            keyAlias = setting("TRYVOGA_KEY_ALIAS")
            keyPassword = setting("TRYVOGA_KEY_PASSWORD")
        }
    }
    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("permanent")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.04.01"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-core")
    implementation("androidx.compose.animation:animation")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.work:work-runtime-ktx:2.10.1")
    implementation("com.google.firebase:firebase-messaging:24.1.1")
    implementation("com.android.tools.build:apksig:8.9.1")
    testImplementation("junit:junit:4.13.2")
}
