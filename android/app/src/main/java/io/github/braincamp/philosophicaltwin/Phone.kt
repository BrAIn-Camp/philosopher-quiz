package io.github.braincamp.philosophicaltwin

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Intent
import android.graphics.Color
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.view.View
import android.webkit.JavascriptInterface

/**
 * What the page can ask of the phone, as `window.TwinApp` in docs/app.js. A browser does these things by itself; a page
 * inside an app can't. The page calls these from a background thread.
 */
class Phone(
    private val activity: Activity,
    private val page: View,
    private val colourBars: (top: Int, bottom: Int) -> Unit,
    private val setFirst: (Boolean) -> Unit,
) {
    /** The phone's own share sheet. */
    @JavascriptInterface
    fun share(words: String, link: String) = activity.runOnUiThread {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, "$words $link")
            .putExtra(Intent.EXTRA_SUBJECT, words)
        activity.startActivity(Intent.createChooser(send, null))
    }

    @JavascriptInterface
    fun copy(link: String) = activity.runOnUiThread {
        activity.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(link, link))
    }

    /** Puts a picture in Pictures, where the phone's photo app finds it. Says whether it worked. */
    @JavascriptInterface
    fun savePicture(name: String, base64: String): Boolean {
        val store = activity.contentResolver
        val details = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name)
            put(MediaStore.Images.Media.MIME_TYPE, "image/png")
            put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/" + activity.getString(R.string.folder))
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val place = try {
            store.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, details)
        } catch (e: Exception) {
            null
        } ?: return false
        return try {
            store.openOutputStream(place)!!.use { it.write(Base64.decode(base64, Base64.DEFAULT)) }
            store.update(place, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null) == 1
        } catch (e: Exception) {
            store.delete(place, null, null)   // don't leave half a picture behind
            false
        }
    }

    /** The colours the page shows at its top and bottom edges, as #rrggbb. */
    @JavascriptInterface
    fun bars(top: String, bottom: String) {
        val colours = try { Color.parseColor(top) to Color.parseColor(bottom) } catch (e: IllegalArgumentException) { return }
        activity.runOnUiThread { colourBars(colours.first, colours.second) }
    }

    /** Whether the page is on its first screen, where Back should leave the app. */
    @JavascriptInterface
    fun first(yes: Boolean) = activity.runOnUiThread { setFirst(yes) }

    /** A light tap under the finger as an answer is chosen, if the phone has touch feedback switched on. */
    @JavascriptInterface
    fun tick() = activity.runOnUiThread { page.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK) }
}
