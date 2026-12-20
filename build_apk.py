import glob
import os
import glob
import os
import re
import shutil
import struct
import subprocess
import tempfile
import zipfile

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
DESKTOP_APK = os.path.join(os.path.dirname(PROJECT_ROOT), "沃玛记账.apk")

with open(os.path.join(PROJECT_ROOT, "app", "src", "main", "AndroidManifest.xml"), "r", encoding="utf-8") as _mf:
    _m = re.search(r'android:versionName="([^"]+)"', _mf.read())
    APP_VERSION = _m.group(1) if _m else "1.0.0"

RELEASE_APK = os.path.join(PROJECT_ROOT, f"沃玛记账-v{APP_VERSION}.apk")
ASCII_RELEASE_APK = os.path.join(PROJECT_ROOT, f"warma-ledger-v{APP_VERSION}.apk")


def find_jdk_bin():
    candidates = [
        os.environ.get("JAVA_HOME", ""),
        r"C:\Users\13567\AppData\Local\Programs\jdk-17.0.20+8",
        r"C:\Program Files\Eclipse Adoptium\jdk-21.0.8.9-hotspot",
    ]
    for c in candidates:
        if c and os.path.exists(os.path.join(c, "bin", "javac.exe")):
            return os.path.join(c, "bin")
    javac = shutil.which("javac")
    if javac:
        return os.path.dirname(javac)
    raise RuntimeError("Cannot locate JDK (need java/javac/jar/keytool)")


def find_sdk_root():
    candidates = [
        os.environ.get("ANDROID_SDK_ROOT", ""),
        os.environ.get("ANDROID_HOME", ""),
        r"E:\AndroidSdk",
        r"D:\Android\Sdk",
        r"C:\Android\Sdk",
    ]
    for c in candidates:
        if c and os.path.exists(os.path.join(c, "build-tools", "34.0.0", "aapt2.exe")):
            return c
    raise RuntimeError("Cannot locate Android SDK with build-tools 34.0.0")

JDK_BIN = find_jdk_bin()
SDK_ROOT = find_sdk_root()
BUILD_TOOLS = os.path.join(SDK_ROOT, "build-tools", "34.0.0")
ANDROID_JAR = os.path.join(SDK_ROOT, "platforms", "android-34", "android.jar")

JAVA = os.path.join(JDK_BIN, "java.exe")
JAVAC = os.path.join(JDK_BIN, "javac.exe")
KEYTOOL = os.path.join(JDK_BIN, "keytool.exe")
AAPT2 = os.path.join(BUILD_TOOLS, "aapt2.exe")
ZIPALIGN = os.path.join(BUILD_TOOLS, "zipalign.exe")
D8_JAR = os.path.join(BUILD_TOOLS, "lib", "d8.jar")
APKSIGNER_JAR = os.path.join(BUILD_TOOLS, "lib", "apksigner.jar")

# Stage in an ASCII temp path so Windows native C++ tools (aapt2/zipalign) avoid codepage issues
WORK_DIR = os.environ.get("WARMA_WORK_DIR", os.path.join(tempfile.gettempdir(), "warma_apk_build"))


def run_cmd(cmd, desc):
    print(f"[BUILD] {desc}...")
    res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if res.returncode != 0:
        print("STDOUT:", res.stdout)
        print("STDERR:", res.stderr)
        raise RuntimeError(f"{desc} failed with exit code {res.returncode}")
    if res.stdout.strip():
        print(res.stdout.strip())
    return res.stdout


def strip_method_params(data):
    if data[:4] != b"\xca\xfe\xba\xbe":
        return data
    pos = 8
    cp_count = struct.unpack_from(">H", data, pos)[0]
    pos += 2
    utf8 = {}
    i = 1
    while i < cp_count:
        tag = data[pos]
        pos += 1
        if tag == 1:
            ln = struct.unpack_from(">H", data, pos)[0]
            pos += 2
            utf8[i] = data[pos:pos + ln].decode("utf-8", "replace")
            pos += ln
        elif tag in (3, 4, 9, 10, 11, 12, 17, 18):
            pos += 4
        elif tag in (5, 6):
            pos += 8
            i += 1
        elif tag in (7, 8, 16, 19, 20):
            pos += 2
        elif tag == 15:
            pos += 3
        else:
            raise ValueError(f"Unknown constant pool tag {tag}")
        i += 1
    out = bytearray(data[:pos])
    out += data[pos:pos + 6]
    pos += 6
    if_cnt = struct.unpack_from(">H", data, pos)[0]
    out += data[pos:pos + 2 + 2 * if_cnt]
    pos += 2 + 2 * if_cnt

    def copy_attrs(p):
        acnt = struct.unpack_from(">H", data, p)[0]
        p += 2
        kept = []
        for _ in range(acnt):
            aname_idx, alen = struct.unpack_from(">HI", data, p)
            raw = data[p:p + 6 + alen]
            p += 6 + alen
            if utf8.get(aname_idx) != "MethodParameters":
                kept.append(raw)
        return struct.pack(">H", len(kept)) + b"".join(kept), p

    fcnt = struct.unpack_from(">H", data, pos)[0]
    out += data[pos:pos + 2]
    pos += 2
    for _ in range(fcnt):
        out += data[pos:pos + 6]
        pos += 6
        a, pos = copy_attrs(pos)
        out += a
    mcnt = struct.unpack_from(">H", data, pos)[0]
    out += data[pos:pos + 2]
    pos += 2
    for _ in range(mcnt):
        out += data[pos:pos + 6]
        pos += 6
        a, pos = copy_attrs(pos)
        out += a
    a, pos = copy_attrs(pos)
    out += a
    return bytes(out)


def clean_jar_for_d8(src_jar, dst_jar):
    print("[BUILD] strip MethodParameters attributes for D8...")
    with zipfile.ZipFile(src_jar, "r") as zin, zipfile.ZipFile(dst_jar, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            b = zin.read(item.filename)
            if item.filename.endswith(".class"):
                b = strip_method_params(b)
            zout.writestr(item, b)


def main():
    if os.path.exists(WORK_DIR):
        shutil.rmtree(WORK_DIR)
    os.makedirs(WORK_DIR, exist_ok=True)

    staged_main = os.path.join(WORK_DIR, "main")
    shutil.copytree(os.path.join(PROJECT_ROOT, "app", "src", "main"), staged_main)

    gen_dir = os.path.join(WORK_DIR, "gen")
    cls_dir = os.path.join(WORK_DIR, "classes")
    dex_dir = os.path.join(WORK_DIR, "dex")
    os.makedirs(gen_dir, exist_ok=True)
    os.makedirs(cls_dir, exist_ok=True)
    os.makedirs(dex_dir, exist_ok=True)

    res_dir = os.path.join(staged_main, "res")
    assets_dir = os.path.join(staged_main, "assets")
    manifest_path = os.path.join(staged_main, "AndroidManifest.xml")
    java_files = sorted(glob.glob(os.path.join(staged_main, "java", "com", "warma", "ledger", "*.java")))

    res_zip = os.path.join(WORK_DIR, "res.zip")
    unaligned_apk = os.path.join(WORK_DIR, "unaligned.apk")
    aligned_apk = os.path.join(WORK_DIR, "aligned.apk")
    signed_apk = os.path.join(WORK_DIR, "warma-ledger-signed.apk")
    staged_jks = os.path.join(WORK_DIR, "warma-release.jks")
    project_jks = os.path.join(PROJECT_ROOT, "warma-release.jks")

    # 1. Compile Android resources
    run_cmd([AAPT2, "compile", "--dir", res_dir, "-o", res_zip], "aapt2 compile resources")

    # 2. Link resources, manifest, and assets
    run_cmd([
        AAPT2, "link",
        "-o", unaligned_apk,
        "-I", ANDROID_JAR,
        "--manifest", manifest_path,
        "-A", assets_dir,
        "--java", gen_dir,
        "--auto-add-overlay",
        res_zip
    ], "aapt2 link APK")

    # 3. Compile Java sources (target 8 bytecode for universal D8 compatibility)
    run_cmd([
        JAVAC,
        "-g:none",
        "-encoding", "UTF-8",
        "-source", "8",
        "-target", "8",
        "-bootclasspath", ANDROID_JAR,
        "-d", cls_dir,
        *java_files
    ], "javac compile Java sources")

    # 4. Pack classes into JAR, strip MethodParameters (workaround for JDK 21 + R8 8.2.2-dev NPE), and run D8
    jar_exe = os.path.join(JDK_BIN, "jar.exe")
    classes_jar = os.path.join(WORK_DIR, "classes.jar")
    classes_clean_jar = os.path.join(WORK_DIR, "classes_clean.jar")
    run_cmd([jar_exe, "cf", classes_jar, "-C", cls_dir, "."], "jar pack classes")
    clean_jar_for_d8(classes_jar, classes_clean_jar)
    run_cmd([
        JAVA, "-cp", D8_JAR,
        "com.android.tools.r8.D8",
        "--release",
        "--min-api", "24",
        "--lib", ANDROID_JAR,
        "--output", dex_dir,
        classes_clean_jar
    ], "D8 dexing")

    # 5. Append classes.dex into unaligned.apk
    dex_file = os.path.join(dex_dir, "classes.dex")
    with zipfile.ZipFile(unaligned_apk, "a") as zf:
        zf.write(dex_file, "classes.dex", compress_type=zipfile.ZIP_DEFLATED)

    # 6. Zipalign (4-byte page-aligned)
    run_cmd([ZIPALIGN, "-p", "-f", "4", unaligned_apk, aligned_apk], "zipalign APK")

    # 7. Generate or reuse release keystore
    if os.path.exists(project_jks):
        shutil.copy2(project_jks, staged_jks)
    else:
        run_cmd([
            KEYTOOL, "-genkeypair",
            "-keystore", staged_jks,
            "-alias", "warma",
            "-keyalg", "RSA",
            "-keysize", "2048",
            "-validity", "10000",
            "-storepass", "warma123",
            "-keypass", "warma123",
            "-dname", "CN=WarmaLedger, OU=App, O=Warma, L=Shanghai, ST=Shanghai, C=CN"
        ], "keytool generate release keystore")
        shutil.copy2(staged_jks, project_jks)

    # 8. Sign APK (V1 + V2 + V3)
    run_cmd([
        JAVA, "-jar", APKSIGNER_JAR,
        "sign",
        "--ks", staged_jks,
        "--ks-key-alias", "warma",
        "--ks-pass", "pass:warma123",
        "--key-pass", "pass:warma123",
        "--v1-signing-enabled", "true",
        "--v2-signing-enabled", "true",
        "--v3-signing-enabled", "true",
        "--out", signed_apk,
        aligned_apk
    ], "apksigner sign release APK")

    # 9. Verify signature & badging
    run_cmd([JAVA, "-jar", APKSIGNER_JAR, "verify", "-v", signed_apk], "apksigner verify")
    run_cmd([AAPT2, "dump", "badging", signed_apk], "aapt2 dump badging")

    shutil.copy2(signed_apk, RELEASE_APK)
    shutil.copy2(signed_apk, ASCII_RELEASE_APK)
    shutil.copy2(signed_apk, DESKTOP_APK)
    print(f"[SUCCESS] Release APK written to:\n  1) {DESKTOP_APK}\n  2) {RELEASE_APK}\n  3) {ASCII_RELEASE_APK}\n  Size: {os.path.getsize(DESKTOP_APK)} bytes")


if __name__ == "__main__":
    main()
