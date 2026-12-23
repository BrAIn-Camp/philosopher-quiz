# The Android app

The app is the website, packed inside: building it copies `../docs` in, so there is one quiz to look after, not two. It shows those pages in Android's built-in browser view under the site's own address, and needs no connection.

A page inside an app can't do some things a browser does for it, so the app does them. `docs/app.js` asks for them through `window.TwinApp`, which exists only here:

| | In the app |
|---|---|
| Share | Opens the phone's own share sheet |
| Save picture | Puts it in Pictures, where the photo app finds it. No permission needed |
| Copy link | Uses the phone's clipboard |
| Amazon, Facebook, Twitter, LinkedIn | Open in their own app or the browser |
| Back | Goes back a question; leaves the app from question 1 |
| The strips behind the clock and navigation bar | Take the page's colour |
| Choosing an answer | Gives a light tap, if touch feedback is on |

It runs on Android 10 and later.

## Put it in Google Play

1. In a terminal, in the project's folder, run `python tools/android.py`. It asks you to choose a password for your signing key, then makes the file to upload. Both go in "Philosophical Twin app" in your home folder. Keep a copy of that folder and the password somewhere safe.
2. In the [Play Console](https://play.google.com/console), create the app, then upload the `.aab` file as a release.
3. Fill in the listing from [`store/listing.md`](store/listing.md), which also has the answers to Google's questions. The pictures are beside it.

A personal developer account opened after 13 November 2023 must first run a closed test with at least 12 people for 14 days in a row. [Google's rule](https://support.google.com/googleplay/android-developer/answer/14151465)

The app's permanent name in the store is `io.github.braincamp.philosophicaltwin`. It can be changed in `app/build.gradle.kts` only until the first upload.

## Send an update

Changing the website doesn't change the app until you send one: `python tools/android.py 1.1.0`, then upload the new file.

## Earn from Amazon links in the app

Amazon approves apps separately from websites, and only once they are in a store. Until then the app's book links work but carry no tag, and it shows no Amazon notice. When the app is live, add its store address in [Associates Central](https://affiliate-program.amazon.com/). Once Amazon approves it, put the tracking ID it gives you in `amazonTagInApp` in `docs/config.js` and send an update.

## Links that open the app

With the app installed, a friend's link can open in it instead of the browser. The app is ready for this, but Android also wants a small file at the top of the web address, `https://brain-camp.github.io/.well-known/assetlinks.json`. That needs a repository called `brain-camp.github.io` with an empty file named `.nojekyll`, and a fingerprint Google gives you after the first upload (Play Console → App integrity → App signing, or the ready-made file under Deep links). Until then those links open the website, as they do now.

## Test it

```
cd android && ./gradlew installDebug                          # -Pshrink builds it the way the store version is built
node tools/android-test.mjs <serial> [folder for screenshots]
```

The test build sits beside the real app and never adds to the landing figures. To redraw the store pictures, see `tools/store_images.py`.
