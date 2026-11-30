package com.cbantoine.pilot.phone

import android.accessibilityservice.AccessibilityService
import android.annotation.SuppressLint
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import com.cbantoine.pilot.agent.Box

/**
 * The pill at the top of the screen while Pilot works: what it's doing, and a Stop button.
 * It's an accessibility overlay, so it needs no extra permission and floats over every app.
 */
class StatusOverlay(private val service: AccessibilityService, private val onStop: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val wm = service.getSystemService(WindowManager::class.java)
    private var root: LinearLayout? = null
    private var label: TextView? = null
    private var added = false
    private var wanted = false
    private var held = 0
    private val hideLater = Runnable { setWanted(false) }

    /** Where the pill is on screen, so a tap aimed underneath it can hide it first. */
    @Volatile var bounds = Box(0, 0, 0, 0)
        private set

    fun show(text: String) = main.post {
        main.removeCallbacks(hideLater)
        ensureViews()
        label?.text = text
        setWanted(true)
    }

    /** Shows a last message for a few seconds, then goes away. */
    fun flash(text: String, millis: Long = 5000) = main.post {
        ensureViews()
        label?.text = text
        setWanted(true)
        main.removeCallbacks(hideLater)
        main.postDelayed(hideLater, millis)
    }

    fun hide() = main.post {
        main.removeCallbacks(hideLater)
        setWanted(false)
    }

    /** Takes the pill off the screen for a moment (a screenshot, a tap where it sits). Call [release] after. */
    fun hold() = main.post {
        held++
        apply()
    }

    fun release() = main.post {
        held = (held - 1).coerceAtLeast(0)
        apply()
    }

    fun covers(area: Box): Boolean = added && bounds.intersects(area)

    private fun setWanted(w: Boolean) {
        wanted = w
        apply()
    }

    private fun apply() {
        val r = root ?: return
        val visible = wanted && held == 0
        try {
            if (visible && !added) {
                wm.addView(r, params())
                added = true
            } else if (!visible && added) {
                wm.removeViewImmediate(r)
                added = false
                bounds = Box(0, 0, 0, 0)
            }
        } catch (_: Exception) {
            added = false
        }
    }

    private fun params() = WindowManager.LayoutParams(
        ViewGroup.LayoutParams.WRAP_CONTENT,
        ViewGroup.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
        PixelFormat.TRANSLUCENT,
    ).apply {
        gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        y = statusBarHeight() + dp(6)
    }

    @SuppressLint("SetTextI18n")
    private fun ensureViews() {
        if (root != null) return
        val maxText = (service.resources.displayMetrics.widthPixels * 0.62f).toInt()
        val text = TextView(service).apply {
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
            maxWidth = maxText
        }
        val stop = TextView(service).apply {
            this.text = "■  Stop"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(typeface, Typeface.BOLD)
            setPadding(dp(14), dp(6), dp(4), dp(6))
            setOnClickListener {
                setWanted(false)
                onStop()
            }
            contentDescription = "Stop Pilot"
        }
        root = LinearLayout(service).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(8), dp(12), dp(8))
            background = GradientDrawable().apply {
                cornerRadius = dp(24).toFloat()
                setColor(Color.argb(235, 34, 33, 64))
            }
            elevation = dp(6).toFloat()
            addView(text)
            addView(stop)
            addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ -> track(v) }
        }
        label = text
    }

    private fun track(v: View) {
        val loc = IntArray(2)
        v.getLocationOnScreen(loc)
        bounds = Box(loc[0], loc[1], loc[0] + v.width, loc[1] + v.height)
    }

    private fun statusBarHeight(): Int {
        val id = service.resources.getIdentifier("status_bar_height", "dimen", "android")
        return if (id > 0) service.resources.getDimensionPixelSize(id) else dp(24)
    }

    private fun dp(v: Int) = (v * service.resources.displayMetrics.density).toInt()
}
