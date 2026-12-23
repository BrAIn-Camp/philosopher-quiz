"""Makes the signed file you upload to Google Play.

  python tools/android.py          build the version set in android/app/build.gradle.kts
  python tools/android.py 1.1.0    raise the version first, for an update

The first run makes your signing key and asks you to choose its password. Google Play accepts updates only when they are
signed with the same key, so the key and the finished file are kept outside the project, in "Philosophical Twin app" in
your home folder. Keep a copy of that folder and the password somewhere safe. Never put the key on GitHub.
"""
import getpass
import os
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
ANDROID, GRADLE = ROOT / "android", ROOT / "android/app/build.gradle.kts"
KEEP = pathlib.Path(os.environ.get("TWIN_FOLDER") or pathlib.Path.home() / "Philosophical Twin app")
KEY = KEEP / "upload-key.jks"
JAVA = next((p for p in (os.environ.get("JAVA_HOME"), "C:/Program Files/Android/Android Studio/jbr",
                         "/Applications/Android Studio.app/Contents/jbr/Contents/Home") if p and pathlib.Path(p).exists()), None)


def raise_version(name):
    text = GRADLE.read_text(encoding="utf-8")
    code = int(re.search(r"versionCode = (\d+)", text)[1]) + 1
    text = re.sub(r"versionCode = \d+", f"versionCode = {code}", text)
    GRADLE.write_text(re.sub(r'versionName = "[^"]*"', f'versionName = "{name}"', text), encoding="utf-8", newline="\n")


def password():
    given = os.environ.get("TWIN_KEYSTORE_PASSWORD")
    if given:
        return given
    if KEY.exists():
        return getpass.getpass("Password for your signing key (nothing shows as you type): ")
    print("First, your signing key. Choose a password of at least 6 characters and save it in your password manager.")
    while True:
        first = getpass.getpass("New password (nothing shows as you type): ")
        if len(first) < 6:
            print("That's shorter than 6 characters.")
        elif first == getpass.getpass("The same again: "):
            return first
        else:
            print("Those two didn't match.")


def main():
    if not JAVA:
        sys.exit("Android Studio isn't installed where it usually is. Set JAVA_HOME to its jbr folder.")
    if len(sys.argv) > 1 and not re.fullmatch(r"\d+\.\d+(\.\d+)?", sys.argv[1]):
        sys.exit("Give the new version as numbers, like 1.1.0")
    env = dict(os.environ, JAVA_HOME=JAVA, TWIN_KEYSTORE=str(KEY), TWIN_KEYSTORE_PASSWORD=password())
    kit = next((p for p in (pathlib.Path.home() / "AppData/Local/Android/Sdk", pathlib.Path.home() / "Library/Android/sdk") if p.exists()), None)
    if kit:
        env.setdefault("ANDROID_HOME", str(kit))
    tool = lambda name: str(pathlib.Path(JAVA) / "bin" / (name + (".exe" if os.name == "nt" else "")))

    # The password goes through the environment, so it never shows up in a list of running programs.
    if not KEY.exists():
        KEEP.mkdir(parents=True, exist_ok=True)
        subprocess.run([tool("keytool"), "-genkeypair", "-keystore", str(KEY), "-storetype", "PKCS12", "-alias", "upload", "-keyalg", "RSA", "-keysize", "4096",
                        "-validity", "10950", "-dname", "CN=Philosophical Twin", "-storepass:env", "TWIN_KEYSTORE_PASSWORD"], check=True, env=env)
        print("Made your signing key:", KEY)
    elif subprocess.run([tool("keytool"), "-list", "-keystore", str(KEY), "-storepass:env", "TWIN_KEYSTORE_PASSWORD"], env=env, capture_output=True).returncode:
        sys.exit("That password doesn't open the signing key.")

    if len(sys.argv) > 1:
        raise_version(sys.argv[1])
    text = GRADLE.read_text(encoding="utf-8")
    name, code = re.search(r'versionName = "([^"]*)"', text)[1], re.search(r"versionCode = (\d+)", text)[1]
    print(f"Building version {name} (upload number {code})...")
    gradlew = ANDROID / ("gradlew.bat" if os.name == "nt" else "gradlew")
    if subprocess.run([str(gradlew), "bundleRelease", "-q"], cwd=ANDROID, env=env).returncode:
        sys.exit("The build stopped. The message above says why.")
    made = ANDROID / "app/build/outputs/bundle/release/app-release.aab"
    check = subprocess.run([tool("jarsigner"), "-verify", str(made)], capture_output=True, text=True).stdout
    if "jar verified" not in check:
        sys.exit("The file was built but isn't signed: " + check)
    final = KEEP / f"philosophical-twin-{name}.aab"
    shutil.copyfile(made, final)
    print(f"\nReady to upload to Google Play ({final.stat().st_size / 1e6:.0f} MB):\n{final}")


if __name__ == "__main__":
    main()
