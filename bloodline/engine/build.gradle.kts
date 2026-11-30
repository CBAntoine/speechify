import org.jetbrains.kotlin.gradle.dsl.JvmTarget

// The trading engine: discovery, the fake-token checks, bloodlines, paper and live trading, the
// research tracker and the daily scorecard. Plain Kotlin, so it runs (and is tested) on any JVM, and
// the Android app runs the very same code on the phone.
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
    application
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    api(libs.kotlinx.coroutines.core)
    api(libs.kotlinx.serialization.json)
    implementation(libs.bouncycastle)

    testImplementation(libs.junit)
    testImplementation(libs.truth)
    testImplementation(libs.kotlinx.coroutines.test)
}

// `./gradlew :engine:run --args="..."` runs the same bot from a computer (see bloodline/README.md).
application {
    mainClass.set("bloodline.cli.MainKt")
}

tasks.named<JavaExec>("run") {
    workingDir = rootProject.projectDir
    standardInput = System.`in`
    jvmArgs("-Dstdout.encoding=UTF-8", "-Dfile.encoding=UTF-8")
}
