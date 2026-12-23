package io.github.braincamp.philosophicaltwin

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.IOException

/**
 * Shows the quiz. The website's own files are packed into the app and served under the website's own address, so the
 * page behaves exactly as it does online, shared links included, but needs no connection.
 * Phone.kt holds what the page asks the phone to do.
 */
class MainActivity : ComponentActivity() {

    private lateinit var frame: Frame
    private lateinit var web: WebView

    /** True while the page has nothing to go back to, so that Back leaves the app. */
    private var atFirst = true

    private val back = object : OnBackPressedCallback(false) {
        // Asked of the page rather than of WebView.goBack(), which skips steps made without a tap.
        override fun handleOnBackPressed() = web.evaluateJavascript("history.back()", null)
    }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        enableEdgeToEdge()
        window.isNavigationBarContrastEnforced = false
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        web = WebView(this)
        frame = Frame().apply { addView(web, MATCH_PARENT, MATCH_PARENT) }
        setContentView(frame)
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val edge = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(edge.left, edge.top, edge.right, edge.bottom)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, back)
        setUpPage()

        // A link counts once: not again after the system has restarted the app, or when it is reopened from Recents.
        val old = state != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        web.loadUrl(intent.data?.takeIf { !old && isOurs(it) }?.toString() ?: HOME)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.data?.takeIf(::isOurs)?.let { web.loadUrl(it.toString()) }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setUpPage() {
        web.setBackgroundColor(Color.TRANSPARENT)
        web.isVerticalScrollBarEnabled = false   // its track shows as a white sliver beside the coloured bands
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true   // where the page keeps the answers
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            builtInZoomControls = true   // pinch to zoom, as in a browser
            displayZoomControls = false
        }
        // Only the packed pages are ever shown here, so nothing else can reach this.
        web.addJavascriptInterface(Phone(this, web, ::colourBars) { first -> atFirst = first; updateBack() }, "TwinApp")
        web.webViewClient = Pages()
    }

    private fun updateBack() {
        back.isEnabled = !atFirst && web.copyBackForwardList().currentIndex > 0
    }

    private fun colourBars(top: Int, bottom: Int) {
        frame.colour(top, bottom)
        WindowCompat.getInsetsController(window, frame).apply {
            isAppearanceLightStatusBars = ColorUtils.calculateLuminance(top) > 0.4
            isAppearanceLightNavigationBars = ColorUtils.calculateLuminance(bottom) > 0.4
        }
    }

    private fun openOutside(address: Uri) {
        if (address.scheme != "https" && address.scheme != "http" && address.scheme != "mailto") return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, address).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, R.string.no_app, Toast.LENGTH_LONG).show()
        }
    }

    override fun onDestroy() {
        frame.removeAllViews()
        web.destroy()
        super.onDestroy()
    }

    private inner class Pages : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            // Trying out a test build must not change the real figures.
            if (BuildConfig.DEBUG && request.url.path.orEmpty().startsWith("/hit/")) return missing()
            if (!isOurs(request.url)) return null
            val name = request.url.path!!.removePrefix(FOLDER).ifEmpty { "index.html" }
            return try {
                val type = TYPES[name.substringAfterLast('.')] ?: "application/octet-stream"
                WebResourceResponse(type, if (type.startsWith("text/") || type.endsWith("xml")) "utf-8" else null, assets.open("site/$name"))
            } catch (e: IOException) {
                missing()
            }
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (isOurs(request.url)) return false
            openOutside(request.url)
            return true
        }

        override fun onPageStarted(view: WebView, url: String, icon: Bitmap?) {
            atFirst = false   // the quiz itself says otherwise as soon as it is up
            updateBack()
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (!Uri.parse(url).path.orEmpty().let { it == FOLDER || it.endsWith("index.html") }) colourBars(Color.WHITE, Color.WHITE)
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) = updateBack()

        // The system may stop the page's process to free memory. The answers are saved, so start the page again.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }

    /** Holds the page clear of the clock and the navigation bar, and colours the strips behind them. */
    private inner class Frame : FrameLayout(this) {
        private val top = Paint().apply { color = getColor(R.color.cover) }
        private val bottom = Paint(top)

        init { setWillNotDraw(false) }

        fun colour(top: Int, bottom: Int) {
            if (this.top.color == top && this.bottom.color == bottom) return
            this.top.color = top
            this.bottom.color = bottom
            invalidate()
        }

        override fun onDraw(canvas: Canvas) {
            canvas.drawPaint(bottom)
            canvas.drawRect(0f, 0f, width.toFloat(), if (paddingLeft + paddingRight > 0) height / 2f else paddingTop.toFloat(), top)
        }
    }

    private companion object {
        const val HOST = "brain-camp.github.io"
        const val FOLDER = "/philosophical-twin/"
        const val HOME = "https://$HOST$FOLDER"
        val TYPES = mapOf(
            "html" to "text/html", "js" to "text/javascript", "css" to "text/css", "svg" to "image/svg+xml",
            "jpg" to "image/jpeg", "png" to "image/png", "woff2" to "font/woff2", "txt" to "text/plain",
        )

        fun isOurs(address: Uri) = address.scheme == "https" && address.host == HOST && address.path.orEmpty().startsWith(FOLDER)

        fun missing() = WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), "".byteInputStream())
    }
}
